import type { Component } from "vue";
import type { OrielNavigationItem } from "@/composables/orielNavigation";
import { resolveIcon } from "@/lib/iconRegistry";

/** The icon an item draws: the active one while it is current and has one (ADR-0181), null when none resolves. */
export function iconComponent(item: OrielNavigationItem, active: boolean): Component | null {
    const name = active && item.activeIcon !== undefined ? item.activeIcon : item.icon;

    return name === undefined ? null : resolveIcon(name);
}

/** An external item is a plain anchor opening a new tab, so it keeps the browser's own behaviour. */
export function externalAttrs(item: OrielNavigationItem): Record<string, string> {
    return item.external === true ? { target: "_blank", rel: "noopener" } : {};
}
