import { computed, inject, onScopeDispose, type Ref, ref, watch } from "vue";
import { orielFormKey, type OrielFormContext, useOrielField } from "@/composables/orielForm";
import { deepCloneRow, expandedItems, orphanedErrorKeys, submittedKeyFor } from "@/lib/itemFields";
import { stringifyJson } from "@/lib/json";
import { collectLiveModifiers } from "@/lib/formScan";
import type { OrielNode } from "@/protocol";

/**
 * The reserved name a submitted row carries its record key under, matching `Repeater::RECORD_KEY`
 * in core. Fixed rather than the relation's key name, so an author's field called `id` is never
 * mistaken for the identity and the server strips it with one unconditional unset.
 */
export const RECORD_KEY = "__key";

/**
 * The machinery behind a field owning an ordered collection of item subtrees. A Builder is a
 * Repeater whose items are typed; what they share is here: one form key holding the ordered array,
 * a stable client-minted id per item, the submit-time id-to-index snapshot that routes an
 * index-keyed error, the nested form context a child resolves against, add, remove, duplicate and
 * reorder, and dropping keys on removal.
 *
 * Display is not here: headings, chrome, markup, the drag binding's selectors and the picker
 * belong to each adapter.
 *
 * The two differ in three places, each a hook:
 *
 * - Which template: a repeater has one, a builder one per block type, so `addItem()` is handed the
 * template.
 * - What an item is: `describe()` reads a wire node into a descriptor, where a builder picks up
 * its `blockType`.
 * - What a row is: `newRow()` builds a fresh row. A builder's row is already the stored `{type,
 * data}` shape, as its field names say (`content.0.data.text`), so the row stored and the row held
 * are the same object.
 */
export interface CollectionItem {
    /** Client-minted and stable for the item's life; never on the wire. */
    readonly id: number;
    /** The item's field subtrees, names still carrying the index they arrived with. */
    readonly nodes: readonly OrielNode[];
    /** The server-resolved heading, when the field supplied one. */
    readonly label?: string;
    /** The block type, for a field whose items are typed. Absent for a repeater. */
    readonly blockType?: string;
    /**
     * The related record this item is, for a relationship-backed field. Server-sourced, unlike
     * `id`, and it goes back on the wire under the reserved row key so the server can tell which
     * relation row an item claims. Absent means no claim, which a new row and a clone both are.
     * Nothing addresses by it: reads and writes go through `addressOf()`'s index, and a reorder
     * through the client id.
     */
    readonly recordKey?: string | number | bigint;
    /** What the server answered for this item about the field's item actions, by key. */
    readonly actionOverrides?: ItemActionOverrides;
    collapsed: boolean;
}

/** An item action hidden for one item, or the url its closure answered for that item. */
export type ItemActionOverrides = Record<string, { hidden?: boolean; url?: string }>;

/** What `describe()` reads off a wire node: an item minus the parts this owns. */
export type ItemDescriptor = Omit<CollectionItem, "id" | "collapsed">;

export interface ItemCollectionOptions<TRow = Record<string, unknown>> {
    /** This field's own name, which every item path is built from. */
    field: () => string;
    /** The field's wire node, whose children are the server-expanded items. */
    node: () => OrielNode;
    /** The node type marking one item boundary (`repeater-item`, `builder-item`). */
    itemType: string;
    collapsedByDefault: () => boolean;
    disabled: () => boolean;
    minItems: () => number | undefined;
    maxItems: () => number | undefined;
    /** Reads a wire item (expanded or template) into an item descriptor. */
    describe: (node: OrielNode) => ItemDescriptor;
    /** The row a freshly added item starts from, given the template it came from. */
    newRow: (template: OrielNode) => TRow;
    /** The row an expanded wire item arrived holding. */
    seedRow: (node: OrielNode) => TRow;
    /**
     * The descriptor for a row arriving from outside the wire subtree (a prefilled modal or a
     * reset). There is no expanded node to describe, so it comes from a template, and a typed
     * field picks the template the row's own type names. Undefined means the row cannot be shown.
     */
    describeForRow: (row: TRow) => ItemDescriptor | undefined;
    /** The field-level notice for an error whose item is gone. */
    removedNotice: (position: number, message: string | undefined) => string;
}

export interface ItemCollection<TRow = Record<string, unknown>> {
    items: Ref<CollectionItem[]>;
    rows: Ref<TRow[]>;
    atMin: Ref<boolean>;
    atMax: Ref<boolean>;
    /** The field's own array-level errors plus the notices for items that are gone. */
    displayErrors: Ref<string[] | undefined>;
    nestedContext: OrielFormContext;
    addItem: (template: OrielNode | undefined, row?: TRow) => void;
    addItemAt: (position: number, template: OrielNode | undefined, row?: TRow) => void;
    duplicateItem: (position: number) => void;
    removeItem: (position: number) => void;
    move: (from: number, to: number) => void;
    applyOrder: (sequence: readonly number[]) => void;
    /** The submit-time snapshot, registered on the parent form here. */
    snapshot: () => void;
    committedRows: () => TRow[];
    /** Takes an item action's answer as the rows the list holds, matching items by record key. */
    applyAnswer: (next: readonly TRow[]) => void;
}

/**
 * Generic over the row: a repeater's row is a keyed object, a builder's the stored `{type, data}`
 * shape, and a simple() repeater's the bare value, so nothing here may assume a row is an object
 * except the two path walkers, which guard for it.
 */
export function useItemCollection<TRow = Record<string, unknown>>(
    options: ItemCollectionOptions<TRow>,
): ItemCollection<TRow> {
    const parent = inject(orielFormKey, undefined);
    const field = computed(() => options.field());

    const { model, validate } = useOrielField<TRow[]>(() => options.field(), [], {
        ownsSubtreeState: true,
    });

    let nextItemId = 0;

    const items = ref<CollectionItem[]>([]);
    const rows = ref([]) as Ref<TRow[]>;

    /**
     * The submit-time snapshot, what makes an index-keyed error routable: item ids in the order
     * the request carried them, taken when the request leaves, since a reorder after a failed
     * submit must not change how errors already in the bag are read.
     */
    const submittedOrder = ref<number[]>([]);

    /**
     * The notices for items that are gone, each captured when its item left rather than read back
     * from the bag, because removal drops those keys and a dropped key has no message.
     */
    const removedNotices = ref<string[]>([]);

    function itemFrom(node: OrielNode, collapsed: boolean): CollectionItem {
        return { id: nextItemId++, ...options.describe(node), collapsed };
    }

    /** An item for a row with no wire node of its own, or undefined when none can be built. */
    function describedItem(row: TRow): CollectionItem | undefined {
        const descriptor = options.describeForRow(row);

        return descriptor === undefined ? undefined : { id: nextItemId++, ...descriptor, collapsed: false };
    }

    /**
     * The record key a row arrives carrying, read off it: identity lives on the item, never in
     * the row.
     */
    function splitRecordKey(raw: TRow): { key: CollectionItem["recordKey"]; row: TRow } {
        if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
            return { key: undefined, row: raw };
        }

        const { [RECORD_KEY]: claimed, ...rest } = raw as Record<string, unknown>;
        const key = typeof claimed === "string" || typeof claimed === "number" || typeof claimed === "bigint" ? claimed : undefined;

        return { key, row: rest as TRow };
    }

    /** The rows as the form holds them: what commit() writes and an item action posts. */
    function committedRows(): TRow[] {
        // Deep, as for duplicateItem(): a shallow copy would hand the form a payload still
        // pointing at this field's nested objects, so a later in-place write would reach state
        // already handed over, including state a request carries.
        //
        // Identity is merged in here rather than held in the row, so nothing below can edit it: a
        // row is the author's field values, and the reserved key attaches as the payload leaves.
        // An item with no key contributes none, the create marker.
        return rows.value.map((row, position) => {
            const clone = deepCloneRow(row);
            const recordKey = items.value[position]?.recordKey;

            if (recordKey === undefined || clone === null || typeof clone !== "object" || Array.isArray(clone)) {
                return clone;
            }

            return { ...(clone as Record<string, unknown>), [RECORD_KEY]: recordKey } as TRow;
        });
    }

    function commit(): void {
        model.value = committedRows();
    }

    /**
     * An add, clone, delete or reorder: v5 runs these as server actions that call the field's
     * afterStateUpdated(), so a field marked `liveItems` sends its own round trip after each.
     */
    function commitItems(): boolean {
        commit();

        if (options.node().props?.liveItems !== true) {
            return false;
        }

        parent?.reevaluate?.(field.value);

        return true;
    }

    function snapshot(): void {
        submittedOrder.value = items.value.map((item) => item.id);
        // The notices name items that are gone, so the next response cannot speak for them and
        // nothing carries them over; clearing them belongs at submit time.
        removedNotices.value = [];
    }

    /**
     * Takes over every error the next array leaves without a visible owner: captures its message
     * as a notice, then drops the key. The question is whether an error can no longer be placed,
     * not whether an item was removed: removing an item that never failed orphans nothing.
     */
    function claimOrphans(next: readonly CollectionItem[]): void {
        const orphans = orphanedErrorKeys(
            parent?.errorKeysFor(field.value) ?? [],
            field.value,
            submittedOrder.value,
            next,
        );

        if (orphans.length === 0) {
            return;
        }

        removedNotices.value = [
            ...removedNotices.value,
            ...orphans.map((orphan) => options.removedNotice(orphan.position, parent?.errorFor(orphan.key))),
        ];

        parent?.clearErrors(orphans.map((orphan) => orphan.key));
    }

    /**
     * Takes an externally supplied array of rows as the truth, growing or shrinking the items to
     * match. Items are kept by position, so an adopt that only changes values leaves every id, and
     * every routed error, where it was.
     */
    function adopt(next: readonly TRow[]): void {
        // An adopt that grows has no expanded node for the new items, so each is described from a
        // template. This is the prefilled-modal path: a modal's subtree is expanded with no
        // record, so the field mounts with zero items and every prefilled row is a growth. A key
        // the row carries moves onto its item, so a clone of the row claims nothing; a row with
        // none (the form's own seed) leaves the item's claim as the wire gave it.
        const split = next.map(splitRecordKey);
        const nextItems = split
            .map(({ key, row }, index) => {
                const item = items.value[index] ?? describedItem(row);

                return item === undefined || key === undefined ? item : { ...item, recordKey: key };
            })
            .filter((item): item is CollectionItem => item !== undefined);

        claimOrphans(nextItems);
        // Deep: a simple() row cannot be spread at all, and a shallow copy of a keyed row would
        // share its nested objects with the adopted source.
        rows.value = split.map(({ row }) => deepCloneRow(row));
        items.value = nextItems;
    }

    /**
     * An item action's answer. A row naming a record it holds keeps that item, wherever the answer
     * moved it. A row with no key keeps the keyless item at its own position when that item is of
     * the row's type, and is otherwise a new item, so an identity never follows a position and a
     * builder never draws one block's fields over another's row. The reserved key is read off the
     * answer and never stored in the row.
     */
    function applyAnswer(next: readonly TRow[]): void {
        const held = items.value;
        const used = new Set<number>();
        const nextItems: CollectionItem[] = [];
        const nextRows: TRow[] = [];

        next.forEach((raw, index) => {
            const { key, row } = splitRecordKey(raw);
            const type = row !== null && typeof row === "object" && !Array.isArray(row) ? (row as Record<string, unknown>).type : undefined;

            let item = key === undefined ? undefined : held.find((candidate) => candidate.recordKey === key && !used.has(candidate.id));
            const positional = held[index];

            if (
                item === undefined &&
                key === undefined &&
                positional !== undefined &&
                positional.recordKey === undefined &&
                !used.has(positional.id) &&
                (positional.blockType === undefined || positional.blockType === type)
            ) {
                item = positional;
            }

            const chosen = item ?? describedItem(row);

            if (chosen === undefined) {
                return;
            }

            const kept = item === undefined && key !== undefined ? { ...chosen, recordKey: key } : chosen;

            used.add(kept.id);
            nextItems.push(kept);
            nextRows.push(deepCloneRow(row));
        });

        claimOrphans(nextItems);
        rows.value = nextRows;
        items.value = nextItems;
        commit();
    }

    // The server-expanded items seed both halves at once: the nodes give the shape, their resolved
    // defaults the values. Nothing is fetched or re-derived, which is why a FileUpload inside an
    // item arrives holding a retained token rather than a storage path.
    function seedFromWire(): void {
        const seeded = expandedItems(options.node(), options.itemType);

        items.value = seeded.map((item) => itemFrom(item, options.collapsedByDefault()));
        rows.value = seeded.map((item) => options.seedRow(item));

        // A prefilled modal fills the form from the record, and the prefill channel carries
        // values, not a schema, so the subtree this mounted against was expanded with no record.
        // The form already holds the real rows, which this would otherwise overwrite with its
        // blank default.
        const existing = parent?.value(field.value);

        if (Array.isArray(existing) && existing.length > 0) {
            adopt(existing as TRow[]);

            return;
        }

        commit();
    }

    seedFromWire();

    /**
     * Re-reads each item's shape from the wire when it changes, which is what makes a per-row
     * conditional field render. A per-row conditional flips on a reactive round trip, which
     * arrives as an `only: ['envelope']` patch of exactly this wire.
     *
     * Shapes only, never values: the client's rows stay the truth, since the reader may have typed
     * since the request left, and a `$set` has its own channel (`reactiveWrites`). Each item keeps
     * its id, collapsed state and row, taking only the nodes and server-resolved label.
     *
     * A row the response does not describe keeps its shape: a row added with no round trip has no
     * expanded node until the first one happens, which is why the template path stays.
     */
    watch(
        () => options.node(),
        () => {
            const seeded = expandedItems(options.node(), options.itemType);

            if (seeded.length === 0) {
                return;
            }

            items.value = items.value.map((item, index) => {
                const node = seeded[index];

                return node === undefined ? item : { ...item, ...options.describe(node) };
            });
        },
    );

    const dropSnapshot = parent?.onBeforeSubmit?.(snapshot);
    onScopeDispose(() => dropSnapshot?.(), true);

    // A reset replaces the whole value, and the items follow it. Compared by content, not length:
    // a prefill delivering as many rows as the schema expanded would otherwise keep the blank row.
    watch(
        () => model.value,
        (value) => {
            const next = Array.isArray(value) ? value : [];

            if (stringifyJson(next) === stringifyJson(rows.value)) {
                return;
            }

            adopt(next as TRow[]);
        },
    );

    const atMax = computed(() => {
        const max = options.maxItems();

        return max !== undefined && items.value.length >= max;
    });

    const atMin = computed(() => {
        const min = options.minItems();

        return min !== undefined && items.value.length <= min;
    });

    function addItem(template: OrielNode | undefined, row?: TRow): void {
        if (atMax.value || options.disabled() || template === undefined) {
            return;
        }

        items.value = [...items.value, itemFrom(template, false)];
        rows.value = [...rows.value, row ?? options.newRow(template)];
        commitItems();
    }

    /**
     * The same add, landing after `position` rather than at the end, as in v5. A position outside
     * the list is a no-op rather than an append, since a caller that lost track of where it
     * inserts has a bug, and silently inserting elsewhere would hide it.
     */
    function addItemAt(position: number, template: OrielNode | undefined, row?: TRow): void {
        if (atMax.value || options.disabled() || template === undefined) {
            return;
        }

        if (position < 0 || position >= items.value.length) {
            return;
        }

        items.value = [
            ...items.value.slice(0, position + 1),
            itemFrom(template, false),
            ...items.value.slice(position + 1),
        ];
        rows.value = [
            ...rows.value.slice(0, position + 1),
            row ?? options.newRow(template),
            ...rows.value.slice(position + 1),
        ];
        commitItems();
    }

    function duplicateItem(position: number): void {
        const source = items.value[position];
        const row = rows.value[position];

        if (atMax.value || source === undefined || row === undefined || options.disabled()) {
            return;
        }

        // The clone takes a fresh client id and drops any record key: a copy is a new record,
        // never a second claim on the one it came from, or two submitted rows would claim one
        // record and the second would overwrite the first. v5 mints a fresh uuid but copies the
        // source's primary key into the new row's data, which a mass-assignable model then fills.
        const { recordKey: _cloned, ...identityless } = source;

        items.value = [
            ...items.value.slice(0, position + 1),
            { ...identityless, id: nextItemId++ },
            ...items.value.slice(position + 1),
        ];
        // Deep, not shallow: a shallow copy would leave a duplicated Builder block sharing its
        // `data` object with the original, so editing the copy rewrote it (see deepCloneRow).
        rows.value = [...rows.value.slice(0, position + 1), deepCloneRow(row), ...rows.value.slice(position + 1)];
        commitItems();
    }

    function removeItem(position: number): void {
        if (atMin.value || options.disabled()) {
            return;
        }

        const nextItems = items.value.filter((_, index) => index !== position);

        // Before the state changes, so the bag drop and the item's disappearance land in one
        // render and no matcher sees the key without its row.
        claimOrphans(nextItems);
        items.value = nextItems;
        rows.value = rows.value.filter((_, index) => index !== position);

        // A removal changes every remaining row's siblings, which a live field's server-computed
        // state may read (ADR-0158); the field's own round trip already re-evaluates them.
        if (!commitItems() && collectLiveModifiers(options.node()).size > 0) {
            parent?.reevaluate?.();
        }
    }

    function move(from: number, to: number): void {
        if (options.disabled() || to < 0 || to >= items.value.length) {
            return;
        }

        const nextItems = [...items.value];
        const nextRows = [...rows.value];
        const [item] = nextItems.splice(from, 1);
        const [row] = nextRows.splice(from, 1);

        if (item === undefined || row === undefined) {
            return;
        }

        nextItems.splice(to, 0, item);
        nextRows.splice(to, 0, row);
        items.value = nextItems;
        rows.value = nextRows;
        commitItems();
    }

    /** The reorder itself, driven by item id so it never reads a DOM position. */
    function applyOrder(sequence: readonly number[]): void {
        if (options.disabled()) {
            return;
        }

        const positionOf = new Map(items.value.map((item, position) => [item.id, position]));
        const ordered = sequence
            .map((id) => positionOf.get(id))
            .filter((position): position is number => position !== undefined);

        if (ordered.length !== items.value.length) {
            return;
        }

        items.value = ordered.map((position) => items.value[position]!);
        rows.value = ordered.map((position) => rows.value[position]!);
        commitItems();
    }

    /**
     * The bag key a child field at its current name should read, or undefined when the item was
     * added after the submit, so no key can belong to it. Answering an error is a retirement of
     * the key itself where every field's writes pass, so reading the bag only reads verdicts that
     * still stand.
     */
    function liveKeyFor(name: string): string | undefined {
        return submittedKeyFor(name, field.value, submittedOrder.value, items.value);
    }

    /**
     * Resolves a child's absolute name to the row index holding its value and the path within that
     * row. The path may be several segments deep: a repeater's `items.0.title` addresses `title`,
     * a builder's `content.0.data.text` addresses `data.text`. A simple() repeater's bare
     * `items.0` has an empty path: the row is the value, so a read returns it and a write replaces
     * it at the index, which is why the address carries the index rather than the row object.
     */
    function addressOf(name: string): { index: number; path: string[] } | undefined {
        if (!name.startsWith(`${field.value}.`)) {
            return undefined;
        }

        const rest = name.slice(field.value.length + 1);
        const separator = rest.indexOf(".");
        const indexPart = separator === -1 ? rest : rest.slice(0, separator);
        const index = Number(indexPart);

        if (indexPart === "" || !Number.isInteger(index) || index < 0) {
            return undefined;
        }

        return { index, path: separator === -1 ? [] : rest.slice(separator + 1).split(".") };
    }

    function readPath(row: Record<string, unknown>, path: readonly string[]): unknown {
        let current: unknown = row;

        for (const segment of path) {
            if (typeof current !== "object" || current === null) {
                return undefined;
            }

            current = (current as Record<string, unknown>)[segment];
        }

        return current;
    }

    function writePath(row: Record<string, unknown>, path: readonly string[], value: unknown): void {
        let current: Record<string, unknown> = row;

        for (const segment of path.slice(0, -1)) {
            const next = current[segment];

            if (typeof next !== "object" || next === null) {
                current[segment] = {};
            }

            current = current[segment] as Record<string, unknown>;
        }

        const last = path[path.length - 1];

        if (last !== undefined) {
            current[last] = value;
        }
    }

    /**
     * The nested form context every field inside an item resolves against. Reads and writes
     * address this field's array by position, so reordering the array is all a reorder does: a
     * child's name is derived from where its item sits, never stored.
     */
    const nestedContext: OrielFormContext = {
        value: (name) => {
            const address = addressOf(name);

            if (address === undefined) {
                return undefined;
            }

            const row = rows.value[address.index];

            if (address.path.length === 0) {
                return row;
            }

            return typeof row === "object" && row !== null
                ? readPath(row as Record<string, unknown>, address.path)
                : undefined;
        },
        setValue: (name, value) => {
            const address = addressOf(name);

            if (address === undefined || address.index >= rows.value.length) {
                return;
            }

            if (address.path.length === 0) {
                // A bare write replaces the row: a simple() row is the value itself.
                rows.value[address.index] = value as TRow;
            } else {
                const row = rows.value[address.index];

                if (typeof row !== "object" || row === null) {
                    return;
                }

                writePath(row as Record<string, unknown>, address.path, value);
            }

            // The edited field's own key is retired by useOrielField before this runs. What
            // remains is the removed-item block, naming items no longer on screen: no edit can
            // target it, so any edit inside the field answers it, or it would never clear.
            removedNotices.value = [];
            commit();
            // The live() signal for this field, by its own name, after the commit above. Without
            // the signal a live() field inside an item would do no round trip, since the
            // collection commits the array and no repeater is itself live; sent before the commit,
            // the round trip would post the old value.
            parent?.liveChanged?.(name);
        },
        errorFor: (name) => {
            const key = liveKeyFor(name);

            return key === undefined ? undefined : parent?.errorFor(key);
        },
        errorsFor: (name) => {
            const key = liveKeyFor(name);

            return key === undefined ? [] : (parent?.errorsFor(key) ?? []);
        },
        errorKeysFor: (name) => {
            const key = liveKeyFor(name);

            return key === undefined ? [] : (parent?.errorKeysFor(key) ?? []);
        },
        // Forwarded untranslated: the only keys a caller can hold are ones this context's
        // errorKeysFor() handed out, already qualified in the parent's namespace.
        clearErrors: (keys) => parent?.clearErrors(keys),
        setErrors: (errors) => parent?.setErrors(errors),
        // Per-item live validation is the array's own check, the contract every compound field
        // follows.
        validate: () => validate(),
        // Forwarded with the child's absolute name, as liveChanged is: the form's trigger maps are
        // keyed by the name the wire emitted or its template's wildcard. Not through liveKeyFor,
        // the error bag's namespace, which has no key for a row added since the last submit.
        blurred: (name) => parent?.blurred?.(name),
        validateOnly: (patterns, outcome) => parent?.validateOnly(patterns, outcome),
        onBeforeSubmit: (callback) => parent?.onBeforeSubmit?.(callback),
        trackWork: () => parent?.trackWork?.() ?? (() => {}),
    };

    /** The field's own array-level errors, never an item's. */
    const displayErrors = computed<string[] | undefined>(() => {
        const own = parent?.errorFor(field.value);
        const all = [...(own === undefined ? [] : [own]), ...removedNotices.value];

        return all.length > 0 ? all : undefined;
    });

    return {
        items,
        rows,
        atMin,
        atMax,
        displayErrors,
        nestedContext,
        addItem,
        addItemAt,
        duplicateItem,
        removeItem,
        move,
        applyOrder,
        snapshot,
        committedRows,
        applyAnswer,
    };
}
