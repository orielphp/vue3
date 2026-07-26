import type { ComputedRef, InjectionKey } from "vue";
import type { OrielNode } from "@/protocol";

/**
 * Carries the envelope prop name from `OrielPage` down to `useOrielTableState`
 * so a table's URL-state visits can scope themselves to `only: [name]`
 * (ADR-0021 D5). `OrielPage` provides the locked value `'envelope'`; a table
 * mounted outside `OrielPage` finds nothing injected and falls back to an
 * unscoped visit.
 */
export const orielEnvelopePropKey: InjectionKey<string> = Symbol("orielEnvelopePropKey");

/**
 * The page's regions, keyed by name (ADR-0039 R1). Provided by `OrielPage` from
 * the `regions` prop and read by `OrielRegion` to resolve its own subtree.
 *
 * Computed rather than plain, because this is the reactive seam a region reload
 * flows through: a partial response replaces `regions.<name>` and every
 * `OrielRegion` reading this re-renders from the new nodes. Absent when the page
 * declares no region, which is every page shipped before this record.
 */
export const orielRegionsKey: InjectionKey<ComputedRef<Record<string, OrielNode[]>>>
    = Symbol("orielRegionsKey");

/**
 * The name of the region a component is rendered inside, provided by
 * `OrielRegion` to its own subtree. A table reads it to scope its state visits
 * to `only: ['regions.<name>']` instead of the whole envelope; a table outside
 * any region finds nothing and keeps the ADR-0021 D5 behaviour unchanged.
 *
 * Deliberately the injected name rather than the table's own
 * `queryStringIdentifier`, even though the server guarantees the two are equal
 * (ADR-0039 R2). Reading the identifier would work until a table sat inside a
 * region without declaring one, and would then address a region that does not
 * exist; reading what the enclosing region actually provided cannot.
 */
export const orielRegionNameKey: InjectionKey<string> = Symbol("orielRegionNameKey");

/** The dotted Inertia partial-reload path that addresses one region's prop. */
export function orielRegionPropPath(name: string): string {
    return `regions.${name}`;
}
