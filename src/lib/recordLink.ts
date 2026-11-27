import type { ComputedRef, InjectionKey } from "vue";
import { isEditableCell, type WrappableRow } from "@/lib/cellWrapper";
import { isBlank } from "@/lib/entryDisplay";
import type { RowActionNode } from "@/lib/rowActions";

/**
 * The table's raw bag for its row anchors. Provided by the table and read by the cell content that
 * draws the anchor, so the three places a table draws a cell (the headed body and the two layout
 * walkers) share one channel instead of each passing the same prop down.
 */
export const recordLinkAttributesKey: InjectionKey<ComputedRef<Record<string, unknown> | undefined>> = Symbol("oriel-record-link-attributes");

/** The row action a row's `_recordAction` names, filled for that row, provided by the table. */
export const recordActionNodeKey: InjectionKey<(row: WrappableRow) => RowActionNode | undefined> = Symbol("oriel-record-action-node");

export interface RecordLinkColumn {
    key: string;
    type?: string;
    url?: string;
    /** Marks a column whose cells carry their own resolved url. */
    urlPerRecord?: boolean;
    /** A per-cell action node; the cell becomes a button. */
    action?: unknown;
    /** A copyable cell; its content becomes a button, whatever it renders. */
    copyable?: boolean;
    /**
     * The author took the cell's click away, which disqualifies the column from the row anchor
     * too, as v5 folds the record url into the same guard.
     */
    disabledClick?: boolean;
    /** Drawn in a blank cell, which then is not empty. */
    placeholder?: string;
}


/**
 * Whether a column may carry the row's recordUrl anchor. Nothing interactive may sit inside the
 * row's <a>:
 *  - its own url() would put an <a> inside an <a>
 *  - its own action() would put a <button> inside an <a>
 *  - an editable type renders a switch, a select, or an input
 *  - a copyable() cell renders a copy button
 * disabledClick() also excludes a column: its author said the cell is not to be clicked, and v5
 * applies the flag to the record url too. The server refuses a column that is copyable and also
 * sets url() or action().
 *
 * A non-text display column stays eligible, since an image or icon inside an anchor is valid HTML.
 * This mirrors the server's Column::isRecordLinkEligible(); the anchor is placed here because the
 * visible order is client state.
 *
 * v5 nests a url() column's anchor inside the row's and patches the click handling. Oriel makes
 * the nesting unrepresentable: this predicate plus the single wrapper site are the whole
 * mechanism.
 */
export function isRecordLinkEligible(column: RecordLinkColumn): boolean {
    return (
        column.disabledClick !== true &&
        column.url === undefined &&
        column.urlPerRecord !== true &&
        column.action === undefined &&
        column.copyable !== true &&
        !isEditableCell(column)
    );
}

/**
 * The column whose cell carries a navigable row's real <a>: the first eligible text column, else
 * the first eligible column of any display type, else undefined, where the row renders no anchor
 * and only the guarded row click navigates. Text first, because a fixed() avatar column at index 0
 * would otherwise make the link an image, and a text link is announced far better by assistive
 * technology.
 *
 * The caller passes visible columns, so hiding or reordering through the column manager moves the
 * anchor for free.
 */
export function recordLinkColumnKey(columns: readonly RecordLinkColumn[], row?: WrappableRow): string | undefined {
    const eligible = columns.filter(isRecordLinkEligible);

    if (eligible.length === 0) {
        return undefined;
    }

    const isText = (column: RecordLinkColumn) => (column.type ?? "text") === "text";
    const ordered = [...eligible.filter(isText), ...eligible.filter((column) => !isText(column))];
    // Given a row, a blank cell would draw an empty, nameless <a>, so that row's anchor moves on.
    const drawn = row === undefined ? undefined : ordered.find((column) => column.placeholder !== undefined || !isBlank(row[column.key]));

    return (drawn ?? ordered[0]!).key;
}
