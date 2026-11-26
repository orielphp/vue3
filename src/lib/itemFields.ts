import type { OrielNode } from "@/protocol";

/**
 * The pure half of every field that expands one declared subtree once per item (repeater,
 * builder), kept out of the components so it can be tested without mounting. Every function is
 * parameterised by the field's own name, and the path parser splits the index from a remainder of
 * any length, so a builder's deeper `content.0.data.text` routes through it too.
 *
 * The server sends expanded item subtrees plus one blank template whose field names carry
 * Laravel's wildcard in place of an index; instantiating an item substitutes that wildcard. A
 * validation error comes back keyed by the index the item had when submitted, so routing it
 * resolves that index to the item's stable id, then the id to where the item sits now.
 */

/** The wildcard the core writes into a template field's name. */
export const INDEX_WILDCARD = "*";

/**
 * A row copied deeply enough that nothing inside it is shared with its source. A shallow
 * `{...row}` would leave a Builder clone and its source sharing one `data` object, and the nested
 * write path walks into it, so editing a duplicate would rewrite the original.
 *
 * Plain objects and arrays are rebuilt; everything else (a File, a Date, a Blob) is carried by
 * reference, since a structural copy would corrupt or refuse it and the write path never descends
 * into it.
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
 * All these functions need of an item: its stable client id. The helpers take it as a type
 * parameter bounded by this, so a richer item (a repeater row, a typed block) is inferred rather
 * than flagged for its extra properties.
 */
export interface ItemIdentity {
    readonly id: number;
}

/**
 * The template name for a live item field: every numeric segment replaced by the wildcard. A row
 * the reader added has a name the server never emitted (`lines.2.kind`), so wire-keyed lookups
 * cannot find it; its template sibling (`lines.*.kind`) describes it.
 */
export function templateNameFor(name: string): string {
    return name.replace(/\.\d+(?=\.)/g, `.${INDEX_WILDCARD}`);
}

/**
 * The bare-path variant: also wildcards a trailing numeric segment, which templateNameFor refuses
 * because `tags.1` is a compound field's child key, not an item path. Use it only as a last
 * fallback: only a simple() repeater's template carries a bare-wildcard name (`items.*`), so a
 * value key wildcarded here matches nothing rather than the wrong thing.
 */
export function bareTemplateNameFor(name: string): string {
    return templateNameFor(name).replace(/\.\d+$/, `.${INDEX_WILDCARD}`);
}

/**
 * Splits `items.0.title` (or `items.*.title`) into its index and the rest. A bare path (`items.0`)
 * parses with an empty suffix: a simple() repeater's one field is named by the row's own path,
 * because the row is the value. Joining back goes through joinPath(), so a bare name never grows a
 * trailing dot.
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
 * The row of values a server-expanded item arrived with, read from its field nodes' defaults. The
 * server resolved those (a FileUpload's default is a retained token, not the stored path), so the
 * client never reimplements fill().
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
                // Written along the suffix path rather than at a flat key: a repeater's suffix is
                // one segment, and a builder's `data.text` becomes the nested `{data: {text}}` it
                // is stored as. A bare name (empty suffix) is a simple() row, not an object, and
                // simpleRowValue() reads it.
                //
                // Cloned because a wire default is an object the node owns and this runs once per
                // row built from it; by reference, every row added from one template would share
                // one map, with each other and with the wire.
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
 * The one bare value a simple() repeater's item arrived holding: the counterpart of rowFromNodes()
 * for a row that is not an object. The item holds one field, named by the row's bare path
 * (`items.0`, `items.*`), and its resolved default is the row. The fallback is the same per-type
 * resolver rowFromNodes() takes.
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

export function expandedItems(node: OrielNode, itemType: string): OrielNode[] {
    return (node.children ?? []).filter((child) => child.type === itemType);
}

/**
 * Every blank template the add path can instantiate from. A repeater ships one and a builder one
 * per block type, all in the single `template` slot: slot names are strict kebab-case, so
 * `template:heading` is not a legal region.
 */
export function templateItems(node: OrielNode): OrielNode[] {
    return node.slots?.template ?? [];
}

export function templateItem(node: OrielNode): OrielNode | undefined {
    return templateItems(node)[0];
}

export function templateFor(node: OrielNode, blockType: string): OrielNode | undefined {
    return templateItems(node).find((template) => template.props?.blockType === blockType);
}

/**
 * Resolves a server error key to the position the error should be drawn at now. `submitted` is the
 * item ids in submit order, captured at submit time; `current` is the ids in their order now. An
 * error keyed `items.2.email` belongs to whichever id was third when the request left.
 *
 * Returns undefined when the item was deleted after the submit; the caller surfaces those at field
 * level, so a reader is never told a form failed without being told what failed.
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
 * The bag keys that belong to no item the reader can still see, each with its item's position in
 * the submitted order. "Was any item removed" is the wrong question: removing a row that never
 * failed orphans nothing. A message cannot say which index produced it, so the caller gets keys.
 *
 * A key that does not parse as an item path is skipped: the field's own array-level key (`items`)
 * belongs to the field, not to a row.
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

        // Never submitted at that index, so not a row the reader deleted but a key from another
        // round trip. Saying nothing beats inventing a row to blame.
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
 * The Precognition patterns a container sends to reach a repeater's rules, derived from the
 * template's field names. The names already are the patterns: Laravel turns `*` into `[^.]+`, so
 * `items.*.title` matches the rule key exactly. The parent name is included for the array-level
 * rules and is not enough alone: `items.*` has two segments and every item rule key three.
 */
export function precognitionPatterns(node: OrielNode, field: string): string[] {
    const patterns = new Set<string>([field]);

    // Every template, not the first: a builder's rules live under one pattern per field per block
    // type, so one type's patterns would leave the others' rules unrun and report success.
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

/**
 * A `$set` on one field inside an item (`items.1.unit_price`, `content.0.data.text`, `tags.0`) as
 * the collection's next rows. The collection is one key of the form's state, so the written path is
 * never a key of its own: the value is read off the rows the answer arrived with and written into
 * the rows the form holds at the same place, leaving every other cell as the reader has it. Answers
 * undefined when no collection in the answer owns the path.
 */
export function rowsWithItemWrite(
    path: string,
    answered: Record<string, unknown>,
    held: (name: string) => unknown,
): { owner: string; rows: unknown[] } | undefined {
    const segments = path.split(".");

    for (let length = segments.length - 1; length > 0; length--) {
        const owner = segments.slice(0, length).join(".");
        const source = answered[owner];

        if (!Array.isArray(source)) {
            continue;
        }

        const rest = segments.slice(length);
        let value: unknown = source;

        for (const segment of rest) {
            value = typeof value === "object" && value !== null ? (value as Record<string, unknown>)[segment] : undefined;
        }

        const current = held(owner);
        const rows = deepCloneRow(Array.isArray(current) ? current : source);

        writeInto(rows as unknown as Record<string, unknown>, rest, deepCloneRow(value));

        return { owner, rows };
    }

    return undefined;
}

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
