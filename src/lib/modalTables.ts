import type { OrielNode } from "@/protocol";

const isTable = (value: Record<string, unknown>): boolean => value.type === "table" && typeof (value.props as { id?: unknown } | undefined)?.id === "string";
const tableId = (value: Record<string, unknown>): string => (value.props as { id: string }).id;

/**
 * The tables of the given trees by id, a later one replacing an earlier. Every object is walked, not
 * only children and slots: a table's header actions carry their modals in its props.
 */
function tablesById(value: unknown, found: Map<string, unknown> = new Map()): Map<string, unknown> {
    if (typeof value !== "object" || value === null) {
        return found;
    }

    const record = value as Record<string, unknown>;

    if (isTable(record)) {
        found.set(tableId(record), record);
    }

    Object.values(record).forEach((child) => tablesById(child, found));

    return found;
}

/**
 * An open modal's node with each table in it swapped for the page's current table of the same id.
 * The modal holds the node it opened from, so a picker's table, withheld when it opened and
 * answered by a follow-up on the page, would otherwise never fill. The node comes back as it was
 * when no table of it changed, so what watches it is not woken.
 */
export function graftLiveTables(node: OrielNode, live: Array<OrielNode | OrielNode[] | undefined>): OrielNode {
    const tables = tablesById(live);

    if (tables.size === 0) {
        return node;
    }

    const graft = (value: unknown): unknown => {
        if (typeof value !== "object" || value === null) {
            return value;
        }

        const record = value as Record<string, unknown>;

        if (isTable(record) && tables.has(tableId(record))) {
            return tables.get(tableId(record));
        }

        const entries = Object.entries(record).map(([key, child]) => [key, graft(child)] as const);

        if (entries.every(([key, child]) => child === record[key])) {
            return record;
        }

        return Array.isArray(record) ? entries.map(([, child]) => child) : Object.fromEntries(entries);
    };

    return graft(node) as OrielNode;
}
