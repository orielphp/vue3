import { computed, type ComputedRef, ref, type Ref, watch } from "vue";
import { hashString } from "@/lib/hashString";
import type { TableTr } from "@/lib/tableTranslations";

// The manager reads only these fields off a column node; the table's own richer
// column type extends this, so useColumnManager stays generic over it (ADR-0025).
export interface ManagerColumn {
    key: string;
    label?: string;
    toggleable?: boolean;
    toggledHiddenByDefault?: boolean;
    fixed?: boolean;
}

// The single localStorage payload (ADR-0025 D4): the full column order and the
// hidden set, both key lists so a reordered or renamed column set reconciles.
interface PersistedState {
    order: string[];
    hidden: string[];
}

export interface UseColumnManagerOptions {
    // Overridable so a demo (and the tests) can pin a deterministic key;
    // otherwise derived from the pathname, the table's wire id, and the column
    // key set.
    tableId?: string;
    // The table's own `id` from the wire, folded into the derived key so two
    // tables on one page never share stored preferences (ADR-0037 T1).
    wireId?: string;
    // The table-level reorder switch (ADR-0025 table-level amendment): mirrors
    // the wire `reorderableColumns` flag. When false, no column is reorderable
    // and fixed() is inert; when true, every column is reorderable unless it is
    // fixed(), and the fixed block pins to the logical start edge.
    reorderable?: boolean;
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
    announcement: Ref<string>;
    isHidden: (key: string) => boolean;
    isReorderableColumn: (key: string) => boolean;
    toggle: (key: string) => void;
    reset: () => void;
    move: (fromKey: string, toKey: string) => void;
    applyReorderableOrder: (sequence: string[]) => void;
    hydrate: () => void;
    applyViewColumns: (view: { order?: string[]; hidden?: string[] }) => void;
    onReorderKeydown: (event: KeyboardEvent, key: string) => void;
}

// The English tolerance copies for the live-region announcements, matching the
// server lang defaults (ADR-0014): the resolver is handed these as the fallback,
// so the interpolation runs against the active locale's copy on the wire.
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
 * The single source of truth for a table's column order and visibility
 * (ADR-0025, table-level reorder amendment): it owns the ordered/visible column
 * lists the header, body, and manager list all render from, the per-user
 * localStorage persistence, and the accessible keyboard grab-and-move reorder
 * announced through an aria-live region. Reordering is a single table-level
 * switch; every column is reorderable unless fixed(), and the fixed columns pin
 * to the logical start edge in declaration order, so the reorderable columns
 * form one contiguous run beside them and the arrows move within that run with
 * no hop-over. The pointer drag lives in the component and calls
 * applyReorderableOrder(); this composable stays DOM free so it unit-tests
 * without a mounted table.
 */
export function useColumnManager<T extends ManagerColumn>(
    columns: Ref<T[]> | ComputedRef<T[]>,
    tr: TableTr,
    options: UseColumnManagerOptions = {},
): OrielColumnManager<T> {
    // The stored-preference key (ADR-0037 T1 fix). The table's own id is part of
    // the hash input, not just the pathname and the column keys: two tables on
    // one page whose column key lists happened to match derived the SAME key and
    // silently shared one set of visibility and order preferences, which a
    // relation manager beside its parent table makes an everyday shape rather
    // than a corner case. The id is required on every table, so this separates
    // them always.
    //
    // The consequence is deliberate and one-time: because the hash input
    // changed, preferences stored under the old key are not found and every
    // table starts from its declared column order once.
    const tableId = options.tableId ?? hashString(
        `${typeof window !== "undefined" ? window.location.pathname : ""}::${options.wireId ?? ""}::${columns.value.map((column) => column.key).join(",")}`,
    );
    const storageKey = `oriel:columns:${tableId}`;
    const tableReorderable = options.reorderable === true;

    const columnByKey = computed(() => new Map(columns.value.map((column) => [column.key, column])));

    // The fixed columns in declaration order, the block pinned to the start edge.
    function fixedKeys(): string[] {
        return columns.value.filter((column) => column.fixed === true).map((column) => column.key);
    }

    // A column participates in the interactive reorder run when the table opts
    // in, the column is not fixed, and it is currently visible. A hidden column
    // keeps its stored slot (like the pinned fixed block) and rejoins the run at
    // that slot when the manager re-shows it, so the run the header renders and
    // the run the reorder math walks are always the same set.
    function isReorderableColumn(key: string): boolean {
        return tableReorderable && columnByKey.value.get(key)?.fixed !== true && !hidden.value.has(key);
    }

    // The default order: plain declaration order when the table is not
    // reorderable (fixed() is inert), otherwise the fixed block pinned to the
    // start edge followed by the reorderable columns in declaration order.
    function declarationOrder(): string[] {
        const declared = columns.value.map((column) => column.key);

        if (!tableReorderable) {
            return declared;
        }

        const fixed = fixedKeys();
        const fixedSet = new Set(fixed);

        return [...fixed, ...declared.filter((key) => !fixedSet.has(key))];
    }

    // Forces the invariant the header renders on: when the table is reorderable,
    // every fixed column sits at the start edge in declaration order and the
    // reorderable columns follow in the given order. A no-op otherwise.
    function sanitizeOrder(keys: string[]): string[] {
        if (!tableReorderable) {
            return keys;
        }

        const fixed = fixedKeys();
        const fixedSet = new Set(fixed);

        return [...fixed, ...keys.filter((key) => !fixedSet.has(key))];
    }

    function defaultHidden(): Set<string> {
        return new Set(columns.value.filter((column) => column.toggledHiddenByDefault).map((column) => column.key));
    }

    const order = ref<string[]>(declarationOrder());
    const hidden = ref<Set<string>>(defaultHidden());
    const grabbedKey = ref<string | null>(null);
    const announcement = ref("");

    let orderAtGrab: string[] | null = null;

    // Persist only a genuine customisation (ADR-0025 D4): the default state
    // clears the key instead of writing it, so reset() naturally removes it and
    // an untouched table stores nothing. Synchronous so a reload sees the write.
    function persist(): void {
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
            // A private-mode or quota failure leaves the in-memory state intact;
            // the preference simply does not survive the reload.
        }
    }

    watch([order, hidden], persist, { flush: "sync" });

    function readPersisted(): PersistedState | null {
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

    // Applies any stored preference over the defaults, reconciling against the
    // live column set: a stored key that no longer exists is dropped, a new
    // column is appended in declaration order (hidden if it is hidden-by-default
    // and the stored state predates it), and the order is sanitized so a fixed
    // column is forced back to the start edge however it was stored (ADR-0025
    // table-level amendment). Called from the component's onMounted so the
    // server render and first paint stay on defaults (no hydration mismatch).
    function hydrate(): void {
        const persisted = readPersisted();

        if (persisted === null) {
            return;
        }

        const declaration = declarationOrder();
        const present = new Set(declaration);
        const kept = persisted.order.filter((key) => present.has(key));
        const appended = declaration.filter((key) => !kept.includes(key));

        order.value = sanitizeOrder([...kept, ...appended]);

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
     * Seeds the reader's column state from an applied SAVED VIEW (ADR-0069 D3).
     *
     * The precedence D3 states, in one place: a view's column state wins for the
     * navigation that applied it, and it WRITES THROUGH, so localStorage stays
     * the zero-setup default and a view is the opt-in server side rather than a
     * competing second store. After this runs there is exactly one answer to
     * "what is my column layout", which is the property that keeps the two from
     * drifting apart.
     *
     * The reconciliation is `hydrate()`'s, deliberately reused rather than
     * rewritten: a stored key naming a column that no longer exists is dropped
     * and a new column is appended in declaration order. That is why the D3 half
     * of the drift contract needed no new code at all.
     *
     * An EMPTY view payload is a real instruction rather than a no-op, and it is
     * why the caller passes the payload rather than a pair of lists: `{}` means
     * the view wants the declared layout, so it resets.
     */
    function applyViewColumns(view: { order?: string[]; hidden?: string[] }): void {
        const declaration = declarationOrder();
        const present = new Set(declaration);
        const kept = (view.order ?? []).filter((key) => present.has(key));
        const appended = declaration.filter((key) => !kept.includes(key));

        order.value = sanitizeOrder([...kept, ...appended]);
        hidden.value = new Set((view.hidden ?? []).filter((key) => present.has(key)));
    }

    const orderedColumns = computed<T[]>(() =>
        order.value.map((key) => columnByKey.value.get(key)).filter((column): column is T => column !== undefined),
    );
    const visibleColumns = computed<T[]>(() => orderedColumns.value.filter((column) => !hidden.value.has(column.key)));
    const toggleableColumns = computed<T[]>(() => orderedColumns.value.filter((column) => column.toggleable === true));
    const reorderableColumns = computed<T[]>(() =>
        tableReorderable ? orderedColumns.value.filter((column) => column.fixed !== true && !hidden.value.has(column.key)) : [],
    );
    const hasReorderable = computed(() => reorderableColumns.value.length > 0);
    const hasToggleable = computed(() => toggleableColumns.value.length > 0);
    const isManageable = computed(() => hasReorderable.value || hasToggleable.value);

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
        order.value = declarationOrder();
        hidden.value = defaultHidden();
    }

    // Moves a reorderable column to another reorderable column's slot within the
    // contiguous reorderable run: the run is permuted, then rewoven into the full
    // order at the reorderable positions, leaving the pinned fixed block at the
    // start edge untouched.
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

        let cursor = 0;
        order.value = order.value.map((key) => (isReorderableColumn(key) ? sequence[cursor++]! : key));
    }

    // Applies a full new order of the reorderable keys (the pointer drag result),
    // rewoven into the pinned positions. Ignores anything that is not a
    // permutation of the current reorderable run, so a stray drag can never drop
    // or duplicate a column.
    function applyReorderableOrder(sequence: string[]): void {
        const current = reorderableColumns.value.map((column) => column.key);

        if (sequence.length !== current.length || !current.every((key) => sequence.includes(key))) {
            return;
        }

        let cursor = 0;
        order.value = order.value.map((key) => (isReorderableColumn(key) ? sequence[cursor++]! : key));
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

        const sequence = reorderableColumns.value.map((column) => column.key);
        const target = sequence.indexOf(grabbedKey.value) + direction;

        if (target < 0 || target >= sequence.length) {
            return;
        }

        move(grabbedKey.value, sequence[target]!);
        announce("reorderMoved", grabbedKey.value);
    }

    function onReorderKeydown(event: KeyboardEvent, key: string): void {
        if (event.key === " " || event.key === "Enter") {
            event.preventDefault();

            if (grabbedKey.value === key) {
                drop();
            } else if (grabbedKey.value === null) {
                grab(key);
            }

            return;
        }

        if (grabbedKey.value !== key) {
            return;
        }

        if (event.key === "ArrowLeft") {
            event.preventDefault();
            step(-1);
        } else if (event.key === "ArrowRight") {
            event.preventDefault();
            step(1);
        } else if (event.key === "Escape") {
            event.preventDefault();
            cancel();
        }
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
        announcement,
        isHidden,
        isReorderableColumn,
        toggle,
        reset,
        move,
        applyReorderableOrder,
        hydrate,
        applyViewColumns,
        onReorderKeydown,
    };
}
