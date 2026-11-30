import type { ComputedRef, InjectionKey } from "vue";

// A record action travels as an ordinary action node whose url or action may carry the reserved
// {key} placeholder, or as an action-group node whose children carry theirs. The table substitutes
// the key per row, recursing through a group so a grouped action is substituted like a flat one.
export interface RowActionNode {
    type: string;
    key?: string;
    props: Record<string, unknown> & { url?: string; action?: string };
    children?: RowActionNode[];
    slots?: Record<string, RowActionNode[]>;
}

const KEY_PLACEHOLDER = "{key}";

// Filled in a call url with the key of every row on the path, outermost first (core ADR-0170).
const OUTER_PLACEHOLDER = "{outer}";

/**
 * The outer row a table inside another table's row modal is drawn for, its node's own `record`,
 * handed to its rows' actions. Every table provides one, undefined when it names none, so a table
 * inside another's subtree never reads the outer one's.
 */
export const orielOuterRowKey: InjectionKey<ComputedRef<string | undefined>> = Symbol("oriel-outer-row");

/**
 * Every row on the path to a table drawn inside row modals, outermost first, its node's own
 * `outerRecords`: what fills `{outer}` in the calls of every action the table holds.
 */
export const orielOuterRowsKey: InjectionKey<ComputedRef<readonly string[]>> = Symbol("oriel-outer-rows");

function outerRowsOf(props: Record<string, unknown>): readonly string[] {
    return Array.isArray(props.outerRecords) ? (props.outerRecords as string[]) : [];
}

/** Fills `{outer}` in an action's call url and hands the action its path, for its modal's answers. */
function fillOuterRows(props: Record<string, unknown>, type: string, outerRows: readonly string[]): void {
    if (outerRows.length === 0 || type === "table") {
        return;
    }

    if (typeof props.action === "string") {
        props.action = props.action.replaceAll(OUTER_PLACEHOLDER, encodeURIComponent(JSON.stringify(outerRows)));
    }

    props.outerRecords = outerRows;
}

/**
 * A copy of an action the table holds outside its rows (a header, toolbar or empty state action),
 * or of a modal's answer, with `{outer}` filled through its groups and slots. A table it draws
 * passes through no row, so it is handed the same path.
 */
export function substituteOuterRows<T extends { type: string; props?: Record<string, unknown>; children?: T[]; slots?: Record<string, T[]> }>(node: T, outerRows: readonly string[]): T {
    if (outerRows.length === 0) {
        return node;
    }

    if (node.type === "table") {
        return { ...node, props: { ...node.props, outerRecords: outerRows } };
    }

    const props = { ...node.props };

    fillOuterRows(props, node.type, outerRows);

    return {
        ...node,
        props,
        ...(node.children === undefined ? {} : { children: node.children.map((child) => substituteOuterRows(child, outerRows)) }),
        ...(node.slots === undefined ? {} : { slots: Object.fromEntries(Object.entries(node.slots).map(([name, nodes]) => [name, nodes.map((child) => substituteOuterRows(child, outerRows))])) }),
    };
}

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
 * Returns a copy of the record action with the {key} placeholder in its url, action, modal
 * prefill and record replaced by the row's key, URL-encoded so a key with reserved
 * characters stays one path segment ("a/b" becomes "a%2Fb"). A group has no url, action or
 * modal of its own, so the substitution recurses into its children. The original node is
 * never mutated.
 *
 * `outerKey` is the outer row of a table inside another table's row modal: every action
 * naming its row names that one too. `actionUrls` is the row's reserved `_actionUrls`, and
 * `actionProps` its `_actionProps`, merged over an action's props by its key. `outerRows` is every
 * row on the path to the action's table, outermost first: it fills `{outer}`, and a table the
 * modal draws is handed it with this row appended.
 */
export function substituteRowActionKey(
    action: RowActionNode,
    key: string,
    outerKey?: string,
    actionUrls?: Record<string, string>,
    actionProps?: Record<string, Record<string, unknown>>,
    outerRows: readonly string[] = outerRowsOf(action.props),
): RowActionNode {
    const encoded = encodeURIComponent(key);
    const own = action.key === undefined ? undefined : actionProps?.[action.key];
    const props = { ...action.props, ...own };

    // The modal's text a row resolves (its heading naming the record) merges over the node's.
    if (own?.modal !== undefined) {
        props.modal = { ...(action.props?.modal as Record<string, unknown> | undefined), ...(own.modal as Record<string, unknown>) };
    }

    // A url the server resolved for this row from its record, by the action's key, already filled.
    const resolved = action.key === undefined ? undefined : actionUrls?.[action.key];

    if (resolved !== undefined) {
        props.url = resolved;
    } else if (typeof props.url === "string") {
        props.url = props.url.replaceAll(KEY_PLACEHOLDER, encoded);
    }

    if (typeof props.action === "string") {
        props.action = props.action.replaceAll(KEY_PLACEHOLDER, encoded);
    }

    fillOuterRows(props, action.type, outerRows);

    // A table the modal draws is called with this row too.
    if (action.type === "table") {
        props.outerRecords = [...outerRows, key];
    }

    if (hasStringPrefill(props.modal)) {
        props.modal = { ...props.modal, prefill: props.modal.prefill.replaceAll(KEY_PLACEHOLDER, encoded) };
    }

    // Not a url: the raw key, which the modal names its row by.
    if (props.record === KEY_PLACEHOLDER) {
        props.record = key;

        // A table's own `record` is the outer row it is drawn for, never a row it names itself.
        if (outerKey !== undefined && action.type !== "table") {
            props.outerRecord = outerKey;
        }
    }

    const result: RowActionNode = { ...action, props };

    if (action.children !== undefined) {
        result.children = action.children.map((child) => substituteRowActionKey(child, key, outerKey, actionUrls, actionProps, outerRows));
    }

    // The modal's footer and content actions belong to the same row.
    if (action.slots !== undefined) {
        result.slots = Object.fromEntries(Object.entries(action.slots).map(([name, nodes]) => [name, nodes.map((node) => substituteRowActionKey(node, key, outerKey, undefined, undefined, outerRows))]));
    }

    return result;
}

/** The action carrying `key` among a table's row actions, through groups. */
export function findRowAction(actions: readonly RowActionNode[], key: string): RowActionNode | undefined {
    for (const action of actions) {
        const found = action.key === key && action.type !== "action-group" ? action : action.children === undefined ? undefined : findRowAction(action.children, key);

        if (found !== undefined) {
            return found;
        }
    }

    return undefined;
}

/**
 * What a confirmation draws besides its question: its content, content footer and footer
 * actions, off its node, or off its mount pass's answer for one withheld until it names its
 * row, whose answer is the table's template and so is filled with the row's key here.
 */
export function confirmationSlots(node: RowActionNode, answer?: RowActionNode): RowActionNode["slots"] {
    const record = node.props.record;

    if (answer === undefined || typeof record !== "string") {
        return node.slots;
    }

    const outer = node.props.outerRecord;

    return substituteRowActionKey({ ...answer, props: {} }, record, typeof outer === "string" ? outer : undefined, undefined, undefined, outerRowsOf(node.props)).slots;
}
