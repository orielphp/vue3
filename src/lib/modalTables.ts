import type { OrielNode } from "@/protocol";

/** The tables of the given trees by id, a later one replacing an earlier. */
function tablesById(roots: Array<OrielNode | OrielNode[] | undefined>, found: Map<string, OrielNode> = new Map()): Map<string, OrielNode> {
    for (const root of roots) {
        for (const node of root === undefined ? [] : Array.isArray(root) ? root : [root]) {
            if (node.type === "table" && typeof node.props?.id === "string") {
                found.set(node.props.id, node);
            }

            tablesById([node.children, ...Object.values(node.slots ?? {})], found);
        }
    }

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

    const graft = (current: OrielNode): OrielNode => {
        const replacement = current.type === "table" && typeof current.props?.id === "string" ? tables.get(current.props.id) : undefined;

        if (replacement !== undefined) {
            return replacement;
        }

        const children = current.children?.map(graft);
        const slots = current.slots === undefined ? undefined : Object.fromEntries(Object.entries(current.slots).map(([name, nodes]) => [name, nodes.map(graft)]));
        const changed = (children !== undefined && children.some((child, index) => child !== current.children?.[index]))
            || (slots !== undefined && Object.entries(slots).some(([name, nodes]) => nodes.some((child, index) => child !== current.slots?.[name]?.[index])));

        return changed ? { ...current, ...(children === undefined ? {} : { children }), ...(slots === undefined ? {} : { slots }) } : current;
    };

    return graft(node);
}
