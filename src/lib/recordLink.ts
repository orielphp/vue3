// The column whose cell carries a navigable row's real <a> link. It is the first
// visible TEXT column, falling back to the first visible column when none is
// text. ADR-0017 D5 shipped recordUrl anchoring the positional first cell; once
// ADR-0025 let a column be fixed() (pinning an avatar ImageColumn to index 0),
// "first cell" became an image link. A text link is announced and reached far
// better by assistive technology, so the anchor rides the first text column
// instead (ADR-0017 D5 amendment 2026-07-19). The caller passes already-visible
// columns, so a hidden or reordered column is reflected for free.
export function recordLinkColumnKey(columns: readonly { key: string; type?: string }[]): string | undefined {
    if (columns.length === 0) {
        return undefined;
    }

    const firstText = columns.find((column) => (column.type ?? "text") === "text");

    return (firstText ?? columns[0]!).key;
}
