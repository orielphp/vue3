// A record action travels as an ordinary action node whose url or action may
// carry the reserved {key} placeholder (ADR-0012 D4), or as an action-group node
// whose children carry theirs (ADR-0015 D5). The table substitutes the key per
// row before rendering, recursing through a group so a grouped action is
// substituted identically to a flat one.
export interface RowActionNode {
    type: string;
    key?: string;
    props: Record<string, unknown> & { url?: string; action?: string };
    children?: RowActionNode[];
    slots?: Record<string, RowActionNode[]>;
}

const KEY_PLACEHOLDER = "{key}";

/**
 * Narrows an action's props.modal (unknown under the index signature) to an
 * object carrying a string prefill, the shape a custom prefill url takes on
 * the wire (a modal's prefill is otherwise absent or the bare `true` marker).
 */
function hasStringPrefill(modal: unknown): modal is { prefill: string } {
    return (
        typeof modal === "object" &&
        modal !== null &&
        typeof (modal as { prefill?: unknown }).prefill === "string"
    );
}

/**
 * Returns a copy of the record action with the {key} placeholder in its url,
 * action, and modal prefill replaced by the row's key, URL-encoded so a key
 * that carries reserved characters stays a single path segment (for example
 * "a/b" becomes "a%2Fb"). A group carries no url, action, or modal of its own,
 * so the substitution recurses into its children to reach the grouped and
 * sectioned actions (ADR-0015 D5). The original node is never mutated.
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

    if (hasStringPrefill(props.modal)) {
        props.modal = { ...props.modal, prefill: props.modal.prefill.replaceAll(KEY_PLACEHOLDER, encoded) };
    }

    const result: RowActionNode = { ...action, props };

    if (action.children !== undefined) {
        result.children = action.children.map((child) => substituteRowActionKey(child, key));
    }

    return result;
}
