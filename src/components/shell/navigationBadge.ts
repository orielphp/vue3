import type { OrielNavigationItem } from "@/composables/orielNavigation";

// v5 draws a badge only when it is filled(), so a blank one is no badge.
export const badgeOf = (item: OrielNavigationItem): string | undefined => (item.badge?.value.trim() ? item.badge.value : undefined);

// The tooltip rides a drawn badge only (ADR-0154 S4), filled() as the value is.
export const tooltipOf = (item: OrielNavigationItem): string | undefined => (badgeOf(item) !== undefined && item.badge?.tooltip?.trim() ? item.badge.tooltip : undefined);
