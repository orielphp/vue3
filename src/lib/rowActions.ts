// A record action travels as an ordinary action node whose url or action may
// carry the reserved {key} placeholder (ADR-0012 D4). The table substitutes it
// per row before rendering.
export interface RowActionNode {
    type: "action";
    props: Record<string, unknown> & { url?: string; action?: string };
}

const KEY_PLACEHOLDER = "{key}";

/**
 * Returns a copy of the record action with the {key} placeholder in its url and
 * action replaced by the row's key, URL-encoded so a key that carries reserved
 * characters stays a single path segment (for example "a/b" becomes "a%2Fb").
 */
export function substituteRowActionKey(action: RowActionNode, key: string): RowActionNode {
    const encoded = encodeURIComponent(key);
    const props = { ...action.props };

    if (typeof props.url === "string") {
        props.url = props.url.replaceAll(KEY_PLACEHOLDER, encoded);
    }

    if (typeof props.action === "string") {
        props.action = props.action.replaceAll(KEY_PLACEHOLDER, encoded);
    }

    return { ...action, props };
}
