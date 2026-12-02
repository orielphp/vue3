import type { OrielNode } from "@/protocol";

// True when the node is a bulk action, or an action group holding one at any depth. Mirrors the
// server's HasToolbarActions::hasBulkAction(), so the selection chrome appears whether a bulk
// action sits flat in the toolbar or nested in a group.
export function nodeHasBulkAction(node: OrielNode): boolean {
    if (node.type === "bulk-action") {
        return true;
    }

    if (node.type === "action-group") {
        return (node.children ?? []).some(nodeHasBulkAction);
    }

    return false;
}

// A plain action carrying the selection envelope: always drawn, disabled while nothing is selected.
export const carriesSelection = (node: OrielNode): boolean => node.type === "action" && node.props?.accessesSelectedRecords === true;

/**
 * A toolbar group cut to its bulk members or to its others, nested groups alike, or undefined when
 * none is left: Oriel draws bulk actions behind the selection's menu and the rest in place, so a
 * mixed group is drawn in both, each with the members that belong there.
 */
export function groupMembers(node: OrielNode, bulk: boolean): OrielNode | undefined {
    if (node.type !== "action-group") {
        return (node.type === "bulk-action") === bulk ? node : undefined;
    }

    const children = (node.children ?? []).map((child) => groupMembers(child, bulk)).filter((child) => child !== undefined);

    return children.length === 0 ? undefined : { ...node, children };
}

/**
 * A bulk endpoint with the table's query state merged on. Table state travels only on the URL: the
 * server reads it through `rawTableState()`, which consults `$request->query()` and never
 * `input()`, so a POST body cannot carry it.
 *
 * A merge rather than a string splice, because an endpoint that already carries a parameter would
 * get a second "?" mid-value and the selection would resolve against the wrong set.
 *
 * The owned keys are snapshotted before the loop: a `multiple()` filter writes repeated bracketed
 * parameters, and a `has()` inside the loop would turn true after the first append and drop the
 * rest.
 *
 * An endpoint's own parameter wins over an inherited one of the same name.
 */
export function withPageQuery(url: string): string {
    if (typeof window === "undefined") {
        return url;
    }

    const merged = new URL(url, window.location.origin);
    const owned = new Set(merged.searchParams.keys());

    for (const [key, value] of new URLSearchParams(window.location.search)) {
        if (!owned.has(key)) {
            merged.searchParams.append(key, value);
        }
    }

    // Relative when the url was relative, which every Oriel action url is. An
    // absolute url to another origin is returned whole rather than rewritten.
    return merged.origin === window.location.origin ? merged.pathname + merged.search : merged.toString();
}
