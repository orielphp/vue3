import type { OrielNode } from "@/protocol";

/**
 * The pure half of the repeater (ADR-0043), kept out of the component so the
 * two things the ADR actually decided can be pinned without mounting anything.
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

export interface RepeaterItem {
    /** Client-minted and stable for the item's whole life. Never on the wire. */
    readonly id: number;
    /** The item's field subtrees, names still in template form. */
    readonly nodes: readonly OrielNode[];
    /** The server-resolved heading, when itemLabel() supplied one. */
    readonly label?: string;
    collapsed: boolean;
}

/** Splits `items.0.title` (or `items.*.title`) into its index and the rest. */
function parsePath(name: string, field: string): { index: string; suffix: string } | undefined {
    if (!name.startsWith(`${field}.`)) {
        return undefined;
    }

    const rest = name.slice(field.length + 1);
    const separator = rest.indexOf(".");

    if (separator < 1) {
        return undefined;
    }

    return { index: rest.slice(0, separator), suffix: rest.slice(separator + 1) };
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
                next.props = { ...node.props, name: `${field}.${index}.${parsed.suffix}` };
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

            if (parsed !== undefined) {
                into[parsed.suffix] = node.props?.default ?? fallback(node);
            }
        }

        rowFromNodes(node.children ?? [], field, fallback, into);

        for (const children of Object.values(node.slots ?? {})) {
            rowFromNodes(children, field, fallback, into);
        }
    }

    return into;
}

/** The `repeater-item` containers the server expanded, in order. */
export function expandedItems(node: OrielNode): OrielNode[] {
    return (node.children ?? []).filter((child) => child.type === "repeater-item");
}

/** The single blank item the add path instantiates from. */
export function templateItem(node: OrielNode): OrielNode | undefined {
    return node.slots?.template?.[0];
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
export function routeErrorKey(
    key: string,
    field: string,
    submitted: readonly number[],
    current: readonly RepeaterItem[],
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
export function orphanedErrorKeys(
    keys: readonly string[],
    field: string,
    submitted: readonly number[],
    current: readonly RepeaterItem[],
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
export function submittedKeyFor(
    name: string,
    field: string,
    submitted: readonly number[],
    current: readonly RepeaterItem[],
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
    return submittedIndex === -1 ? undefined : `${field}.${submittedIndex}.${parsed.suffix}`;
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
    const template = templateItem(node);
    const patterns = new Set<string>([field]);

    if (template !== undefined) {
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
