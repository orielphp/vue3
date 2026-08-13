import type { OrielNode } from "@/protocol";

/**
 * The pure half of every field that expands one declared subtree once per item
 * (ADR-0043, generalised for the Builder in B1), kept out of the components so
 * the things the ADR actually decided can be pinned without mounting anything.
 *
 * Nothing here knows which field is calling. Every function is parameterised by
 * the field's own name, and the path parser was written as index-plus-REMAINDER
 * rather than index-plus-one-segment, which is why a builder's deeper
 * `content.0.data.text` routed through it with no change at all: the suffix is
 * simply longer.
 *
 * N1: the server sends expanded item subtrees plus one blank TEMPLATE whose
 * field names carry Laravel's wildcard in place of an index. Instantiating an
 * item is substituting that wildcard.
 *
 * N2: a validation error comes back keyed by the index the item occupied when it
 * was SUBMITTED. Routing it means resolving that index to the stable id it
 * belonged to, then that id to wherever the item sits now.
 */

/** The wildcard the core writes into a template field's name. */
export const INDEX_WILDCARD = "*";

/**
 * A row copied deeply enough that nothing inside it is still shared with the row
 * it came from (ADR-0062).
 *
 * A shallow `{...row}` is not enough, and the defect it caused is the reason
 * this exists. A Builder's row is `{type, data: {...}}`, so a shallow copy left
 * the CLONE and its SOURCE pointing at one `data` object; the nested write path
 * walks INTO that object to reach `data.text`, so editing a duplicated block
 * silently rewrote the block it was duplicated from. A Repeater escaped it only
 * because its leaf writes replace at the row's top level and never walk in,
 * which makes this a difference in depth rather than in kind, and exactly the
 * kind of thing that comes back the moment a row grows a nested value.
 *
 * Plain objects and arrays are rebuilt; everything else is carried by reference
 * on purpose. A File chosen in an upload, a Date, a Blob: these are values a row
 * legitimately holds and that a structural copy would either corrupt or refuse,
 * and none of them is a container this write path can descend into.
 */
export function deepCloneRow<T>(value: T): T {
    if (Array.isArray(value)) {
        return value.map((entry) => deepCloneRow(entry)) as T;
    }

    if (value === null || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) {
        return value;
    }

    return Object.fromEntries(
        Object.entries(value as Record<string, unknown>).map(([key, entry]) => [key, deepCloneRow(entry)]),
    ) as T;
}

/**
 * All these functions need of an item: its stable client id. Kept this narrow so
 * the routing helpers stay indifferent to what else an item carries, which is
 * what let a typed builder block reuse them unchanged.
 *
 * The helpers take it as a type PARAMETER bounded by this rather than as this
 * type directly, so a caller passing a richer item (a repeater row, a typed
 * block) is inferred rather than flagged for the extra properties it carries.
 */
export interface ItemIdentity {
    readonly id: number;
}

/**
 * The TEMPLATE name for a live item field: every numeric segment replaced by the
 * wildcard the core writes into a template's field names (ADR-0053 D4).
 *
 * A collection's wire subtree carries one expanded item per row the server knew
 * about, plus the blank template. So a row the reader ADDED has a field name the
 * server has never emitted (`lines.2.kind`), and anything keyed by the names on the
 * wire cannot find it. Its template sibling (`lines.*.kind`) is what describes it,
 * which is the same substitution the item expansion performs in the other direction.
 */
export function templateNameFor(name: string): string {
    return name.replace(/\.\d+(?=\.)/g, `.${INDEX_WILDCARD}`);
}

/**
 * The bare-path variant (ADR-0064 D1): also wildcards a TRAILING numeric
 * segment, which templateNameFor deliberately refuses — `tags.1` is a compound
 * field's own child key (ADR-0027), not an item path. A caller uses this as a
 * LAST fallback only: the keys it is matched against are wire field names, and
 * only a simple() repeater's template ever carries a bare-wildcard name
 * (`items.*`), so a value key wildcarded here matches nothing rather than the
 * wrong thing.
 */
export function bareTemplateNameFor(name: string): string {
    return templateNameFor(name).replace(/\.\d+$/, `.${INDEX_WILDCARD}`);
}

/**
 * Splits `items.0.title` (or `items.*.title`) into its index and the rest.
 *
 * A BARE path — `items.0` with nothing after the index — parses with an empty
 * suffix (ADR-0064 D1): a simple() repeater's one field is named by the row's
 * own path because the row IS the value, so the suffix has nothing to say.
 * Everything downstream that joins the parts back together goes through
 * joinPath(), which is what keeps a bare name from growing a trailing dot.
 */
function parsePath(name: string, field: string): { index: string; suffix: string } | undefined {
    if (!name.startsWith(`${field}.`)) {
        return undefined;
    }

    const rest = name.slice(field.length + 1);
    const separator = rest.indexOf(".");

    if (separator === -1) {
        return rest === "" ? undefined : { index: rest, suffix: "" };
    }

    if (separator < 1) {
        return undefined;
    }

    return { index: rest.slice(0, separator), suffix: rest.slice(separator + 1) };
}

/** The inverse of parsePath: a bare suffix joins back without a trailing dot. */
function joinPath(field: string, index: number | string, suffix: string): string {
    return suffix === "" ? `${field}.${index}` : `${field}.${index}.${suffix}`;
}

/**
 * The same node subtree with every field name re-indexed. Returns fresh objects
 * throughout: an item's nodes are rendered at whatever position it currently
 * occupies, so rewriting in place would mutate the item every other item is
 * derived from.
 */
export function withIndex(nodes: readonly OrielNode[], field: string, index: number | string): OrielNode[] {
    return nodes.map((node) => {
        const next: OrielNode = { ...node };
        const name = node.props?.name;

        if (typeof name === "string") {
            const parsed = parsePath(name, field);

            if (parsed !== undefined) {
                next.props = { ...node.props, name: joinPath(field, index, parsed.suffix) };
            }
        }

        if (node.children !== undefined) {
            next.children = withIndex(node.children, field, index);
        }

        if (node.slots !== undefined) {
            next.slots = Object.fromEntries(
                Object.entries(node.slots).map(([region, children]) => [region, withIndex(children, field, index)]),
            );
        }

        return next;
    });
}

/**
 * The row of values a server-expanded item arrived with, read out of its own
 * field nodes' defaults.
 *
 * The defaults are already correct because the SERVER resolved them: a
 * FileUpload's default is a retained token rather than the stored path, and only
 * the field knew how to turn one into the other. Reading them back here is why
 * the client never has to reimplement fill().
 */
export function rowFromNodes(
    nodes: readonly OrielNode[],
    field: string,
    fallback: (node: OrielNode) => unknown,
    into: Record<string, unknown> = {},
): Record<string, unknown> {
    for (const node of nodes) {
        const name = node.props?.name;

        if (typeof name === "string") {
            const parsed = parsePath(name, field);

            if (parsed !== undefined && parsed.suffix !== "") {
                // Written along the suffix PATH rather than at a flat key. A
                // repeater's suffix is always one segment (a field inside an item
                // is guarded against a dotted name), so this is a no-op there; a
                // builder's `data.text` becomes the nested `{data: {text}}` that
                // its stored shape actually is. A BARE name (empty suffix) is a
                // simple() row, which is not an object at all — simpleRowValue()
                // is its reader, so it is skipped here rather than written at a
                // key nothing owns.
                //
                // Cloned at the hand-off (ADR-0063 V3): a wire default is an
                // object the NODE owns, and this call runs once per row built
                // from that node, so writing it by reference gave every row
                // added from one template one shared map — with each other and
                // with the wire itself. Not live only because no field mutates
                // its model in place, which is exactly how the ADR-0062 Builder
                // clone defect started.
                writeInto(into, parsed.suffix.split("."), deepCloneRow(node.props?.default ?? fallback(node)));
            }
        }

        rowFromNodes(node.children ?? [], field, fallback, into);

        for (const children of Object.values(node.slots ?? {})) {
            rowFromNodes(children, field, fallback, into);
        }
    }

    return into;
}

/**
 * The one bare value a simple() repeater's item arrived holding (ADR-0064 D1).
 *
 * The counterpart of rowFromNodes() for a row that is not an object: the item
 * holds exactly one field, named by the row's own bare path (`items.0`,
 * `items.*`), and its resolved default IS the row. The fallback is the same
 * per-type resolver rowFromNodes() takes — the ADR-0063 seam — so a blank
 * scalar row and a blank keyed row resolve their emptiness through one
 * machinery.
 */
export function simpleRowValue(
    nodes: readonly OrielNode[],
    field: string,
    fallback: (node: OrielNode) => unknown,
): unknown {
    for (const node of nodes) {
        const name = node.props?.name;

        if (typeof name === "string") {
            const parsed = parsePath(name, field);

            if (parsed !== undefined && parsed.suffix === "") {
                return deepCloneRow(node.props?.default ?? fallback(node));
            }
        }

        const fromChildren = simpleRowValue(node.children ?? [], field, fallback);

        if (fromChildren !== undefined) {
            return fromChildren;
        }
    }

    return undefined;
}

/** The item containers the server expanded, in order. */
export function expandedItems(node: OrielNode, itemType: string): OrielNode[] {
    return (node.children ?? []).filter((child) => child.type === itemType);
}

/**
 * Every blank template the add path can instantiate from.
 *
 * A repeater ships one and a builder ships one per block type, both in the same
 * single `template` slot: the protocol's slot names are strict kebab-case, so
 * `template:heading` is not a legal region and N nodes in one region is what a
 * typed field's templates had to be. That is also why the protocol schema did
 * not move for either field.
 */
export function templateItems(node: OrielNode): OrielNode[] {
    return node.slots?.template ?? [];
}

/** The single blank item a untyped field instantiates from. */
export function templateItem(node: OrielNode): OrielNode | undefined {
    return templateItems(node)[0];
}

/** The template for one block type, or undefined when the type is not declared. */
export function templateFor(node: OrielNode, blockType: string): OrielNode | undefined {
    return templateItems(node).find((template) => template.props?.blockType === blockType);
}

/**
 * Resolves an error key the SERVER produced to the position that error should be
 * drawn at now, given the order the form was submitted in.
 *
 * This is the whole of N2. `submitted` is the item ids in the order they went to
 * the server, captured at submit time; `current` is the ids in the order they sit
 * in now. An error keyed `items.2.email` belongs to whichever id was third when
 * the request left, wherever that item has since moved to.
 *
 * Returns undefined when the error cannot be placed on any item, which happens
 * for exactly one reason worth distinguishing: the item was DELETED after the
 * submit. The caller surfaces those at field level rather than dropping them, so
 * a reader is never told a form failed without being told what failed.
 */
export function routeErrorKey<TItem extends ItemIdentity>(
    key: string,
    field: string,
    submitted: readonly number[],
    current: readonly TItem[],
): { position: number; suffix: string } | undefined {
    const parsed = parsePath(key, field);

    if (parsed === undefined) {
        return undefined;
    }

    const submittedIndex = Number(parsed.index);

    if (!Number.isInteger(submittedIndex) || submittedIndex < 0) {
        return undefined;
    }

    const id = submitted[submittedIndex];

    if (id === undefined) {
        return undefined;
    }

    const position = current.findIndex((item) => item.id === id);

    return position === -1 ? undefined : { position, suffix: parsed.suffix };
}

/**
 * The keys in the bag that belong to no item the reader can still see, each with
 * the position its item occupied in the SUBMITTED order.
 *
 * This is the deleted-item fallback's actual question, and getting it wrong is
 * how the fallback first shipped (ADR-0043 amendment, D1). "Was any item
 * removed" is not the same question: removing a row that never failed orphans
 * nothing, and answering the first question makes the field claim a failure
 * disappeared when it did not. Nor is the answer a message, because a message
 * cannot say which index produced it, so the caller has to be handed keys and
 * look each one up itself.
 *
 * A key that does not parse as an item path is skipped rather than orphaned:
 * the field's own array-level key (`items`) folds into the same prefix scan and
 * belongs to the field, not to any row.
 */
export function orphanedErrorKeys<TItem extends ItemIdentity>(
    keys: readonly string[],
    field: string,
    submitted: readonly number[],
    current: readonly TItem[],
): Array<{ key: string; position: number }> {
    const orphans: Array<{ key: string; position: number }> = [];

    for (const key of keys) {
        const parsed = parsePath(key, field);

        if (parsed === undefined) {
            continue;
        }

        const submittedIndex = Number(parsed.index);

        // Never submitted at that index at all, so this is not a row the reader
        // deleted; it is a key from some other round trip. Saying nothing beats
        // inventing a row to blame.
        if (!Number.isInteger(submittedIndex) || submitted[submittedIndex] === undefined) {
            continue;
        }

        if (routeErrorKey(key, field, submitted, current) !== undefined) {
            continue;
        }

        orphans.push({ key, position: submittedIndex });
    }

    return orphans;
}

/**
 * The reverse direction: the key the server would have used for a field the
 * client is drawing at `position` now. A child field asks its own name; this is
 * what turns that into the key the error bag is keyed by.
 */
export function submittedKeyFor<TItem extends ItemIdentity>(
    name: string,
    field: string,
    submitted: readonly number[],
    current: readonly TItem[],
): string | undefined {
    const parsed = parsePath(name, field);

    if (parsed === undefined) {
        return undefined;
    }

    const item = current[Number(parsed.index)];

    if (item === undefined) {
        return undefined;
    }

    const submittedIndex = submitted.indexOf(item.id);

    // An item added after the submit was never sent, so nothing in the error bag
    // can belong to it. Reporting no error is correct rather than lenient.
    return submittedIndex === -1 ? undefined : joinPath(field, submittedIndex, parsed.suffix);
}

/**
 * The Precognition patterns a container has to send to reach a repeater's rules
 * (ADR-0043 I1), derived from the template's own field names.
 *
 * The names already ARE the patterns: Laravel compares a pattern to each rule
 * KEY after turning `*` into `[^.]+`, so `items.*.title` matches the rule key
 * `items.*.title` exactly. The parent name is included for the array-level rules
 * and is NOT sufficient on its own, which is the trap: `items.*` is a
 * two-segment pattern and every item rule key has three.
 */
export function precognitionPatterns(node: OrielNode, field: string): string[] {
    const patterns = new Set<string>([field]);

    // EVERY template, not the first. A builder's rules live under one pattern per
    // field per block type, so sending only one type's patterns would leave every
    // other type's rules unrun and report success.
    for (const template of templateItems(node)) {
        collectNames(template.children ?? [], field, patterns);
    }

    return [...patterns];
}

function collectNames(nodes: readonly OrielNode[], field: string, into: Set<string>): void {
    for (const node of nodes) {
        const name = node.props?.name;

        if (typeof name === "string" && parsePath(name, field) !== undefined) {
            into.add(name);
        }

        collectNames(node.children ?? [], field, into);

        for (const children of Object.values(node.slots ?? {})) {
            collectNames(children, field, into);
        }
    }
}

/** Writes a value at a dotted path, creating the objects along the way. */
function writeInto(into: Record<string, unknown>, path: readonly string[], value: unknown): void {
    let current: Record<string, unknown> = into;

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
