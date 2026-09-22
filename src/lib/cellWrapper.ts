import type { RecordLinkColumn } from "@/lib/recordLink";
import type { RowActionNode } from "@/lib/rowActions";

/**
 * THE ONE decision about what wraps a cell's content (ADR-0033 L1/L2), lifted
 * out of OrielTable so the headed mode and the ADR-0034 columns-layout mode
 * share it rather than each remembering the rule.
 *
 * That sharing is the point. ADR-0033's whole mechanism is "eligibility, plus a
 * single wrapper site, makes nested anchors unrepresentable". A second copy of
 * this function for layout mode would be a second site, and the guarantee would
 * quietly become a convention.
 *
 *   "cell-link"   the column's own url()      -> <a>
 *   "cell-action" the column's own action()   -> <button>
 *   "row-link"    the table's recordUrl()     -> <a>, on the eligible column
 *   "none"        plain content, and also what disabledClick() forces
 *
 * A column can never reach row-link while carrying a url or an action, because
 * isRecordLinkEligible already excluded it from being the recordLinkKey. There
 * is no combination of wire props that produces two wrappers, at any nesting
 * depth, because depth is flattened away before the key is chosen.
 */
export type CellWrapper = "cell-link" | "cell-action" | "row-link" | "none";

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
}

export interface WrappableRow {
    _key: string;
    _url?: string;
    /**
     * The keys of the row actions this row hides (ADR-0080 D1). Declared
     * explicitly rather than left to the index signature below, because the
     * columns-layout row reads it to decide what to draw and `unknown` would
     * make that a cast at the call site.
     */
    _hiddenActions?: string[];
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
        return column.url.replaceAll("{key}", encodeURIComponent(row._key));
    }

    if (column.urlPerRecord !== true) {
        return undefined;
    }

    const cell = row[column.key];

    return typeof cell === "object" && cell !== null && typeof (cell as { url?: unknown }).url === "string"
        ? (cell as { url: string }).url
        : undefined;
}

export function wrapperFor(
    column: WrappableColumn,
    row: WrappableRow,
    recordLinkKey: string | undefined,
): CellWrapper {
    // disabledClick() takes the cell's click away whatever earned it (ADR-0082).
    // It is checked FIRST rather than folded into eligibility alone, because a
    // column may carry its own url() and still refuse to be clicked: eligibility
    // only decides who may hold the ROW anchor, and this decides whether this
    // cell wraps in anything at all. v5 reads it in exactly this position, as
    // the guard on its own wrapper-tag match (index.blade.php:2334-2340).
    if (column.disabledClick === true) {
        return "none";
    }

    if (column.action !== undefined) {
        return "cell-action";
    }

    if (cellUrl(column, row) !== undefined) {
        return "cell-link";
    }

    if (column.key === recordLinkKey && row._url !== undefined) {
        return "row-link";
    }

    return "none";
}

/** The column types that render a form control (ADR-0033 C1/C2). */
const EDITABLE_CELL_TYPES = new Set(["toggle", "checkbox", "select", "text-input"]);

/**
 * Whether this column renders through the editable cell.
 *
 * Keyed on the TYPE, not on the presence of an endpoint. A column of an
 * editable type that the author never gave an endpoint is still a toggle, a
 * select, or an input; it is simply inert, and the editable cell renders it
 * disabled. Routing it here rather than to the display cell is both the honest
 * presentation (a disabled switch shows a boolean far better than the text
 * "false") and the reason the display cell never sees a type it cannot name.
 */
export function isEditableCell(column: { type?: string }): boolean {
    return EDITABLE_CELL_TYPES.has(column.type ?? "text");
}
