import { computed, type ComputedRef, ref, type Ref, watch } from "vue";
import { hashString } from "@/lib/hashString";
import type { TableTr } from "@/lib/tableTranslations";

// The fields the manager reads off a column node; the table's richer column type extends this, so
// useColumnManager stays generic.
export interface ManagerColumn {
    key: string;
    label?: string;
    toggleable?: boolean;
    toggledHiddenByDefault?: boolean;
    fixed?: boolean;
}

// The single stored payload: the full column order and the hidden set, both as key lists, so a
// reordered or renamed column set reconciles.
export interface PersistedState {
    order: string[];
    hidden: string[];
}

export interface UseColumnManagerOptions {
    // Overridable so a demo or test can pin a deterministic key; otherwise derived from the
    // pathname, the table's wire id and the column key set.
    tableId?: string;
    // The table's wire `id`, folded into the derived key so two tables on one page never share
    // stored preferences.
    wireId?: string;
    // The table-level reorder switch, mirroring the wire `reorderableColumns` flag. Off, no column
    // is reorderable and fixed() is inert; on, every column is reorderable unless fixed(), and the
    // fixed block pins to the logical start edge.
    reorderable?: boolean;
    // Whether the reader's viewport takes a column off the screen (hiddenFrom, visibleFrom). The
    // manager asks it wherever it decides what is drawn, and never stores the answer: a viewport
    // is not the reader's preference, so it never reaches the persisted state or a saved view.
    offScreen?: (key: string) => boolean;
    // The member keys of each column group. A group heads one run, so every order the manager
    // holds keeps each group's members side by side: a move that would split one is refused, and
    // a stored or viewed order that splits one gives way to the declared order.
    groups?: () => readonly (readonly string[])[];
    // The heading of each group, by the same index, for the announcements a group block moves
    // under.
    groupLabels?: () => readonly string[];
    // persistColumnsUsing(): the host keeps the state in place of localStorage. `state` is what its
    // load closure answered, and `save` receives every change after hydration.
    persisted?: { state?: PersistedState; save: (state: PersistedState) => void };
}

// One stop in the top level of the reorder run: an ungrouped column, or a group's drawn members
// moving as a unit. The id is `column:<key>` or `group:<index>`.
export interface ReorderBlock {
    id: string;
    keys: string[];
}

export interface OrielColumnManager<T extends ManagerColumn> {
    tableId: string;
    isManageable: ComputedRef<boolean>;
    hasReorderable: ComputedRef<boolean>;
    hasToggleable: ComputedRef<boolean>;
    orderedColumns: ComputedRef<T[]>;
    visibleColumns: ComputedRef<T[]>;
    toggleableColumns: ComputedRef<T[]>;
    reorderableColumns: ComputedRef<T[]>;
    grabbedKey: Ref<string | null>;
    grabbedGroup: Ref<number | null>;
    blocks: ComputedRef<ReorderBlock[]>;
    announcement: Ref<string>;
    isHidden: (key: string) => boolean;
    isOffScreen: (key: string) => boolean;
    isReorderableColumn: (key: string) => boolean;
    isReorderableGroup: (index: number) => boolean;
    toggle: (key: string) => void;
    reset: () => void;
    move: (fromKey: string, toKey: string) => void;
    applyReorderableOrder: (sequence: string[]) => void;
    applyBlockOrder: (ids: string[]) => void;
    hydrate: () => void;
    applyViewColumns: (view: { order?: string[]; hidden?: string[] }) => void;
    onReorderKeydown: (event: KeyboardEvent, key: string) => void;
    onGroupReorderKeydown: (event: KeyboardEvent, index: number) => void;
}

// The English fallbacks for the live-region announcements, matching the server's defaults; the
// resolver interpolates against the active locale's copy from the wire.
const ANNOUNCEMENT_FALLBACK = {
    reorderGrabbed: "Grabbed :label. Position :position of :total. Use arrow keys to move, space to drop, escape to cancel.",
    reorderMoved: "Moved :label to position :position of :total.",
    reorderDropped: "Dropped :label at position :position of :total.",
    reorderCancelled: "Reordering cancelled. :label returned to position :position of :total.",
} as const;

function hasStorage(): boolean {
    return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function arraysEqual(a: readonly string[], b: readonly string[]): boolean {
    return a.length === b.length && a.every((value, index) => value === b[index]);
}

function setsEqual(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
    return a.size === b.size && [...a].every((value) => b.has(value));
}

/**
 * The single source of truth for a table's column order and visibility: it owns the ordered and
 * visible lists the header, body and manager render from, the per-user localStorage persistence,
 * and the keyboard grab-and-move reorder announced through an aria-live region. Every column is
 * reorderable unless fixed(); fixed columns pin to the start edge in declaration order, so the
 * reorderable columns form one contiguous run and the arrows move within it. The pointer drag
 * lives in the component and calls applyReorderableOrder(); this composable stays DOM-free so it
 * unit-tests without a mounted table.
 */
export function useColumnManager<T extends ManagerColumn>(
    columns: Ref<T[]> | ComputedRef<T[]>,
    tr: TableTr,
    options: UseColumnManagerOptions = {},
): OrielColumnManager<T> {
    // The stored-preference key. The table's id is part of the hash, not only the pathname and
    // column keys: two tables on one page with matching column keys would otherwise share one set
    // of preferences, which a relation manager beside its parent table makes common. The id is
    // required on every table, so this always separates them.
    const tableId = options.tableId ?? hashString(
        `${typeof window !== "undefined" ? window.location.pathname : ""}::${options.wireId ?? ""}::${columns.value.map((column) => column.key).join(",")}`,
    );
    const storageKey = `oriel:columns:${tableId}`;
    const tableReorderable = options.reorderable === true;

    function isOffScreen(key: string): boolean {
        return options.offScreen?.(key) === true;
    }

    const columnByKey = computed(() => new Map(columns.value.map((column) => [column.key, column])));

    function fixedKeys(): string[] {
        return columns.value.filter((column) => column.fixed === true).map((column) => column.key);
    }

    // A column joins the reorder run when the table opts in, the column is not fixed, and it is
    // drawn. A hidden column, whether the reader toggled it or the viewport took it, keeps its
    // stored slot and rejoins the run there when shown again, so the run the header renders and
    // the run the reorder math walks are the same set.
    function isReorderableColumn(key: string): boolean {
        return tableReorderable && columnByKey.value.get(key)?.fixed !== true && !hidden.value.has(key) && !isOffScreen(key);
    }

    // The default order: declaration order when not reorderable (fixed() inert), otherwise the
    // fixed block at the start followed by the reorderable columns in declaration order.
    function declarationOrder(): string[] {
        const declared = columns.value.map((column) => column.key);

        if (!tableReorderable) {
            return declared;
        }

        const fixed = fixedKeys();
        const fixedSet = new Set(fixed);

        return [...fixed, ...declared.filter((key) => !fixedSet.has(key))];
    }

    // Forces the invariant the header renders on: when reorderable, every fixed column sits at the
    // start edge in declaration order and the reorderable columns follow in the given order. A
    // no-op otherwise.
    function sanitizeOrder(keys: string[]): string[] {
        if (!tableReorderable) {
            return keys;
        }

        const fixed = fixedKeys();
        const fixedSet = new Set(fixed);

        return [...fixed, ...keys.filter((key) => !fixedSet.has(key))];
    }

    function keepsGroupsWhole(keys: readonly string[]): boolean {
        return (options.groups?.() ?? []).every((members) => {
            const positions = members.map((key) => keys.indexOf(key)).filter((position) => position !== -1);

            return positions.length === 0 || Math.max(...positions) - Math.min(...positions) === positions.length - 1;
        });
    }

    function defaultHidden(): Set<string> {
        return new Set(columns.value.filter((column) => column.toggledHiddenByDefault).map((column) => column.key));
    }

    const order = ref<string[]>(declarationOrder());
    const hidden = ref<Set<string>>(defaultHidden());
    const grabbedKey = ref<string | null>(null);
    const grabbedGroup = ref<number | null>(null);
    const announcement = ref("");

    let orderAtGrab: string[] | null = null;

    // A change made while something is grabbed (a reset, a drag, a view, the grabbed control
    // leaving the run) ends the grab without restoring, so Escape can never undo what came
    // after it.
    function releaseGrab(): void {
        grabbedKey.value = null;
        grabbedGroup.value = null;
        orderAtGrab = null;
    }

    // Persist only a genuine customisation: the default state clears the key rather than writing
    // it, so reset() removes it and an untouched table stores nothing. Synchronous so a reload
    // sees the write.
    function persist(): void {
        if (options.persisted !== undefined) {
            saveToHost(options.persisted.save);

            return;
        }

        if (!hasStorage()) {
            return;
        }

        const isDefault = arraysEqual(order.value, declarationOrder()) && setsEqual(hidden.value, defaultHidden());

        try {
            if (isDefault) {
                window.localStorage.removeItem(storageKey);

                return;
            }

            window.localStorage.setItem(storageKey, JSON.stringify({ order: order.value, hidden: [...hidden.value] } satisfies PersistedState));
        } catch {
            // A private-mode or quota failure keeps the in-memory state; the preference just does
            // not survive a reload.
        }
    }

    // The host is told only of a state it does not hold yet, once per task: a reset or a view
    // writes the order and the hidden set in two steps, hydration writes what the host already
    // holds, and a keyboard move that comes back to where it started sends nothing.
    let hostState: string | null = null;
    let saveQueued = false;

    function saveToHost(save: (state: PersistedState) => void): void {
        if (saveQueued) {
            return;
        }

        saveQueued = true;

        queueMicrotask(() => {
            saveQueued = false;

            const state = { order: order.value, hidden: [...hidden.value] };
            const signature = JSON.stringify(state);

            if (signature !== hostState) {
                hostState = signature;
                save(state);
            }
        });
    }

    watch([order, hidden], persist, { flush: "sync" });

    function readPersisted(): PersistedState | null {
        if (options.persisted !== undefined) {
            return options.persisted.state ?? null;
        }

        if (!hasStorage()) {
            return null;
        }

        try {
            const raw = window.localStorage.getItem(storageKey);

            if (raw === null) {
                return null;
            }

            const parsed: unknown = JSON.parse(raw);

            if (typeof parsed !== "object" || parsed === null) {
                return null;
            }

            const candidate = parsed as Record<string, unknown>;

            if (!Array.isArray(candidate.order) || !Array.isArray(candidate.hidden)) {
                return null;
            }

            return {
                order: candidate.order.filter((value): value is string => typeof value === "string"),
                hidden: candidate.hidden.filter((value): value is string => typeof value === "string"),
            };
        } catch {
            return null;
        }
    }

    function wholeOrDeclared(keys: string[]): string[] {
        return keepsGroupsWhole(keys) ? keys : declarationOrder();
    }

    // A stored or viewed order read against the live columns: a key that no longer exists or
    // repeats is dropped, and a column the order leaves out is seated after the last present
    // member of its own group, so a view that predates a new member keeps its group, and any
    // other goes to the tail in declaration order.
    function reconcileOrder(stored: readonly string[]): string[] {
        const present = new Set(declarationOrder());
        const result = [...new Set(stored.filter((key) => present.has(key)))];
        const groups = options.groups?.() ?? [];

        for (const key of declarationOrder().filter((candidate) => !result.includes(candidate))) {
            const members = groups.find((group) => group.includes(key)) ?? [];
            const anchor = result.reduce((last, candidate, index) => (members.includes(candidate) ? index : last), -1);

            result.splice(anchor === -1 ? result.length : anchor + 1, 0, key);
        }

        return wholeOrDeclared(sanitizeOrder(result));
    }

    // Applies a stored preference over the defaults, reconciled against the live column set: a
    // stored key that no longer exists is dropped, a new column is appended in declaration order
    // (hidden if hidden-by-default and the stored state predates it), and the order is sanitized
    // so a fixed column returns to the start edge. Called from the component's onMounted so the
    // server render and first paint use the defaults.
    function hydrate(): void {
        hydrateFrom(readPersisted());
        hostState = JSON.stringify({ order: order.value, hidden: [...hidden.value] });
    }

    function hydrateFrom(persisted: PersistedState | null): void {
        if (persisted === null) {
            return;
        }

        const present = new Set(declarationOrder());

        order.value = reconcileOrder(persisted.order);

        const known = new Set(persisted.order);
        const nextHidden = new Set(persisted.hidden.filter((key) => present.has(key)));

        for (const column of columns.value) {
            if (!known.has(column.key) && column.toggledHiddenByDefault) {
                nextHidden.add(column.key);
            }
        }

        hidden.value = nextHidden;
    }

    /**
     * Seeds the reader's column state from an applied saved view. The view's column state wins for
     * the navigation that applied it and writes through, so localStorage stays the zero-setup
     * default and there is one answer afterwards rather than two stores drifting apart.
     *
     * The reconciliation is `hydrate()`'s: a stored key naming a missing column is dropped and a
     * new column appended in declaration order.
     *
     * An empty view payload is an instruction, not a no-op: `{}` means the view wants the declared
     * layout, so it resets, which is why the caller passes the payload rather than two lists.
     */
    function applyViewColumns(view: { order?: string[]; hidden?: string[] }): void {
        const present = new Set(declarationOrder());

        releaseGrab();
        order.value = reconcileOrder(view.order ?? []);
        hidden.value = new Set((view.hidden ?? []).filter((key) => present.has(key) && columnByKey.value.get(key)?.toggleable === true));
    }

    // A partial reload patches the table, so a column a visible() closure turns on arrives here
    // without a mount: it takes its declared place while the reader's order is the declared one,
    // else it is seated as a stored order seats it, and it starts hidden when hidden by default.
    watch(
        () => columns.value.map((column) => column.key).join("\n"),
        (next, previous) => {
            const present = new Set(next.split("\n"));
            const before = new Set(previous.split("\n"));
            const declared = declarationOrder();
            const untouched = arraysEqual(order.value.filter((key) => present.has(key)), declared.filter((key) => before.has(key)));

            order.value = untouched ? declared : reconcileOrder(order.value);
            hidden.value = new Set([
                ...[...hidden.value].filter((key) => present.has(key)),
                ...columns.value.filter((column) => !before.has(column.key) && column.toggledHiddenByDefault).map((column) => column.key),
            ]);
        },
    );

    const orderedColumns = computed<T[]>(() =>
        order.value.map((key) => columnByKey.value.get(key)).filter((column): column is T => column !== undefined),
    );
    const visibleColumns = computed<T[]>(() =>
        orderedColumns.value.filter((column) => !hidden.value.has(column.key) && !isOffScreen(column.key)),
    );
    const toggleableColumns = computed<T[]>(() => orderedColumns.value.filter((column) => column.toggleable === true));
    const reorderableColumns = computed<T[]>(() =>
        tableReorderable ? orderedColumns.value.filter((column) => isReorderableColumn(column.key)) : [],
    );
    // Whether the table has a run to reorder at all, never whether the viewport leaves one drawn:
    // a phone that takes every reorderable column off would otherwise take the manager's trigger
    // and a saved view's column checkbox with it.
    const hasReorderable = computed(() => tableReorderable && columns.value.some((column) => column.fixed !== true));
    const hasToggleable = computed(() => toggleableColumns.value.length > 0);
    const isManageable = computed(() => hasReorderable.value || hasToggleable.value);

    // The top level of the reorder run. A group's drawn members are one stop, whole, so a group
    // moves as a unit and a member never leaves it; an ungrouped column is a stop of its own. A
    // group with no member on the run (fixed, hidden, off screen) has no stop.
    const blocks = computed<ReorderBlock[]>(() => {
        const groupOf = new Map((options.groups?.() ?? []).flatMap((members, index) => members.map((key) => [key, index] as const)));
        const result: ReorderBlock[] = [];

        for (const column of reorderableColumns.value) {
            const index = groupOf.get(column.key);
            const last = result.at(-1);

            if (index === undefined) {
                result.push({ id: `column:${column.key}`, keys: [column.key] });
            } else if (last?.id === `group:${index}`) {
                last.keys.push(column.key);
            } else {
                result.push({ id: `group:${index}`, keys: [column.key] });
            }
        }

        return result;
    });

    function isReorderableGroup(index: number): boolean {
        return blocks.value.some((block) => block.id === `group:${index}`);
    }

    watch(
        [blocks, reorderableColumns],
        () => {
            if ((grabbedGroup.value !== null && !isReorderableGroup(grabbedGroup.value)) || (grabbedKey.value !== null && !isReorderableColumn(grabbedKey.value))) {
                releaseGrab();
            }
        },
        { flush: "sync" },
    );

    function isHidden(key: string): boolean {
        return hidden.value.has(key);
    }

    function toggle(key: string): void {
        if (columnByKey.value.get(key)?.toggleable !== true) {
            return;
        }

        const next = new Set(hidden.value);
        next.has(key) ? next.delete(key) : next.add(key);
        hidden.value = next;
    }

    function reset(): void {
        releaseGrab();
        order.value = declarationOrder();
        hidden.value = defaultHidden();
    }

    // Moves a reorderable column to another's slot within the contiguous run: the run is permuted,
    // then rewoven into the full order at the reorderable positions, leaving the fixed block
    // untouched.
    function move(fromKey: string, toKey: string): void {
        if (fromKey === toKey || !isReorderableColumn(fromKey) || !isReorderableColumn(toKey)) {
            return;
        }

        const sequence = reorderableColumns.value.map((column) => column.key);
        const from = sequence.indexOf(fromKey);
        const to = sequence.indexOf(toKey);

        if (from === -1 || to === -1) {
            return;
        }

        sequence.splice(from, 1);
        sequence.splice(to, 0, fromKey);

        weave(sequence);
    }

    // Writes a permuted run back into the reorderable positions, then pulls each group whole again,
    // its hidden members included, at its first drawn member. A hidden column keeps its slot, so a
    // slot left inside a group is moved out rather than refusing the move; the move is refused only
    // when regrouping changes the drawn run, which is a real split.
    function weave(sequence: string[]): void {
        let cursor = 0;
        const next = regroup(order.value.map((key) => (isReorderableColumn(key) ? sequence[cursor++]! : key)));

        if (arraysEqual(next.filter(isReorderableColumn), sequence)) {
            order.value = next;
        }
    }

    // A group's internal order is its previous one with the drawn members in their new order, so
    // a hidden member keeps its place among them.
    function regroup(keys: string[]): string[] {
        let result = keys;

        for (const members of options.groups?.() ?? []) {
            const inGroup = new Set(members);
            const drawn = keys.filter((key) => inGroup.has(key) && isReorderableColumn(key));
            let cursor = 0;
            const internal = order.value.filter((key) => inGroup.has(key)).map((key) => (isReorderableColumn(key) ? drawn[cursor++]! : key));
            const anchor = drawn[0] ?? internal[0];

            result = result.filter((key) => !inGroup.has(key) || key === anchor).flatMap((key) => (key === anchor ? internal : [key]));
        }

        return result;
    }

    // Applies a full new order of the reorderable keys (the pointer drag result), rewoven into the
    // pinned positions. Anything that is not a permutation of the current run is ignored, so a
    // stray drag can never drop or duplicate a column.
    function applyReorderableOrder(sequence: string[]): void {
        releaseGrab();
        placeRun(sequence);
    }

    function placeRun(sequence: string[]): void {
        const current = reorderableColumns.value.map((column) => column.key);

        if (sequence.length !== current.length || !current.every((key) => sequence.includes(key))) {
            return;
        }

        weave(sequence);
    }

    // Applies a new order of the run's stops (the group row's drag result). An id that names no
    // stop is ignored here, and a list that repeats or leaves out a stop flattens to a sequence
    // the run's own permutation check refuses, so a stray drag, or an id naming a member inside
    // a group, can never split a group or drop a column.
    function applyBlockOrder(ids: string[]): void {
        releaseGrab();
        placeBlocks(ids);
    }

    function placeBlocks(ids: string[]): void {
        const current = blocks.value;
        const byId = new Map(current.map((block) => [block.id, block]));

        if (!ids.every((id) => byId.has(id))) {
            return;
        }

        placeRun(ids.flatMap((id) => byId.get(id)!.keys));
    }

    function announce(key: keyof typeof ANNOUNCEMENT_FALLBACK, columnKey: string): void {
        const sequence = reorderableColumns.value.map((column) => column.key);
        const label = columnByKey.value.get(columnKey)?.label ?? columnKey;
        const position = sequence.indexOf(columnKey) + 1;

        announcement.value = tr(key, ANNOUNCEMENT_FALLBACK[key])
            .replaceAll(":label", label)
            .replaceAll(":position", String(position))
            .replaceAll(":total", String(sequence.length));
    }

    function grab(key: string): void {
        if (!isReorderableColumn(key)) {
            return;
        }

        orderAtGrab = [...order.value];
        grabbedKey.value = key;
        announce("reorderGrabbed", key);
    }

    function drop(): void {
        if (grabbedKey.value === null) {
            return;
        }

        announce("reorderDropped", grabbedKey.value);
        grabbedKey.value = null;
        orderAtGrab = null;
    }

    function cancel(): void {
        if (grabbedKey.value === null) {
            return;
        }

        const key = grabbedKey.value;

        if (orderAtGrab !== null) {
            order.value = orderAtGrab;
        }

        announce("reorderCancelled", key);
        grabbedKey.value = null;
        orderAtGrab = null;
    }

    function step(direction: -1 | 1): void {
        if (grabbedKey.value === null) {
            return;
        }

        const key = grabbedKey.value;
        const sequence = reorderableColumns.value.map((column) => column.key);

        // The nearest slot that keeps every group whole, so an ungrouped column steps over a group
        // in one press and a member stops at its group's edge.
        for (let target = sequence.indexOf(key) + direction; target >= 0 && target < sequence.length; target += direction) {
            const before = order.value;

            move(key, sequence[target]!);

            if (order.value !== before) {
                announce("reorderMoved", key);

                return;
            }
        }

        // At the run's edge there was no slot to try, and the announcement stands.
        const first = sequence.indexOf(key) + direction;

        if (first < 0 || first >= sequence.length) {
            return;
        }

        // Refused by every slot: say where the column still is. Cleared first and rewritten on the
        // next task, so a live region reads the message again even when it is the one already
        // showing.
        announcement.value = "";
        setTimeout(() => {
            if (grabbedKey.value === key) {
                announce("reorderGrabbed", key);
            }
        }, 0);
    }

    // Another grip was pressed while a grab is held: say where the held one is rather than nothing.
    function reannounceGrab(): void {
        if (grabbedGroup.value !== null) {
            announceGroup("reorderGrabbed", grabbedGroup.value);
        } else if (grabbedKey.value !== null) {
            announce("reorderGrabbed", grabbedKey.value);
        }
    }

    function announceGroup(key: keyof typeof ANNOUNCEMENT_FALLBACK, index: number): void {
        const ids = blocks.value.map((block) => block.id);

        announcement.value = tr(key, ANNOUNCEMENT_FALLBACK[key])
            .replaceAll(":label", options.groupLabels?.()[index] ?? "")
            .replaceAll(":position", String(ids.indexOf(`group:${index}`) + 1))
            .replaceAll(":total", String(ids.length));
    }

    function grabGroup(index: number): void {
        if (!isReorderableGroup(index)) {
            return;
        }

        orderAtGrab = [...order.value];
        grabbedGroup.value = index;
        announceGroup("reorderGrabbed", index);
    }

    function dropGroup(): void {
        if (grabbedGroup.value === null) {
            return;
        }

        announceGroup("reorderDropped", grabbedGroup.value);
        grabbedGroup.value = null;
        orderAtGrab = null;
    }

    function cancelGroup(): void {
        if (grabbedGroup.value === null) {
            return;
        }

        const index = grabbedGroup.value;

        if (orderAtGrab !== null) {
            order.value = orderAtGrab;
        }

        announceGroup("reorderCancelled", index);
        grabbedGroup.value = null;
        orderAtGrab = null;
    }

    // One stop at a time among the run's stops. At the run's edge there is no stop to trade
    // places with, and the announcement stands.
    function stepGroup(direction: -1 | 1): void {
        const index = grabbedGroup.value;

        if (index === null) {
            return;
        }

        const ids = blocks.value.map((block) => block.id);
        const at = ids.indexOf(`group:${index}`);
        const target = at + direction;

        if (at === -1 || target < 0 || target >= ids.length) {
            return;
        }

        const [moved] = ids.splice(at, 1);

        ids.splice(target, 0, moved!);
        placeBlocks(ids);
        announceGroup("reorderMoved", index);
    }

    // The grab, move, drop and cancel keys, shared by a column's grip and a group's: `grabbed` is
    // whether this control holds the grab, `free` whether nothing does.
    function reorderKeydown(
        event: KeyboardEvent,
        state: { grabbed: boolean; free: boolean },
        actions: { grab: () => void; drop: () => void; cancel: () => void; step: (direction: -1 | 1) => void },
    ): void {
        if (event.key === " " || event.key === "Enter") {
            event.preventDefault();

            if (state.grabbed) {
                actions.drop();
            } else if (state.free) {
                actions.grab();
            } else {
                reannounceGrab();
            }

            return;
        }

        if (!state.grabbed) {
            return;
        }

        if (event.key === "ArrowLeft") {
            event.preventDefault();
            actions.step(-1);
        } else if (event.key === "ArrowRight") {
            event.preventDefault();
            actions.step(1);
        } else if (event.key === "Escape") {
            event.preventDefault();
            actions.cancel();
        }
    }

    function onReorderKeydown(event: KeyboardEvent, key: string): void {
        reorderKeydown(
            event,
            { grabbed: grabbedKey.value === key, free: grabbedKey.value === null && grabbedGroup.value === null },
            { grab: () => grab(key), drop, cancel, step },
        );
    }

    function onGroupReorderKeydown(event: KeyboardEvent, index: number): void {
        reorderKeydown(
            event,
            { grabbed: grabbedGroup.value === index, free: grabbedKey.value === null && grabbedGroup.value === null },
            { grab: () => grabGroup(index), drop: dropGroup, cancel: cancelGroup, step: stepGroup },
        );
    }

    return {
        tableId,
        isManageable,
        hasReorderable,
        hasToggleable,
        orderedColumns,
        visibleColumns,
        toggleableColumns,
        reorderableColumns,
        grabbedKey,
        grabbedGroup,
        blocks,
        announcement,
        isHidden,
        isOffScreen,
        isReorderableColumn,
        isReorderableGroup,
        toggle,
        reset,
        move,
        applyReorderableOrder,
        applyBlockOrder,
        hydrate,
        applyViewColumns,
        onReorderKeydown,
        onGroupReorderKeydown,
    };
}
