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

/**
 * The ADR-0086 CALLOUT surfaces: a tinted fill and a matching ring, rather
 * than the solid fill a badge or an action takes. They are spelled out in full
 * for the same reason SURFACE_CLASS is — the host's Tailwind scan reads the
 * built `dist`, so a composed class name would never be generated.
 *
 * THE TEXT IS NOT TINTED, AND THAT IS A MEASURED DIVERGENCE FROM v5 RATHER
 * THAN AN OVERSIGHT. v5 colours a callout's heading with a numeric ramp
 * (`text-{color}-600 dark:text-{color}-400`), which clears contrast because
 * the ramp has a step chosen for text on a pale fill. Oriel's palette is
 * semantic rather than numeric (ADR-0010): there is one `--warning`, tuned for
 * white text ON a solid warning fill at oklch lightness 0.80, and putting it
 * on a 10% tint over the page background fails WCAG AA outright — axe's
 * colour-contrast rule raised it as `serious` the first time this page ran.
 * So the surface and the icon carry the status, the words take the ordinary
 * foreground, and a contrast-safe text ramp is a palette question rather than
 * a callout one.
 *
 * `gray` is the DEFAULT here, not `primary`, because v5's callout defaults to
 * it (`Callout::toEmbeddedHtml()` reads `getColor() ?? 'gray'`), and it maps
 * onto the vendored alert's own untinted variant.
 */
const CALLOUT_CLASS: Record<string, string> = {
    primary: "bg-primary/10 ring-primary/20",
    danger: "bg-destructive/10 ring-destructive/20",
    success: "bg-success/10 ring-success/20",
    warning: "bg-warning/10 ring-warning/20",
    info: "bg-info/10 ring-info/20",
};

/**
 * Resolves a wire colour for a callout's surface. `gray` and an unset colour
 * take the vendored alert's own card surface; a known name takes its tint. An
 * unknown name — which `status()` can produce, since it accepts any string —
 * falls back to the untinted surface with a dev-mode warning, the ADR-0002
 * tolerant runtime rather than a refusal.
 */
export function calloutSurface(color: string | undefined): string {
    if (color === undefined || color === "gray") {
        return "";
    }

    const tint = CALLOUT_CLASS[color];

    if (tint !== undefined) {
        return tint;
    }

    if (isDev()) {
        console.warn(`[oriel] Unsupported callout color "${color}"; using the default surface.`);
    }

    return "";
}

/**
 * A tag chip's surface (ADR-0089). A chip is not a Badge and cannot take the
 * vendored cva variant `surfaceColor()` returns, so the same vocabulary is
 * spelled here as flat classes — including the three ADR-0010 extended
 * surfaces, so one colour name means one thing across both surfaces.
 *
 * The literals are written out in full for the same reason SURFACE_CLASS's
 * are: the host's Tailwind scanner reads the built `dist`, and a computed
 * class name is not there to be found.
 *
 * An unset colour keeps `secondary`, which is what Oriel's chips have always
 * drawn. v5 defaults tags to `primary` instead; matching it would repaint
 * every tags input already shipped, so the DEFAULT diverges and the SETTER
 * does not — `color('primary')` gets v5's look.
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

    const surface = TAG_SURFACE_CLASS[color];

    if (surface !== undefined) {
        return surface;
    }

    if (isDev()) {
        console.warn(`[oriel] Unsupported tag color "${color}"; using the default chip surface.`);
    }

    return TAG_SURFACE_CLASS.secondary as string;
}
