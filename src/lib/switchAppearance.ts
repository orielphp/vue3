import type { Component } from "vue";
import { surfaceColor } from "@/lib/colorVariant";
import { resolveIcon } from "@/lib/iconRegistry";
import { customColorToken } from "@/lib/customColor";
import { ownEntry } from "@/lib/ownEntry";

/** The four appearance setters a Toggle field and a ToggleColumn share (HasToggleAppearance). */
export interface SwitchAppearance {
    onIcon?: string;
    offIcon?: string;
    onColor?: string;
    offColor?: string;
}

// The switch has no cva variant (its track is two conditional classes in the vendored file), so a
// plain override class would tie on specificity and let CSS source order decide. An inline style
// always wins, as with the textarea's field-sizing. onColor and offColor are omitted at their
// defaults (primary, gray), so only a different colour computes an override.
const TRACK_COLOR_VAR: Record<string, string> = {
    primary: "var(--color-primary)",
    gray: "var(--color-secondary)",
    danger: "var(--color-destructive)",
    success: "var(--color-success)",
    warning: "var(--color-warning)",
    info: "var(--color-info)",
};

function trackOverride(color: string, wireDefault: string, context: string, fallback: string): string | undefined {
    if (color === wireDefault) {
        return undefined;
    }

    // Validates the name and warns in development on an unknown one, as every colour consumer
    // does; the value comes from the table above, since surfaceColor() resolves to a cva variant
    // name a switch cannot use.
    surfaceColor(color, context);

    const custom = customColorToken(color);

    return ownEntry(TRACK_COLOR_VAR, color) ?? (custom === undefined ? undefined : `var(${custom}, ${fallback})`);
}

/** The track style for the switch's current state, or none at the defaults. */
export function switchTrackStyle(on: boolean, appearance: SwitchAppearance): { backgroundColor: string } | undefined {
    const override = on
        ? trackOverride(appearance.onColor ?? "primary", "primary", "toggle onColor", "var(--color-primary)")
        : trackOverride(appearance.offColor ?? "gray", "gray", "toggle offColor", "var(--color-secondary)");

    return override ? { backgroundColor: override } : undefined;
}

/** The thumb icon for the switch's current state. Always decorative: role="switch" announces it. */
export function switchThumbIcon(on: boolean, appearance: SwitchAppearance): Component | null {
    const name = on ? appearance.onIcon : appearance.offIcon;

    return name ? resolveIcon(name) : null;
}
