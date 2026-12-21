import { usePage } from "@inertiajs/vue3";
import { computed, type ComputedRef } from "vue";
import type { OrielNode } from "@/protocol";

/**
 * The shell's render hook points, named as the server names them: core's `content.start` hook
 * travels as the reserved `regions.hook-content-start` prop. The page's own hooks are drawn inside
 * its envelope and are not here.
 */
export type OrielHookPoint =
    | "body-start"
    | "body-end"
    | "layout-start"
    | "layout-end"
    | "simple-layout-start"
    | "simple-layout-end"
    | "content-before"
    | "content-after"
    | "content-start"
    | "content-end"
    | "footer"
    | "sidebar-start"
    | "sidebar-logo-before"
    | "sidebar-logo-after"
    | "sidebar-nav-start"
    | "sidebar-nav-end"
    | "sidebar-footer"
    | "topbar-before"
    | "topbar-after"
    | "topbar-start"
    | "topbar-end"
    | "topbar-logo-before"
    | "topbar-logo-after"
    | "user-menu-before"
    | "user-menu-after"
    | "user-menu-profile-before"
    | "user-menu-profile-after"
    | "global-search-before"
    | "global-search-after"
    | "global-search-start"
    | "global-search-end";

export interface OrielHooks {
    /** The nodes the server sent for a point, empty when no hook is registered for this page. */
    nodes: (point: OrielHookPoint) => OrielNode[];
    has: (point: OrielHookPoint) => boolean;
    /** Every hook region, for a host that preloads or forwards them. */
    regions: ComputedRef<Record<string, OrielNode[]>>;
}

/** The region name core gives a point. */
export const orielHookRegion = (point: OrielHookPoint): string => `hook-${point}`;

/**
 * The chrome hook nodes of the current page, for a host that draws its own chrome. Read from the
 * page's `regions` prop, which is replaced with the page on a visit, so a persistent layout
 * drops the previous page's hooked nodes by itself. Draw them with `OrielHookSlot`.
 */
export function useOrielHooks(): OrielHooks {
    const page = usePage();
    const regions = computed(() => (page.props.regions as Record<string, OrielNode[]> | undefined) ?? {});
    const nodes = (point: OrielHookPoint): OrielNode[] => regions.value[orielHookRegion(point)] ?? [];

    return { nodes, has: (point) => nodes(point).length > 0, regions };
}
