import { navigableUrl } from "@/lib/navigableUrl";
import type { RecordLinkColumn } from "@/lib/recordLink";
import type { RowActionNode } from "@/lib/rowActions";

/**
 * The one decision about what wraps a cell's content, shared by the headed table and
 * columns-layout mode. A single wrapper site is what makes nested anchors unrepresentable; a
 * second copy would turn that guarantee into a convention.
 *
 *   "cell-link"   the column's own url()      -> <a>
 *   "cell-action" the column's own action()   -> <button>
 *   "row-link"    the table's recordUrl()     -> <a>, on the eligible column
 *   "row-action"  the table's recordAction()  -> <button>, on the same column (ADR-0160)
 *   "none"        plain content, and also what disabledClick() forces
 *
 * A column carrying a url or an action never reaches row-link, because isRecordLinkEligible
 * already excluded it from being the recordLinkKey.
 */
export type CellWrapper = "cell-link" | "cell-action" | "row-link" | "row-action" | "none";

export interface WrappableColumn extends RecordLinkColumn {
    key: string;
    /** Column-wide: whether this column's own url() opens in a new tab. */
    urlInNewTab?: boolean;
    /**
     * Narrowed from RecordLinkColumn's `unknown`. Eligibility only needs to
     * know an action is PRESENT; rendering one needs its node, so the wrapper
     * layer is where the real type belongs.
     */
    action?: RowActionNode;
    /** The base `extraAttributes()`, for the element that holds the column's content. */
    extraAttributes?: Record<string, unknown>;
}

export interface WrappableRow {
    _key: string;
    _url?: string;
    /** The row's name, a resource list's record title, for a row link drawn over a blank cell. */
    _label?: string;
    /** The row's own record link bag, from an `extraRecordLinkAttributes()` closure that reads the record. */
    _linkAttributes?: Record<string, unknown>;
    /**
     * The keys of the row actions this row hides. Declared explicitly because the columns-layout
     * row reads it, and the index signature's `unknown` would force a cast.
     */
    _hiddenActions?: string[];
    _actionUrls?: Record<string, string>;
    _actionProps?: Record<string, Record<string, unknown>>;
    /** The key of the row action a click on the row fires; never beside `_url`. */
    _recordAction?: string;
    [key: string]: unknown;
}

/**
 * A cell's own link: the column's static url with {key} substituted, or the
 * per-record url the cell carries when the column declared a Closure. A
 * urlPerRecord column whose closure resolved null for this row has no url and
 * simply renders unlinked.
 */
export function cellUrl(column: WrappableColumn, row: WrappableRow): string | undefined {
    if (column.url !== undefined) {
        return navigableUrl(column.url.replaceAll("{key}", encodeURIComponent(row._key)), `column "${column.key}"`);
    }

    if (column.urlPerRecord !== true) {
        return undefined;
    }

    const cell = row[column.key];

    return typeof cell === "object" && cell !== null && typeof (cell as { url?: unknown }).url === "string"
        ? navigableUrl((cell as { url: string }).url, `column "${column.key}"`)
        : undefined;
}

/** The row's recordUrl, unless it is a script url. */
export function recordUrl(row: WrappableRow): string | undefined {
    return navigableUrl(row._url, "recordUrl");
}

export function wrapperFor(
    column: WrappableColumn,
    row: WrappableRow,
    recordLinkKey: string | undefined,
): CellWrapper {
    // disabledClick() takes the cell's click away whatever earned it. Checked first rather than
    // folded into eligibility: a column may carry its own url() and still refuse clicks, and
    // eligibility only decides who may hold the row anchor. v5 reads it in the same position.
    if (column.disabledClick === true) {
        return "none";
    }

    if (column.action !== undefined) {
        return "cell-action";
    }

    if (cellUrl(column, row) !== undefined) {
        return "cell-link";
    }

    if (column.key === recordLinkKey && recordUrl(row) !== undefined) {
        return "row-link";
    }

    if (column.key === recordLinkKey && row._recordAction !== undefined) {
        return "row-action";
    }

    return "none";
}

const EDITABLE_CELL_TYPES = new Set(["toggle", "checkbox", "select", "text-input"]);

/**
 * Whether this column renders through the editable cell. Keyed on the type, not on an endpoint: an
 * editable column with no endpoint renders disabled, which shows a boolean better than the text
 * "false" and keeps these types out of the display cell.
 */
export function isEditableCell(column: { type?: string }): boolean {
    return EDITABLE_CELL_TYPES.has(column.type ?? "text");
}
