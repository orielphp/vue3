import { isDev } from "@/protocol";

/**
 * The vendored button and badge cva variant names this maps onto. `link` is not
 * a colour: it is the rendered treatment an action can be given explicitly
 * (ADR-0035 N3c), and it rides the same field because it is what the vendored
 * cva calls its variant.
 */
type SurfaceVariant = "default" | "destructive" | "secondary" | "link" | "outline";

/**
 * The ADR-0008 rendered subset of the shared Filament vocabulary, mapped onto
 * the vendored button and badge cva variants, which share these variant names.
 */
const SURFACE_VARIANT: Record<string, SurfaceVariant> = {
    primary: "default",
    danger: "destructive",
    gray: "secondary",
};

/**
 * The ADR-0010 extended surfaces. These are not cva variants, so they render
 * as solid overrides applied through the vendored component's own `cn()` merge
 * on top of the default variant, leaving the vendored cva untouched. The class
 * literals are spelled out in full so the host's Tailwind scanner finds them in
 * the built `dist` output (the packaged `@source` scan depends on it).
 */
const SURFACE_CLASS: Record<string, string> = {
    success: "bg-success text-success-foreground",
    warning: "bg-warning text-warning-foreground",
    info: "bg-info text-info-foreground",
};

/**
 * The ADR-0010 text-context mapping: a color name to a foreground utility. An
 * unset color and `primary` inherit (a badge label takes the badge variant's
 * foreground with no plumbing); the rest map to a semantic text token.
 */
const TEXT_CLASS: Record<string, string> = {
    gray: "text-muted-foreground",
    danger: "text-destructive",
    success: "text-success",
    warning: "text-warning",
    info: "text-info",
};

/** A colour's foreground utility, or none where the context's own is right. */
export function textColorClass(color: string | undefined): string {
    return color === undefined ? "" : (TEXT_CLASS[color] ?? "");
}

export interface SurfaceColor {
    variant: SurfaceVariant;
    class: string;
}

/**
 * Resolves a wire color for a badge or an action surface. An unset color is the
 * `primary` default and renders the default variant. A rendered subset name
 * maps to its cva variant; an extended surface maps to a solid override class on
 * the default variant. An unknown string falls back to the default variant with
 * a dev-mode warning, per the ADR-0002 tolerant runtime.
 */
export function surfaceColor(color: string | undefined, context: string): SurfaceColor {
    if (color === undefined) {
        return { variant: "default", class: "" };
    }

    const variant = SURFACE_VARIANT[color];

    if (variant !== undefined) {
        return { variant, class: "" };
    }

    const surface = SURFACE_CLASS[color];

    if (surface !== undefined) {
        return { variant: "default", class: surface };
    }

    if (isDev()) {
        console.warn(`[oriel] Unsupported ${context} color "${color}"; using the default variant.`);
    }

    return { variant: "default", class: "" };
}

/**
 * The outlined treatment (ADR-0082), applied over a resolved surface.
 *
 * v5's outlined button keeps its COLOUR: the ring and the text stay the
 * action's colour and only the fill goes. This design system's `outline`
 * variant is colour neutral, so a straight swap would silently turn a danger
 * action grey, which is the opposite of what an author asking for an outline
 * wants. The colour is therefore reapplied as a foreground class on top, using
 * the same text mapping a badge label already uses, and `primary` inherits
 * because the outline variant's own foreground already is it.
 */
export function outlinedSurface(color: string | undefined, resolved: SurfaceColor): SurfaceColor {
    // A link is not a surface to outline, and v5 tolerates the pairing rather
    // than refusing it, so the treatment is simply ignored there.
    if (resolved.variant === "link") {
        return resolved;
    }

    return { variant: "outline", class: textColorClass(color) };
}

/**
 * Resolves a wire color for text to a foreground utility. An unset color and
 * `primary` inherit (return no class). An unknown string inherits with a
 * dev-mode warning, per the ADR-0002 tolerant runtime.
 */
export function textColor(color: string | undefined, context: string): string {
    if (color === undefined || color === "primary") {
        return "";
    }

    const text = TEXT_CLASS[color];

    if (text !== undefined) {
        return text;
    }

    if (isDev()) {
        console.warn(`[oriel] Unsupported ${context} color "${color}"; using the inherited color.`);
    }

    return "";
}
