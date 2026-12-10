import type { ComputedRef, InjectionKey } from "vue";
import { customColorClass } from "@/lib/customColor";
import { ownEntry } from "@/lib/ownEntry";
import { isDev } from "@/protocol";

/**
 * The vendored button and badge cva variant names. `link` is not a colour but a treatment an
 * action can be given; it rides this field because the vendored cva calls it a variant.
 */
type SurfaceVariant = "default" | "destructive" | "secondary" | "link" | "outline";

/**
 * The rendered subset of the Filament colour vocabulary, mapped onto the vendored button and badge
 * cva variants.
 */
const SURFACE_VARIANT: Record<string, SurfaceVariant> = {
    primary: "default",
    danger: "destructive",
    gray: "secondary",
};

/**
 * The extended surfaces. They are not cva variants, so they render as solid overrides through the
 * vendored component's `cn()` merge on the default variant. The literals are spelled in full so
 * the host's Tailwind scan finds them in `dist`.
 */
const SURFACE_CLASS: Record<string, string> = {
    success: "bg-success text-success-foreground",
    warning: "bg-warning text-warning-foreground",
    info: "bg-info text-info-foreground",
};

/**
 * A colour name to a foreground utility. An unset color inherits (a badge label takes the
 * variant's foreground); an explicit name, `primary` included, maps to its text token.
 */
const TEXT_CLASS: Record<string, string> = {
    primary: "text-primary",
    gray: "text-muted-foreground",
    danger: "text-destructive",
    success: "text-success",
    warning: "text-warning-text",
    info: "text-info",
};

// The custom-name utilities read the tokens customColorClass() binds; spelled in full for the host's Tailwind scan.
const CUSTOM_TEXT = "text-(color:--oriel-color-text)";
const CUSTOM_SURFACE = "bg-(color:--oriel-color) text-(color:--oriel-color-foreground) [a]:hover:bg-(color:--oriel-color)/80";
const CUSTOM_TINT = "bg-(color:--oriel-color)/10 ring-(color:--oriel-color)/20";

function withBinding(color: string, utilities: string): string | undefined {
    const binding = customColorClass(color);

    return binding === undefined ? undefined : `${binding} ${utilities}`;
}

function customText(color: string): string | undefined {
    return withBinding(color, CUSTOM_TEXT);
}

/** A colour's foreground utility, or none where the context's own is right. */
export function textColorClass(color: string | undefined): string {
    return color === undefined ? "" : (ownEntry(TEXT_CLASS, color) ?? customText(color) ?? "");
}

export interface SurfaceColor {
    variant: SurfaceVariant;
    class: string;
}

/**
 * Resolves a wire color for a badge or an action surface. An unset color is `primary` and renders
 * the default variant; a rendered subset name maps to its cva variant; an extended surface maps to
 * a solid override on the default variant. An unknown string falls back to the default variant
 * with a dev-mode warning.
 */
export function surfaceColor(color: string | undefined, context: string): SurfaceColor {
    if (color === undefined) {
        return { variant: "default", class: "" };
    }

    const variant = ownEntry(SURFACE_VARIANT, color);

    if (variant !== undefined) {
        return { variant, class: "" };
    }

    const surface = ownEntry(SURFACE_CLASS, color);

    if (surface !== undefined) {
        return { variant: "default", class: surface };
    }

    const custom = withBinding(color, CUSTOM_SURFACE);

    if (custom !== undefined) {
        return { variant: "default", class: custom };
    }

    if (isDev()) {
        console.warn(`[oriel] Unsupported ${context} color "${color}"; using the default variant.`);
    }

    return { variant: "default", class: "" };
}

/**
 * The outlined treatment, applied over a resolved surface. v5's outlined button keeps its colour
 * and only the fill goes. This design system's `outline` variant is colour-neutral, so the colour
 * is reapplied as a foreground class, or a danger action would turn grey. `primary` inherits,
 * as on every action: it is the action's default look, not a colour to draw.
 */
export function outlinedSurface(color: string | undefined, resolved: SurfaceColor): SurfaceColor {
    // A link is not a surface to outline, and v5 tolerates the pairing rather
    // than refusing it, so the treatment is simply ignored there.
    if (resolved.variant === "link") {
        return resolved;
    }

    return { variant: "outline", class: color === "primary" ? "" : textColorClass(color) };
}

/**
 * The colour a badge fills solid: an unset badge is `primary`, and `gray` and `danger` are
 * tinted or neutral, so their own foreground already is the colour. Provided to a badge's content.
 */
export const badgeFillKey: InjectionKey<ComputedRef<string | undefined>> = Symbol("oriel-badge-fill");

const SOLID_FILL = ["primary", "success", "warning", "info"];

export function solidFillColor(badgeColor: string | undefined): string | undefined {
    const fill = badgeColor ?? "primary";

    if (SOLID_FILL.includes(fill) || customColorClass(fill) !== undefined) {
        return fill;
    }

    // An unknown colour draws surfaceColor()'s fallback, the primary fill; a known tinted one has none.
    return ownEntry(SURFACE_VARIANT, fill) === undefined ? "primary" : undefined;
}

/**
 * A glyph or text colour on a solid badge: the one equal to the fill inherits the badge's
 * foreground, since drawing it would paint the fill on itself. Any other colour stays.
 */
export function colorOnFill(color: string | undefined, fill: string | undefined): string | undefined {
    return color !== undefined && color === fill ? undefined : color;
}

/**
 * Resolves a wire color for text to a foreground utility. An unset color inherits (no class); an
 * explicit `primary` draws the primary token. An unknown string inherits with a dev-mode warning.
 */
export function textColor(color: string | undefined, context: string): string {
    if (color === undefined) {
        return "";
    }

    const text = ownEntry(TEXT_CLASS, color) ?? customText(color);

    if (text !== undefined) {
        return text;
    }

    if (isDev()) {
        console.warn(`[oriel] Unsupported ${context} color "${color}"; using the inherited color.`);
    }

    return "";
}

/**
 * textColor() where `primary` is the default look and not a colour to draw: an action's glyph or
 * link text (core omits `primary` from an action, so an explicit one cannot be told from the
 * default), and an icon on a solid status surface (ADR-0035, where text-primary fails contrast).
 */
export function textColorInheritingPrimary(color: string | undefined, context: string): string {
    return color === "primary" ? "" : textColor(color, context);
}

/**
 * The callout surfaces: a tinted fill and a matching ring rather than a solid fill. Spelled in
 * full for the host's Tailwind scan, as SURFACE_CLASS is.
 *
 * The text is not tinted, a measured divergence from v5. v5 colours a callout heading from a
 * numeric ramp; Oriel's palette is semantic, and `--warning` is tuned for white text on a solid
 * fill, so on a 10% tint it fails WCAG AA (axe raises it as serious). The surface and the icon
 * carry the status, and the words take the ordinary foreground.
 *
 * `gray` is the default, not `primary`, because v5's callout defaults to it; it maps onto the
 * vendored alert's untinted variant.
 */
const CALLOUT_CLASS: Record<string, string> = {
    primary: "bg-primary/10 ring-primary/20",
    danger: "bg-destructive/10 ring-destructive/20",
    success: "bg-success/10 ring-success/20",
    warning: "bg-warning/10 ring-warning/20",
    info: "bg-info/10 ring-info/20",
};

/**
 * Resolves a wire colour for a callout's surface. `gray` and an unset colour take the vendored
 * alert's card surface; a known name takes its tint. An unknown name, which `status()` can produce
 * since it accepts any string, falls back to the untinted surface with a dev-mode warning.
 */
export function calloutSurface(color: string | undefined): string {
    if (color === undefined || color === "gray") {
        return "";
    }

    const tint = ownEntry(CALLOUT_CLASS, color) ?? withBinding(color, CUSTOM_TINT);

    if (tint !== undefined) {
        return tint;
    }

    if (isDev()) {
        console.warn(`[oriel] Unsupported callout color "${color}"; using the default surface.`);
    }

    return "";
}

/**
 * A tag chip's surface. A chip is not a Badge and cannot take the cva variant `surfaceColor()`
 * returns, so the same vocabulary, extended surfaces included, is spelled here as flat classes, in
 * full for the host's Tailwind scan.
 *
 * An unset colour keeps `secondary`, where v5 defaults tags to `primary`; matching it would
 * repaint every shipped tags input, so the default diverges and `color('primary')` gets v5's look.
 */
const TAG_SURFACE_CLASS: Record<string, string> = {
    primary: "bg-primary text-primary-foreground",
    secondary: "bg-secondary text-secondary-foreground",
    gray: "bg-secondary text-secondary-foreground",
    danger: "bg-destructive/10 text-destructive dark:bg-destructive/20",
    success: "bg-success text-success-foreground",
    warning: "bg-warning text-warning-foreground",
    info: "bg-info text-info-foreground",
};

export function tagSurfaceClass(color: string | undefined): string {
    if (color === undefined) {
        return TAG_SURFACE_CLASS.secondary as string;
    }

    const surface = ownEntry(TAG_SURFACE_CLASS, color) ?? withBinding(color, "bg-(color:--oriel-color) text-(color:--oriel-color-foreground)");

    if (surface !== undefined) {
        return surface;
    }

    if (isDev()) {
        console.warn(`[oriel] Unsupported tag color "${color}"; using the default chip surface.`);
    }

    return TAG_SURFACE_CLASS.secondary as string;
}

/**
 * A modal icon's tinted disc (ADR-0160): the callout tint behind a coloured glyph, `primary` by
 * default as in v5. An unknown name falls back to the muted disc with a dev-mode warning.
 */
export function modalIconClass(color: string | undefined): string {
    const resolved = color ?? "primary";

    if (resolved === "primary") {
        return `${CALLOUT_CLASS.primary} text-primary`;
    }

    return `${ownEntry(CALLOUT_CLASS, resolved) ?? withBinding(resolved, CUSTOM_TINT) ?? "bg-muted"} ${textColor(resolved, "modal icon")}`;
}
