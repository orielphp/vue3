import type { OrielNavigationItem } from "@/composables/orielNavigation";
import { calloutSurface } from "@/lib/colorVariant";

// v5 draws a badge only when it is filled(), so a blank one is no badge.
export const badgeOf = (item: OrielNavigationItem): string | undefined => (item.badge?.value.trim() ? item.badge.value : undefined);

// The tooltip rides a drawn badge only (ADR-0154 S4), filled() as the value is.
export const tooltipOf = (item: OrielNavigationItem): string | undefined => (badgeOf(item) !== undefined && item.badge?.tooltip?.trim() ? item.badge.tooltip : undefined);

/** A badge drawn inside its link: after the label in a bar, at the trailing edge in a menu or a sub menu. */
export const inlineBadgeClass = (item: OrielNavigationItem, menu: boolean): string =>
    `${menu ? "ms-auto" : "ms-1"} flex h-5 min-w-5 items-center justify-center rounded-md px-1 text-xs font-medium tabular-nums ring-1 ${
        calloutSurface(item.badge?.color) === "" ? "bg-foreground/9 text-foreground ring-border" : calloutSurface(item.badge?.color)
    }`;
