import { isDev } from "../protocol";

/**
 * The v1 supported subset of the shared Filament color vocabulary (ADR-0008),
 * mapped onto the vendored button and badge cva variants, which share the same
 * variant names.
 */
const COLOR_VARIANTS: Record<string, "default" | "destructive" | "secondary"> = {
    primary: "default",
    danger: "destructive",
    gray: "secondary",
};

/**
 * Resolves a wire color name to a vendored variant. An unset color is the
 * `primary` default and renders the `default` variant. An unsupported value
 * (Filament's success, warning, info, or any unknown string) falls back to
 * `default` with a dev-mode warning, per the ADR-0002 tolerant runtime.
 */
export function colorVariant(color: string | undefined, context: string): "default" | "destructive" | "secondary" {
    if (color === undefined) {
        return "default";
    }

    const mapped = COLOR_VARIANTS[color];

    if (mapped !== undefined) {
        return mapped;
    }

    if (isDev()) {
        console.warn(`[oriel] Unsupported ${context} color "${color}"; using the default variant.`);
    }

    return "default";
}
