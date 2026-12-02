import { isKnownContainer, isLayoutContainer, type LayoutNode } from "@/lib/layoutColumns";

/**
 * The five breakpoints v5's responsive column methods accept, as Tailwind's defaults name them. The
 * server refuses anything else, so a value outside this list is a hand-written envelope, and a
 * renderer that ignored it would only be tolerating one.
 */
export const RESPONSIVE_BREAKPOINTS = ["sm", "md", "lg", "xl", "2xl"] as const;

export type ResponsiveBreakpoint = (typeof RESPONSIVE_BREAKPOINTS)[number];

/** Tailwind's default `min-width` for each breakpoint, which is what `md:` compiles to. */
export const BREAKPOINT_MIN_WIDTH: Record<ResponsiveBreakpoint, string> = {
    sm: "40rem",
    md: "48rem",
    lg: "64rem",
    xl: "80rem",
    "2xl": "96rem",
};

/** The two wire props a column or a layout container may carry. */
export interface ResponsiveNode {
    hiddenFrom?: string;
    visibleFrom?: string;
}

export type Reached = (breakpoint: ResponsiveBreakpoint) => boolean;

function isBreakpoint(value: string | undefined): value is ResponsiveBreakpoint {
    return (RESPONSIVE_BREAKPOINTS as readonly (string | undefined)[]).includes(value);
}

/**
 * Whether the reader's viewport takes this node off the screen: `hiddenFrom` hides it once the
 * viewport reaches the breakpoint, `visibleFrom` hides it until the viewport does. The same
 * reading as v5's `md:fi-hidden` and `md:fi-visible` classes, decided in script because the
 * answer has to reach the row anchor and the reorder run, which a stylesheet cannot.
 */
export function isOffScreen(node: ResponsiveNode, reached: Reached): boolean {
    if (isBreakpoint(node.hiddenFrom) && reached(node.hiddenFrom)) {
        return true;
    }

    return isBreakpoint(node.visibleFrom) && !reached(node.visibleFrom);
}

/**
 * The keys of the columns the viewport takes off the screen: a column's own flags, and every column
 * under a container whose flags do. An unknown container's children are skipped, as the layout
 * flatten skips them, so the set never names a cell that is not drawn anyway.
 */
export function offScreenColumnKeys(nodes: readonly (LayoutNode & ResponsiveNode)[], reached: Reached): Set<string> {
    const keys = new Set<string>();

    function walk(level: readonly (LayoutNode & ResponsiveNode)[], inherited: boolean): void {
        for (const node of level) {
            const off = inherited || isOffScreen(node, reached);

            if (!isLayoutContainer(node)) {
                if (off) {
                    keys.add((node as { key: string }).key);
                }

                continue;
            }

            if (isKnownContainer(node)) {
                walk(node.children as (LayoutNode & ResponsiveNode)[], off);
            }
        }
    }

    walk(nodes, false);

    return keys;
}

/**
 * The container tree as the viewport draws it: a node the viewport takes off is dropped, and so is
 * a container left with nothing to draw.
 */
export function drawnLayoutNodes<T extends LayoutNode & ResponsiveNode>(nodes: readonly T[], reached: Reached): T[] {
    const drawn: T[] = [];

    for (const node of nodes) {
        if (isOffScreen(node, reached)) {
            continue;
        }

        if (!isLayoutContainer(node) || !isKnownContainer(node)) {
            drawn.push(node);

            continue;
        }

        const children = drawnLayoutNodes(node.children as (LayoutNode & ResponsiveNode)[], reached);

        if (children.length > 0) {
            drawn.push({ ...node, children } as T);
        }
    }

    return drawn;
}
