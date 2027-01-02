/*
 * The table's column-wide cell and heading classes, and the row classes for the desktop and
 * stacked layouts.
 */

import { ownEntry } from "@/lib/ownEntry";

interface ColumnClassSource {
    align?: string;
    wrap?: boolean;
    wrapHeader?: boolean;
    rowHeader?: boolean;
    verticalAlignment?: string;
}

// Column-wide presentation: alignment and wrap ride the column definition and apply to every cell,
// so they sit on the cell element rather than its content. This alignment is shared by a body cell
// and its heading so the two cannot drift.
function alignClass(column: ColumnClassSource): string[] {
    if (column.align === "center") {
        return ["text-center"];
    }

    if (column.align === "end") {
        return ["text-end"];
    }

    return ["text-start"];
}

// The cross-axis placement of a cell's content. `center` is the vendored <td>'s own
// `align-middle`, so it carries no class and no wire key.
const VERTICAL_ALIGN: Record<string, string> = {
    start: "align-top",
    end: "align-bottom",
};

// A stacked row is a block of label and value pairs, so a cell is a block of its own and the
// column's alignment, which belongs to a track, no longer applies. The selected row's edge is the
// row's own pseudo element, since the table's inset shadow on the first cell would stop at it.
export const DESKTOP_ROW_CLASS =
    "data-[state=selected]:bg-muted/40 data-[state=selected]:[&>td:first-child]:inset-shadow-[2px_0_0_0_var(--primary)] rtl:data-[state=selected]:[&>td:first-child]:inset-shadow-[-2px_0_0_0_var(--primary)]";
export const STACKED_ROW_CLASS =
    "relative block py-2 data-[state=selected]:bg-muted/40 data-[state=selected]:before:absolute data-[state=selected]:before:inset-y-0 data-[state=selected]:before:start-0 data-[state=selected]:before:w-0.5 data-[state=selected]:before:bg-primary data-[state=selected]:before:content-['']";

export function cellClass(column: ColumnClassSource, stacked: boolean): string[] {
    // The vendored cell drops its end padding around any checkbox, which is meant for the selection
    // column; a data cell holding one keeps it, so the box centres under a header that has it.
    const classes = stacked ? ["block", "px-4", "py-1", "whitespace-normal", "break-words"] : [...alignClass(column), "[&:has([role=checkbox])]:pe-2"];

    // A row header is a <th>, drawn as the <td>s beside it.
    if (column.rowHeader) {
        classes.unshift("h-auto p-2 font-normal");
    }

    if (column.wrap && !stacked) {
        classes.push("whitespace-normal", "break-words");
    }

    const vertical = column.verticalAlignment === undefined ? undefined : ownEntry(VERTICAL_ALIGN, column.verticalAlignment);

    if (vertical !== undefined) {
        classes.push(vertical);
    }

    return classes;
}

// A header follows its column's alignment, as v5 aligns the header cell (text-end on the cell,
// justify-end on its sort button). The header's content is an inline-flex box; for a non-start
// alignment it becomes a full-width flex row so the sort button's justify places the label, as in
// v5.
//
// A heading wraps on its own flag, never the cell's, and vertical alignment is a cell property
// that never reaches the heading, both as in v5.
export function headerClass(column: ColumnClassSource): string[] {
    const classes = alignClass(column);

    if (column.wrapHeader) {
        classes.push("whitespace-normal", "break-words");
    }

    return classes;
}

// The sort button's -mx-2 cancels its own px-2, so the label sits on the cell's padding edge
// however the column is aligned while the hover affordance keeps a comfortable hit area. One
// contiguous string per branch rather than an array of tokens: the host's scan of the built dist
// must find these literals verbatim, and an array serializes as separate quoted tokens the
// check:classes guard cannot match.
export function headerContentClass(column: ColumnClassSource): string {
    if (column.align === "center") {
        return "flex w-full justify-center";
    }

    if (column.align === "end") {
        return "flex w-full justify-end";
    }

    return "inline-flex";
}
