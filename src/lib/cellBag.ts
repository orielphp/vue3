export type CellBagProp = "extraCellAttributes" | "extraInputAttributes" | "extraImgAttributes" | "extraAttributes";

/**
 * The author's bag for one cell: the row's own when a closure that reads the record resolved one
 * onto the cell value, else the column's. The server sends one or the other, never both, so the
 * two never need merging.
 */
export function cellBag(cell: unknown, prop: CellBagProp, columnBag?: Record<string, unknown>): Record<string, unknown> | undefined {
    const own = typeof cell === "object" && cell !== null ? (cell as Record<string, unknown>)[prop] : undefined;

    return typeof own === "object" && own !== null && !Array.isArray(own) ? (own as Record<string, unknown>) : columnBag;
}
