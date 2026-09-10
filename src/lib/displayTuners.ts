import { isDev } from "@/protocol";

/*
 * The ADR-0049 display tuners' literal class tables. Same rule the ADR-0028
 * grid tables record and for the same reason: Tailwind does not run at build
 * time here, the host compiles its stylesheet by scanning this package's built
 * `dist` through oriel.css's `@source "../dist"`, so every class the renderer
 * can emit is written out as an authoring-time constant. A class assembled by
 * interpolation (`font-${weight}`) survives into dist as a fragment the scanner
 * cannot see, and the feature then does nothing at all in the consumer's app.
 */

/** The nine Tailwind font weights, which are also v5's `weight()` vocabulary. */
const WEIGHT_CLASS: Record<string, string> = {
    thin: "font-thin",
    extralight: "font-extralight",
    light: "font-light",
    normal: "font-normal",
    medium: "font-medium",
    semibold: "font-semibold",
    bold: "font-bold",
    extrabold: "font-extrabold",
    black: "font-black",
};

/**
 * The four DISPLAY sizes (`Schema\Enums\TextSize`). `md` is deliberately
 * `text-base`, not `text-md`: there is no `text-md` utility in Tailwind, so the
 * obvious mechanical mapping would emit a class that never resolves and
 * silently render at the inherited size.
 *
 * Four, not five, and that is parity rather than a shortfall: v5's own
 * `TextSize` carries four cases. The fifth step belongs to the ACTION
 * vocabulary below, which is a different enum in v5 too.
 */
const SIZE_CLASS: Record<string, string> = {
    xs: "text-xs",
    sm: "text-sm",
    md: "text-base",
    lg: "text-lg",
};

/**
 * The five ACTION sizes (`Schema\Enums\Size`), the second size vocabulary,
 * which is v5's own factoring: `Filament\Support\Enums\Size` carries five
 * cases and types `size` and `badgeSize`, where `TextSize` carries four and
 * drives the display surfaces (verified at v5.8.1, `2a8d99a`).
 *
 * It is a SEPARATE table rather than a fifth entry in the one above, and that
 * is the whole point of the tenth election's verdict 1: widening the display
 * table would let a display surface emit a size v5's display vocabulary does
 * not have, which is the divergence the verdict refused. The four shared steps
 * map identically, so the tables agree wherever both are defined.
 */
const ACTION_SIZE_CLASS: Record<string, string> = {
    xs: "text-xs",
    sm: "text-sm",
    md: "text-base",
    lg: "text-lg",
    xl: "text-xl",
};

/** The stacked-image overlap tiers (wire 1-8), as negative horizontal space. */
const OVERLAP_CLASS: Record<number, string> = {
    1: "-space-x-1",
    2: "-space-x-2",
    3: "-space-x-3",
    4: "-space-x-4",
    5: "-space-x-5",
    6: "-space-x-6",
    7: "-space-x-7",
    8: "-space-x-8",
};

/**
 * The stacked-image ring widths (wire 0|1|2|4). The colour is always
 * `ring-background`: the ring exists to separate one avatar from the one it
 * overlaps, so it has to read as the surface behind the stack, which is the one
 * token that follows the host's light and dark themes (ADR-0010).
 */
const RING_CLASS: Record<number, string> = {
    0: "ring-0",
    1: "ring-1 ring-background",
    2: "ring-2 ring-background",
    4: "ring-4 ring-background",
};

function warnIgnored(prop: string, value: unknown): void {
    // ADR-0002 tolerant runtime: an out-of-vocabulary wire value warns in
    // development and is ignored, rather than throwing or emitting a class the
    // host cannot generate.
    if (isDev()) {
        console.warn(`[oriel] Ignoring an out-of-vocabulary ${prop} value:`, value);
    }
}

function lookup(table: Record<string, string>, value: unknown, prop: string): string {
    if (value === undefined || value === null) {
        return "";
    }

    const mapped = typeof value === "string" ? table[value] : undefined;

    if (mapped === undefined) {
        warnIgnored(prop, value);

        return "";
    }

    return mapped;
}

/** Maps a wire `weight` to its font-weight utility, or "" when unset. */
export function weightClass(weight: unknown): string {
    return lookup(WEIGHT_CLASS, weight, "weight");
}

/** Maps a wire display `size` to its font-size utility, or "" when unset. */
export function sizeClass(size: unknown): string {
    return lookup(SIZE_CLASS, size, "size");
}

/**
 * Maps a wire ACTION size to its font-size utility, or "" when unset. Used by
 * action-shaped surfaces only; a display surface uses `sizeClass` above.
 */
export function actionSizeClass(size: unknown): string {
    return lookup(ACTION_SIZE_CLASS, size, "size");
}

function numericLookup(table: Record<number, string>, value: unknown, prop: string): string {
    if (value === undefined || value === null) {
        return "";
    }

    const mapped = typeof value === "number" ? table[value] : undefined;

    if (mapped === undefined) {
        warnIgnored(prop, value);

        return "";
    }

    return mapped;
}

/** Maps a wire `overlap` (1-8) to the stack container's negative spacing. */
export function overlapClass(overlap: unknown): string {
    return numericLookup(OVERLAP_CLASS, overlap, "overlap");
}

/** Maps a wire `ring` (0|1|2|4) to a ring width plus the surface colour. */
export function ringClass(ring: unknown): string {
    return numericLookup(RING_CLASS, ring, "ring");
}

/**
 * Truncates to N words in the RENDERER, the same division `limit()` already
 * uses for characters (ADR-0024 D4): the full value stays on the wire, so the
 * tooltip, the copy button, and sorting all still see it. The core forbids
 * `limit()` and `words()` together, so the two never compose here.
 */
export function limitWords(value: string, words: unknown): string {
    if (typeof words !== "number" || words <= 0) {
        return value;
    }

    const parts = value.split(/\s+/).filter((part) => part !== "");

    if (parts.length <= words) {
        return value;
    }

    return `${parts.slice(0, words).join(" ")}…`;
}
