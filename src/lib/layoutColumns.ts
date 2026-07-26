import type { WrappableColumn } from "@/lib/cellWrapper";

/**
 * Columns-layout mode (ADR-0034 L1): the table's second rendering mode.
 *
 * A container is told from a column by the presence of `children`, not by its
 * `type`. That ordering matters for tolerance: an UNKNOWN container type still
 * reads as a container, so it can be warned about and skipped whole, rather
 * than falling through and being mistaken for a column with a strange type
 * (which would render an empty cell and look like missing data).
 */

/** The container types this renderer knows how to draw. */
export const LAYOUT_CONTAINER_TYPES = ["split", "stack", "grid", "panel"] as const;

export type LayoutContainerType = (typeof LAYOUT_CONTAINER_TYPES)[number];

export interface LayoutContainer {
    type?: string;
    children: LayoutNode[];
    /** Split: the breakpoint the row becomes horizontal at. */
    from?: string;
    /** Stack: cross-axis alignment. */
    align?: string;
    /** Stack: the rhythm tier, 1 | 2 | 3. */
    space?: number;
    /** Grid: the responsive track count. */
    columns?: unknown;
    /** Any container: the disclosure (one per table, enforced server side). */
    collapsible?: boolean;
    collapsed?: boolean;
    /** Any child of a Split: growing is the default, so only false is sent. */
    grow?: boolean;
}

/**
 * A leaf of the tree: an ordinary column definition. Typed as the wrappable
 * shape rather than the narrower eligibility one, because a leaf is exactly
 * what gets handed to the cell renderer.
 */
export type LayoutLeaf = WrappableColumn & { label?: string; type?: string; grow?: boolean };

export type LayoutNode = LayoutLeaf | LayoutContainer;

export function isLayoutContainer(node: LayoutNode): node is LayoutContainer {
    return Array.isArray((node as LayoutContainer).children);
}

export function isKnownContainer(container: LayoutContainer): boolean {
    return (LAYOUT_CONTAINER_TYPES as readonly (string | undefined)[]).includes(container.type);
}

// One warning per unknown type per session rather than one per row: a table of
// fifty rows carrying an unknown container would otherwise emit fifty identical
// lines and bury whatever else the console had to say.
const warned = new Set<string>();

export function warnUnknownContainer(type: string | undefined): void {
    const label = type ?? "(untyped)";

    if (warned.has(label)) {
        return;
    }

    warned.add(label);

    // ADR-0002 tolerant runtime: skip what we cannot draw, say so, keep going.
    console.warn(`[oriel] Skipping an unknown table layout container type: ${label}`);
}

/** Test seam: the warn-once cache is module state, so a suite has to clear it. */
export function resetUnknownContainerWarnings(): void {
    warned.clear();
}

/**
 * Every drawable column in the tree, in document order (ADR-0034 L2, mirroring
 * v5's `Component::getColumns()` recursion).
 *
 * An unknown container's children are deliberately NOT included. They are not
 * going to be rendered, and a flattened list that disagrees with what is on
 * screen is worse than a short one: it is exactly what would hand the row
 * anchor to a cell that does not exist.
 */
export function flattenLayoutColumns(nodes: readonly LayoutNode[]): LayoutLeaf[] {
    const columns: LayoutLeaf[] = [];

    for (const node of nodes) {
        if (!isLayoutContainer(node)) {
            columns.push(node);

            continue;
        }

        if (!isKnownContainer(node)) {
            warnUnknownContainer(node.type);

            continue;
        }

        columns.push(...flattenLayoutColumns(node.children));
    }

    return columns;
}

/**
 * The one collapsible container in the tree, if any. The server refuses a
 * second, so `find` rather than a filter is the honest shape: there is at most
 * one, and a wire that carried two would be a server bug rather than something
 * to reconcile here.
 */
export function findCollapsibleContainer(nodes: readonly LayoutNode[]): LayoutContainer | undefined {
    for (const node of nodes) {
        if (!isLayoutContainer(node) || !isKnownContainer(node)) {
            continue;
        }

        if (node.collapsible === true) {
            return node;
        }

        const nested = findCollapsibleContainer(node.children);

        if (nested !== undefined) {
            return nested;
        }
    }

    return undefined;
}
