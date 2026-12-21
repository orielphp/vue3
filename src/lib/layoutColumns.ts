import type { WrappableColumn } from "@/lib/cellWrapper";

/**
 * Columns-layout mode, the table's second rendering mode. A container is told from a column by
 * `children`, not by `type`, so an unknown container type is still a container, warned about and
 * skipped whole, rather than mistaken for a column and drawn as an empty cell.
 */

/** The container types this renderer knows how to draw. */
export const LAYOUT_CONTAINER_TYPES = ["split", "stack", "grid", "panel"] as const;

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
    /** The base `extraAttributes()`, bound on the container's own element. */
    extraAttributes?: Record<string, unknown>;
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

// One warning per unknown type per session rather than one per row.
const warned = new Set<string>();

export function warnUnknownContainer(type: string | undefined): void {
    const label = type ?? "(untyped)";

    if (warned.has(label)) {
        return;
    }

    warned.add(label);

    // Skip what cannot be drawn, say so, keep going.
    console.warn(`[oriel] Skipping an unknown table layout container type: ${label}`);
}

/** Test seam: the warn-once cache is module state, so a suite has to clear it. */
export function resetUnknownContainerWarnings(): void {
    warned.clear();
}

/**
 * Every drawable column in the tree, in document order, mirroring v5's recursion. An unknown
 * container's children are excluded: they are not rendered, and a list that disagreed with the
 * screen could hand the row anchor to a cell that does not exist.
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
 * The one collapsible container in the tree, if any. The server refuses a second, so `find` is the
 * honest shape.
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
