import type { OrielNode } from "../protocol";

// True when the node is a bulk action, or an action group that holds one at any
// depth. Mirrors the server's HasToolbarActions::hasBulkAction() recursion
// (ADR-0019), so the selection chrome (the checkbox column and the count banner)
// and the "Bulk actions" menu appear whether a bulk action sits flat in the
// toolbar or nested inside a group rendered as a labelled section (ADR-0015).
export function nodeHasBulkAction(node: OrielNode): boolean {
    if (node.type === "bulk-action") {
        return true;
    }

    if (node.type === "action-group") {
        return (node.children ?? []).some(nodeHasBulkAction);
    }

    return false;
}
