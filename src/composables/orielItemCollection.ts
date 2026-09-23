import { computed, inject, type Ref, ref, watch } from "vue";
import { orielFormKey, type OrielFormContext, useOrielField } from "@/composables/orielForm";
import { deepCloneRow, expandedItems, orphanedErrorKeys, submittedKeyFor } from "@/lib/itemFields";
import type { OrielNode } from "@/protocol";

/**
 * The reserved name a submitted row carries its record key under (ADR-0067 D1).
 *
 * It must match `Repeater::RECORD_KEY` in the core package. It is a fixed
 * reserved name rather than the relation's own key name so an author's field
 * called `id` can never be mistaken for the identity, and so the server strips
 * it with one unconditional unset before the row reaches the write.
 */
export const RECORD_KEY = "__key";

/**
 * The machinery behind a field that owns an ordered collection of item subtrees
 * (ADR-0043 B1).
 *
 * Extracted from the repeater when the Builder arrived, on the reading that a
 * Builder is a Repeater whose items are TYPED. Everything here is what the two
 * genuinely share: one form key holding the whole ordered array, a stable
 * client-minted id per item, the submit-time id-to-index snapshot that makes an
 * index-keyed error routable, the nested form context a child field resolves
 * against without knowing it is inside anything, the add/remove/duplicate/reorder
 * operations, and the drop-keys-on-removal contract from amendment 2.
 *
 * What is NOT here is display: headings, chrome vocabulary, markup, the drag
 * binding's selectors and the picker. Those differ per field and belong to each
 * adapter, which is the ADR-0036 display-concerns split applied again.
 *
 * The two fields differ in exactly three places, and each is a hook rather than a
 * branch:
 *
 * - WHICH TEMPLATE. A repeater has one; a builder has one per block type. So
 *   `addItem()` is handed the template to instantiate rather than finding it.
 * - WHAT AN ITEM IS. `describe()` reads a wire node into an item descriptor, which
 *   is where a builder picks up its `blockType`.
 * - WHAT A ROW IS. `newRow()` builds a fresh row. A builder's row is already the
 *   stored `{type, data}` shape, because its field names say so
 *   (`content.0.data.text`), so no serialisation step was needed on either side:
 *   the row an author stores and the row this holds are the same object.
 */
export interface CollectionItem {
    /** Client-minted and stable for the item's whole life. Never on the wire. */
    readonly id: number;
    /** The item's field subtrees, names still carrying whatever index they arrived with. */
    readonly nodes: readonly OrielNode[];
    /** The server-resolved heading, when the field supplied one. */
    readonly label?: string;
    /** The block type, for a field whose items are typed. Absent for a repeater. */
    readonly blockType?: string;
    /**
     * The related record this item IS, when the field is relationship-backed
     * (ADR-0067 D1). Server-sourced, unlike `id` above, and it DOES go back on
     * the wire — under the reserved row key, so the server can tell which row of
     * the relation a submitted item claims.
     *
     * Absent means "no claim", which is exactly what a newly added row and a
     * clone both are. Nothing here addresses by it: reads and writes still go
     * through `addressOf()`'s positional index, and a reorder still goes through
     * the client-minted `id`.
     */
    readonly recordKey?: string | number;
    collapsed: boolean;
}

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
     * The item descriptor for a row that arrived from OUTSIDE the wire subtree,
     * which is a prefilled modal or a reset (ADR-0018 A2, ADR-0005). There is no
     * expanded node to describe in that case, so the descriptor comes from a
     * template instead, and a TYPED field has to pick the template the row's own
     * type names. Returning undefined means the row cannot be shown.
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
    /** The submit-time snapshot, registered on the parent form by this composable. */
    snapshot: () => void;
}

/**
 * Generic over the ROW (ADR-0064): a repeater's row is a keyed object, a
 * builder's is the stored `{type, data}` shape, and a simple() repeater's is
 * the bare value itself — which is why nothing in here may assume a row is an
 * object except the two path walkers, which guard for it.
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
     * The submit-time snapshot, and the whole of what makes an index-keyed error
     * routable (ADR-0043 N2). It is the item ids in the order the request carried
     * them, so it must be taken when the request LEAVES, not when the array last
     * changed: a reorder after a failed submit changes the array and must NOT
     * change the reading of errors already in the bag.
     */
    const submittedOrder = ref<number[]>([]);

    /**
     * The notices for items that are gone (ADR-0043 amendment 2), each captured at
     * the moment its item left rather than read back out of the bag, because
     * removal DROPS those keys and a dropped key has no message to read.
     */
    const removedNotices = ref<string[]>([]);

    function itemFrom(node: OrielNode, collapsed: boolean): CollectionItem {
        return { id: nextItemId++, ...options.describe(node), collapsed };
    }

    /** An item for a row that has no wire node of its own, or undefined when none can be built. */
    function describedItem(row: TRow): CollectionItem | undefined {
        const descriptor = options.describeForRow(row);

        return descriptor === undefined ? undefined : { id: nextItemId++, ...descriptor, collapsed: false };
    }

    function commit(): void {
        // Deep for the same reason duplicateItem() is: a shallow copy hands the
        // form a payload still pointing at this field's own nested objects, so a
        // later in-place write reaches into state that has already been handed
        // over, including state a request may be carrying (ADR-0062).
        //
        // Identity is merged in HERE rather than held in the row, so nothing
        // below this line can edit it: a row is the author's field values and
        // stays that, and the reserved key is attached at the moment the payload
        // leaves. An item with no key contributes none, which is the create
        // marker (ADR-0067 D1).
        model.value = rows.value.map((row, position) => {
            const clone = deepCloneRow(row);
            const recordKey = items.value[position]?.recordKey;

            if (recordKey === undefined || clone === null || typeof clone !== "object" || Array.isArray(clone)) {
                return clone;
            }

            return { ...(clone as Record<string, unknown>), [RECORD_KEY]: recordKey } as TRow;
        });
    }

    function snapshot(): void {
        submittedOrder.value = items.value.map((item) => item.id);
        // The notices name items that are gone, so the next response cannot speak
        // for them and nothing carries them over. Only a disappearance, never a
        // marking, which is why this one belongs at submit time and the retired
        // verdicts of amendment 4 do not: a key restored here would re-paint a
        // corrected field for the whole round trip.
        removedNotices.value = [];
    }

    /**
     * Takes over every error the next array leaves without a visible owner:
     * captures its message as a notice, then drops the key.
     *
     * The question is amendment D1's own: not "was an item removed" but "is there
     * an error that can no longer be placed". Removing an item that never failed
     * orphans nothing and says nothing.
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
     * Takes an externally supplied array of rows as the truth, growing or shrinking
     * the items to match. Items are kept by position, so an adopt that only changes
     * values leaves every id (and therefore every routed error) where it was.
     */
    function adopt(next: readonly TRow[]): void {
        // An adopt that GROWS has no expanded wire node for the new items, so each
        // one is described from a TEMPLATE instead. This is the prefilled-modal
        // path, and it is load bearing: a modal's subtree is expanded with no
        // record behind it, so the field mounts holding zero items and every row
        // the prefill delivers is a growth. Deriving these from the existing items
        // instead left such a modal showing an empty form over saved data.
        const nextItems = next
            .map((row, index) => items.value[index] ?? describedItem(row))
            .filter((item): item is CollectionItem => item !== undefined);

        claimOrphans(nextItems);
        // Deep rather than the shallow spread this used to be (ADR-0064): a
        // simple() row is not spreadable at all, and a shallow copy of a keyed
        // row left its nested objects shared with the adopted source — the
        // ADR-0062 aliasing family, one hand-off further out.
        rows.value = next.map((row) => deepCloneRow(row));
        items.value = nextItems;
    }

    // The server-expanded items seed both halves at once: the nodes give the
    // shape, their own resolved defaults give the values. Nothing is fetched and
    // nothing is re-derived, which is why a FileUpload inside an item arrives
    // already holding a retained token rather than a storage path.
    function seedFromWire(): void {
        const seeded = expandedItems(options.node(), options.itemType);

        items.value = seeded.map((item) => itemFrom(item, options.collapsedByDefault()));
        rows.value = seeded.map((item) => options.seedRow(item));

        // A prefilled modal (ADR-0018 A2) fills the form from the RECORD, and the
        // prefill channel carries values rather than a schema, so the wire subtree
        // this mounted against was expanded with no record behind it. The form
        // already holds the real rows, and this would otherwise overwrite them with
        // its own blank default on the way up.
        const existing = parent?.value(field.value);

        if (Array.isArray(existing) && existing.length > 0) {
            adopt(existing as TRow[]);

            return;
        }

        commit();
    }

    seedFromWire();

    /**
     * Re-reads each item's SHAPE from the wire when the wire changes, which is what
     * makes a per-row conditional field render (ADR-0053 D4, closing the ADR-0048
     * deferral).
     *
     * The correction that shaped it: the deferral said "the renderer describes every
     * row from the one blank template", and that was only ever true of rows with no
     * expanded node of their own. `seedFromWire()` already describes each SEEDED row
     * from its own node, so two rows of differing shape render correctly on a first
     * load. What was missing is this: after the first render nothing re-read the
     * wire, and a per-row conditional flips on a REACTIVE round trip, which arrives
     * as an `only: ['envelope']` patch of exactly that wire (ADR-0048 D1).
     *
     * Shapes only, never values. The client's rows stay the truth, because the reader
     * may have typed since the request left, and a `$set` write has its own channel
     * (`reactiveWrites`) rather than riding a re-seed. So each item keeps its id, its
     * collapsed state and its row, and takes only the nodes and the server-resolved
     * label from the response.
     *
     * A row the response does not describe keeps the shape it has. That is the
     * client-added case, and it is why the template path stays: a row added with no
     * round trip has no expanded node until the first one happens, which is exactly
     * the reading ADR-0048's close-out recorded.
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

    parent?.onBeforeSubmit?.(snapshot);

    // A reset (ADR-0005 resetOnSuccess) replaces the whole value, and the items
    // have to follow it back. Compared by CONTENT, not by length: a length guard
    // ignored a prefill that happened to deliver as many rows as the schema had
    // expanded, so an edit modal over a one-row record kept the blank row.
    watch(
        () => model.value,
        (value) => {
            const next = Array.isArray(value) ? value : [];

            if (JSON.stringify(next) === JSON.stringify(rows.value)) {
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
        commit();
    }

    /**
     * The same add, landing AFTER `position` rather than at the end (v5's
     * `addBetweenAction()`). It is `addItem`'s body over `duplicateItem`'s splice:
     * both already existed, and the only thing missing was the pair of them.
     *
     * A position outside the list is a no-op rather than an append, because a
     * caller that has lost track of where it is asking to insert has a bug, and
     * silently putting the block somewhere else hides it.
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
        commit();
    }

    function duplicateItem(position: number): void {
        const source = items.value[position];
        const row = rows.value[position];

        if (atMax.value || source === undefined || row === undefined || options.disabled()) {
            return;
        }

        // The clone takes a fresh client id AND drops any record key: a copy of a
        // row is a NEW record, never a second claim on the one it came from
        // (ADR-0067 D4b). Keeping it would make two submitted rows claim one
        // record, and the second would overwrite the first. v5 lands the same way
        // by accident — its clone mints a fresh uuid, so the copy misses the
        // existing-records map — but it copies the source's whole attribute set
        // INCLUDING the primary key into the new row's data, which a
        // mass-assignable model then fills.
        const { recordKey: _cloned, ...identityless } = source;

        items.value = [
            ...items.value.slice(0, position + 1),
            { ...identityless, id: nextItemId++ },
            ...items.value.slice(position + 1),
        ];
        // Deep, not shallow. A shallow copy left a duplicated Builder block
        // sharing its `data` object with the block it came from, so editing the
        // copy rewrote the original (ADR-0062); see deepCloneRow.
        rows.value = [...rows.value.slice(0, position + 1), deepCloneRow(row), ...rows.value.slice(position + 1)];
        commit();
    }

    function removeItem(position: number): void {
        if (atMin.value || options.disabled()) {
            return;
        }

        const nextItems = items.value.filter((_, index) => index !== position);

        // Before the state changes, so the bag drop and the item's disappearance
        // land in the same render and no matcher ever sees the key without its row.
        claimOrphans(nextItems);
        items.value = nextItems;
        rows.value = rows.value.filter((_, index) => index !== position);
        commit();
    }

    function move(from: number, to: number): void {
        if (to < 0 || to >= items.value.length) {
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
        commit();
    }

    /** The reorder itself, driven by item id so it never reads a DOM position. */
    function applyOrder(sequence: readonly number[]): void {
        const positionOf = new Map(items.value.map((item, position) => [item.id, position]));
        const ordered = sequence
            .map((id) => positionOf.get(id))
            .filter((position): position is number => position !== undefined);

        if (ordered.length !== items.value.length) {
            return;
        }

        items.value = ordered.map((position) => items.value[position]!);
        rows.value = ordered.map((position) => rows.value[position]!);
        commit();
    }

    /**
     * The bag key a child field at its CURRENT name should read, or undefined when
     * the item was added after the submit, so no key in the bag can belong to it.
     *
     * There is no second reason any more. Answering an error used to be a
     * suppression held here over a bag that kept the key (amendment 1, D1); it is
     * now a retirement of the key itself, in the one place every field's writes
     * pass through (amendment 4). Reading the bag is therefore only ever reading
     * verdicts that still stand.
     */
    function liveKeyFor(name: string): string | undefined {
        return submittedKeyFor(name, field.value, submittedOrder.value, items.value);
    }

    /**
     * Resolves a child's absolute name to the row index holding its value and
     * the path within that row.
     *
     * The path may be several segments deep, which is the whole of what a Builder
     * needed: a repeater's child is `items.0.title` and addresses `title`, while a
     * builder's is `content.0.data.text` and addresses `data.text`. A simple()
     * repeater's child is the BARE `items.0` (ADR-0064 D1), whose path is EMPTY:
     * the row itself is the value, so a read returns it and a write replaces it
     * at the index — which is why the address carries the index rather than the
     * row object.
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
     * The nested form context every field inside an item resolves against.
     *
     * Reads and writes address this field's own array by position, so reordering
     * the array is all a reorder has to do: a child's name is derived from where
     * its item sits, never stored, so there is no name migration and no state to
     * move.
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
                // A bare write REPLACES the row (ADR-0064 D1): a simple() row is
                // the value itself, so there is nothing inside it to walk into.
                rows.value[address.index] = value as TRow;
            } else {
                const row = rows.value[address.index];

                if (typeof row !== "object" || row === null) {
                    return;
                }

                writePath(row as Record<string, unknown>, address.path, value);
            }

            // The edited field's own key is retired by useOrielField before
            // this is ever called. What is left is the removed-item block,
            // which names items no longer on screen: no edit can be aimed at
            // it directly, so any edit inside the field answers it, and
            // otherwise it would never clear (amendment 1, D1).
            removedNotices.value = [];
            commit();
            // The live() signal for THIS field, by its own name, and AFTER the
            // commit above rather than before it. Both halves were found the hard
            // way (ADR-0053 D4): without the signal a live() field inside an item
            // did no round trip at all, because a repeater's child writes into
            // its row and the collection commits the ARRAY, so the only name the
            // form ever saw was the array's and no repeater is itself live. And
            // with the signal in the wrong place the round trip posted the state
            // as it was BEFORE the change, so the server evaluated the condition
            // against the old value and revealed nothing.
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
        // Forwarded untranslated: the only keys a caller can hold are ones this
        // context's own errorKeysFor() handed out, already qualified in the
        // parent's namespace.
        clearErrors: (keys) => parent?.clearErrors(keys),
        // Per-item live validation is deliberately the array's own check, the same
        // contract ADR-0027 D2 set for every compound field.
        validate: () => validate(),
        // Forwarded with the child's ABSOLUTE name, exactly as liveChanged is and
        // for the same reason: the form's trigger maps are keyed by the name the
        // wire emitted, and a child inside a row is only reachable under that key
        // or its template's wildcard (ADR-0068 D4).
        blurred: (name) => {
            const key = liveKeyFor(name);

            if (key !== undefined) {
                parent?.blurred?.(key);
            }
        },
        validateOnly: (patterns, outcome) => parent?.validateOnly(patterns, outcome),
        onBeforeSubmit: (callback) => parent?.onBeforeSubmit?.(callback),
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
    };
}
