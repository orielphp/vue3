import type { ComputedRef, InjectionKey } from "vue";
import type { OrielNode } from "@/protocol";

/**
 * Carries the envelope prop name from `OrielPage` to `useOrielTableState`, so a table's URL-state
 * visits scope to `only: [name]`. `OrielPage` provides `'envelope'`; a table outside `OrielPage`
 * finds nothing and makes an unscoped visit.
 */
export const orielEnvelopePropKey: InjectionKey<string> = Symbol("orielEnvelopePropKey");

/**
 * The page's regions, keyed by name, provided by `OrielPage` from the `regions` prop and read by
 * `OrielRegion`. Computed, because this is the reactive seam a region reload flows through: a
 * partial response replaces `regions.<name>` and every reader re-renders. Absent when the page
 * declares no region.
 */
export const orielRegionsKey: InjectionKey<ComputedRef<Record<string, OrielNode[]>>>
    = Symbol("orielRegionsKey");

/**
 * The name of the region a component renders inside, provided by `OrielRegion` to its subtree. A
 * table reads it to scope its state visits to `only: ['regions.<name>']`; a table outside any
 * region scopes to the envelope. The injected name rather than the table's
 * `queryStringIdentifier`, though the server guarantees they are equal: the identifier would
 * address a nonexistent region for a table inside one without declaring it, while the injection
 * reads what the enclosing region provides.
 */
export const orielRegionNameKey: InjectionKey<string> = Symbol("orielRegionNameKey");

/**
 * A simple page's v5 hasFullWidthFormActions() and getFormActionsAlignment(), provided by
 * `OrielSimplePage` to the page's forms (not a modal's) and read by `OrielForm`'s button row.
 */
export const orielFormActionsKey: InjectionKey<{ fullWidth?: boolean; alignment?: string }> = Symbol("orielFormActionsKey");

/** The dotted Inertia partial-reload path that addresses one region's prop. */
export function orielRegionPropPath(name: string): string {
    return `regions.${name}`;
}
