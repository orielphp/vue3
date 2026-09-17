/** The shape of a column definition this module reasons about. */
export interface RecordLinkColumn {
    key: string;
    type?: string;
    /** A static per-cell url (ADR-0033 L1). */
    url?: string;
    /** Marks a column whose cells carry their own resolved url (ADR-0033 L1). */
    urlPerRecord?: boolean;
    /** A per-cell action node; the cell becomes a button (ADR-0033 L2). */
    action?: unknown;
    /**
     * A copyable cell; its content becomes a button (ADR-0034 C1b for the
     * colour swatch, ADR-0049 for a text cell). Type-agnostic on purpose: the
     * flag is what makes the cell interactive, whatever it renders.
     */
    copyable?: boolean;
    /**
     * The author took the cell's click away (ADR-0082). It disqualifies the
     * column from the row anchor for the opposite reason the others do: not
     * because something interactive already sits there, but because the author
     * said this cell is not to be clicked, and v5 folds the record url into the
     * same guard (index.blade.php:2334-2340 at v5.8.2).
     */
    disabledClick?: boolean;
}

/** The column types that render a form control (ADR-0033 C1/C2). */
const EDITABLE_TYPES = new Set(["toggle", "select", "text-input"]);

/**
 * Whether a column may carry the row's recordUrl anchor (ADR-0033 L1).
 *
 * The rule is exactly one thing: nothing INTERACTIVE may sit inside the row's
 * <a>. Four ways a column can be interactive, and each is disqualifying:
 *  - its own url() would put an <a> inside an <a>
 *  - its own action() would put a <button> inside an <a>
 *  - an editable type renders a switch, a select, or an input
 *  - a copyable() cell renders a copy button (ADR-0034 C1b, ADR-0049)
 *
 * A fifth exclusion joins them for a different reason (ADR-0082): a column with
 * disabledClick() is not interactive at all, it is a column whose author said
 * the cell is not to be clicked, and v5 applies the same flag to the record url
 * as to the column's own.
 *
 * The other half of that last one lives on the server, which REFUSES a column
 * that is copyable and also sets url() or action(), so a copy button can never
 * end up inside a cell anchor either.
 *
 * Note what is deliberately NOT disqualifying: being a non-text display column.
 * An ImageColumn, an IconColumn, or a plain ColorColumn inside an anchor is
 * perfectly valid HTML, and ADR-0017 D5's amendment already settled that such a
 * column may carry the link when a table declares no text column at all. Only
 * interactivity nests illegally, so only interactivity is excluded here. This
 * predicate mirrors the server's Column::isRecordLinkEligible() exactly, and it
 * has to: the server guards the declared shape, but the CURRENT visible order is
 * client state, so the anchor is placed here.
 *
 * Filament v5 does exactly what this prevents: its index.blade.php wraps the
 * whole row in one anchor, and Column::renderInLayout() then wraps a
 * url()-bearing column in a second one, so nested anchors reach the DOM and the
 * browser parse-repairs them. v5 patches the click handling around it
 * (generate_href_html's hasNestedClickEventHandler) rather than the nesting.
 * Oriel makes the nesting unrepresentable instead: this predicate plus the
 * single wrapper site in OrielTable are the whole mechanism, so no combination
 * of wire props yields two nested interactive elements.
 */
export function isRecordLinkEligible(column: RecordLinkColumn): boolean {
    return (
        column.disabledClick !== true &&
        column.url === undefined &&
        column.urlPerRecord !== true &&
        column.action === undefined &&
        column.copyable !== true &&
        !EDITABLE_TYPES.has(column.type ?? "text")
    );
}

/**
 * The column whose cell carries a navigable row's real <a> link: the first
 * eligible TEXT column, falling back to the first eligible column of any
 * display type, and undefined when every visible column is interactive. In
 * that last case the row renders no anchor at all and only the guarded row
 * click navigates, which is the correct answer rather than a wrong one.
 *
 * ADR-0017 D5 shipped recordUrl anchoring the positional first cell; once
 * ADR-0025 let a column be fixed() (pinning an avatar ImageColumn to index 0),
 * "first cell" became an image link. A text link is announced and reached far
 * better by assistive technology, so the anchor rides the first text column
 * instead, falling back to the first column when a table declares none
 * (ADR-0017 D5 amendment 2026-07-19). ADR-0033 L1 keeps both of those steps
 * exactly as they were and only filters the candidates by eligibility first.
 *
 * The caller passes already-visible columns, so hiding or reordering a column
 * through the column manager moves the anchor for free.
 */
export function recordLinkColumnKey(columns: readonly RecordLinkColumn[]): string | undefined {
    const eligible = columns.filter(isRecordLinkEligible);

    if (eligible.length === 0) {
        return undefined;
    }

    const firstText = eligible.find((column) => (column.type ?? "text") === "text");

    return (firstText ?? eligible[0]!).key;
}
