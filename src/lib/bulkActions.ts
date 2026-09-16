import type { OrielNode } from "@/protocol";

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

/**
 * A bulk endpoint with the table's own query state on it, MERGED rather than
 * concatenated.
 *
 * Table state travels on the URL and only on the URL: the server reads it
 * through `rawTableState()`, which consults `$request->query()` and never
 * `input()` (`oriel/src/Schema/Components/Table/Concerns/HasQueryStringIdentifier.php:130,133`),
 * so a bulk POST's body cannot carry it. That is why this is a url concern at
 * all rather than a payload one.
 *
 * It replaces `action + window.location.search`, which was a string splice and
 * wrote a SECOND "?" into the middle of a value whenever the endpoint already
 * carried a parameter. ADR-0080 shipped exactly that shape as a workaround
 * (a server-side append on the endpoint), so the two appends stacked and
 * `filter[trashed][value]=only` reached the server as the string
 * "only?filter[trashed][value]=only". The filter dialect whitelists its values
 * and falls back to the default reading on one it cannot place (ADR-0051 D1),
 * so the reader's selection resolved against the WRONG set and the action
 * reported success on nought of nought. With two or more state parameters the
 * damage was repaired by accident, because PHP's last-wins parse overwrote the
 * corrupted pair with a clean one later in the string; with one it was not.
 *
 * THE OWNED KEYS ARE SNAPSHOTTED BEFORE THE LOOP, not asked for inside it. A
 * `multiple()` filter writes repeated bracketed parameters
 * (`composables/orielTableState.ts:527`), and a `has()` consulted inside the
 * loop turns true after the first append, so every value after the first would
 * be dropped and a narrower set would be acted on under the reader's name.
 *
 * An endpoint's own parameter WINS over an inherited one of the same name: the
 * author named it deliberately, the page did not name it for them.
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
