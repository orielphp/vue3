import { usePage } from "@inertiajs/vue3";
import { computed, type ComputedRef } from "vue";

/** One destination in the `orielNavigation` shared prop (ADR-0154). Absent keys are omitted on the wire. */
export interface OrielNavigationItem {
    label: string;
    /** A root relative path. */
    url: string;
    /** An icon registry name. */
    icon?: string;
    /** Drawn instead of `icon` while the item is active (ADR-0181). */
    activeIcon?: string;
    /**
     * The server's answer from `isActiveWhen()`, present only when the item declared one: it is then
     * active exactly when this is true and takes no part in the url match.
     */
    active?: boolean;
    /** Opens in a new tab as a plain link, never an Inertia visit. */
    external?: true;
    /** No colour draws a neutral badge. The tooltip is plain text (ADR-0154 S4). */
    badge?: { value: string; color?: string; tooltip?: string };
    /**
     * Items nested one level under this one (ADR-0181 slice 3). The sidebar draws them while this
     * item or one of them is current; the top bar lists them in this item's menu.
     */
    children?: OrielNavigationItem[];
}

/** The ungrouped group comes first and has no label. */
export interface OrielNavigationGroup {
    label?: string;
    /** An icon registry name, drawn before the label (ADR-0181). */
    icon?: string;
    /** Starts closed for a reader who never toggled the group. */
    collapsed?: true;
    /** False draws the group open with no toggle. Absent means collapsible, as in v5. */
    collapsible?: false;
    /** v5's `extraSidebarAttributes()`, bound raw on the group's element in the sidebar. */
    extraSidebarAttributes?: Record<string, unknown>;
    /** v5's `extraTopbarAttributes()`, bound raw on the group's element in the top navigation. */
    extraTopbarAttributes?: Record<string, unknown>;
    items: OrielNavigationItem[];
}

/** One crumb of the `orielBreadcrumbs` page prop, outermost first; the current page has no url. */
export interface OrielBreadcrumb {
    label: string;
    url?: string;
}

export interface OrielNavigation {
    groups: ComputedRef<OrielNavigationGroup[]>;
    activeUrl: ComputedRef<string | null>;
    isActive: (url: string) => boolean;
    breadcrumbs: ComputedRef<OrielBreadcrumb[]>;
}

/**
 * The item whose url is the longest prefix of the path on a segment boundary, so `/users` stays
 * active on `/users/7/edit` and not on `/users-archive`; `/` matches only itself. Computed in the
 * client because the prop is skipped on a partial reload and a host's own chrome needs the rule.
 */
export function activeNavigationUrl(groups: OrielNavigationGroup[], url: string): string | null {
    const path = url.split(/[?#]/)[0] ?? "";
    let active: string | null = null;

    for (const { url: candidate, active: declared } of groups.flatMap((group) => group.items.flatMap((item) => [item, ...(item.children ?? [])]))) {
        if (declared === undefined && ((path === candidate || path.startsWith(`${candidate}/`)) && candidate.length > (active?.length ?? -1))) {
            active = candidate;
        }
    }

    return active;
}

/** Whether an item is the current one: the server's `active` answer when it sent one, else the url match. */
export function isNavigationItemActive(item: OrielNavigationItem, activeUrl: string | null): boolean {
    return item.active ?? item.url === activeUrl;
}

/** Whether one of an item's children is the current one. */
export function holdsActiveChild(item: OrielNavigationItem, activeUrl: string | null): boolean {
    return (item.children ?? []).some((child) => isNavigationItemActive(child, activeUrl));
}

/**
 * The shell's data without its chrome (ADR-0154 D1): the navigation as sent, already ordered, and
 * the page's breadcrumb trail. Either prop may be absent, since the host opts into the navigation
 * share and a plain controller sends no trail.
 */
export function useOrielNavigation(): OrielNavigation {
    const page = usePage();

    const groups = computed(() => (page.props.orielNavigation as { groups?: OrielNavigationGroup[] } | undefined)?.groups ?? []);
    const activeUrl = computed(() => activeNavigationUrl(groups.value, page.url));
    const breadcrumbs = computed(() => (page.props.orielBreadcrumbs as OrielBreadcrumb[] | undefined) ?? []);

    return { groups, activeUrl, isActive: (url) => url === activeUrl.value, breadcrumbs };
}
