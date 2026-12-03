import { ownEntry } from "@/lib/ownEntry";
import { isDev } from "@/protocol";

/*
 * The display tuners' literal class tables. Tailwind does not run at build time: the host compiles
 * its stylesheet by scanning the built `dist` through oriel.css's `@source "../dist"`, so every
 * class the renderer can emit is an authoring-time constant. An interpolated class
 * (`font-${weight}`) reaches dist as a fragment the scanner cannot see.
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
 * The four display sizes, matching v5's `TextSize`. `md` is `text-base`: Tailwind has no
 * `text-md`, so the mechanical mapping would emit a class that never resolves.
 */
const SIZE_CLASS: Record<string, string> = {
    xs: "text-xs",
    sm: "text-sm",
    md: "text-base",
    lg: "text-lg",
};

/**
 * The five action sizes, v5's second size vocabulary: `Size` types `size` and `badgeSize`,
 * where `TextSize` drives display surfaces. A separate table, so a display surface cannot emit
 * a size v5's display vocabulary lacks. The shared steps map identically.
 */
const ACTION_SIZE_CLASS: Record<string, string> = {
    xs: "text-xs",
    sm: "text-sm",
    md: "text-base",
    lg: "text-lg",
    xl: "text-xl",
};

/**
 * The icon sizes, v5's whole `IconSize` (`xs` through `2xl`). Width utilities rather than font
 * sizes: a lucide icon carries `width="24" height="24"` attributes, so a `text-*` class changes no
 * pixel.
 */
const ICON_SIZE_CLASS: Record<string, string> = {
    xs: "size-3",
    sm: "size-3.5",
    md: "size-4",
    lg: "size-5",
    xl: "size-6",
    "2xl": "size-7",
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
 * The stacked-image ring widths (wire 0|1|2|4). The colour is always `ring-background`, so the
 * ring reads as the surface behind the stack in both themes.
 */
const RING_CLASS: Record<number, string> = {
    0: "ring-0",
    1: "ring-1 ring-background",
    2: "ring-2 ring-background",
    4: "ring-4 ring-background",
};

function warnIgnored(prop: string, value: unknown): void {
    // An out-of-vocabulary wire value warns in development and is ignored, rather than throwing or
    // emitting a class the host cannot generate.
    if (isDev()) {
        console.warn(`[oriel] Ignoring an out-of-vocabulary ${prop} value:`, value);
    }
}

function lookup(table: Record<string, string>, value: unknown, prop: string): string {
    if (value === undefined || value === null) {
        return "";
    }

    const mapped = typeof value === "string" ? ownEntry(table, value) : undefined;

    if (mapped === undefined) {
        warnIgnored(prop, value);

        return "";
    }

    return mapped;
}

export function weightClass(weight: unknown): string {
    return lookup(WEIGHT_CLASS, weight, "weight");
}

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

/**
 * The wire `iconSize` as a painted box. See ICON_SIZE_CLASS for why this is not
 * `actionSizeClass`.
 */
export function iconSizeClass(size: unknown): string {
    return lookup(ICON_SIZE_CLASS, size, "iconSize");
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

export function overlapClass(overlap: unknown): string {
    return numericLookup(OVERLAP_CLASS, overlap, "overlap");
}

export function ringClass(ring: unknown): string {
    return numericLookup(RING_CLASS, ring, "ring");
}

/**
 * Truncates to N words in the renderer, as `limit()` does for characters: the full value stays on
 * the wire for the tooltip, the copy button and sorting. The core forbids `limit()` with
 * `words()`, so the two never compose here.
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

/**
 * v5's defaults for an image with no author size: `2rem` stacked, `2.5rem` otherwise. Lengths
 * rather than classes, because the wire carries a CSS length as v5 does.
 */
const IMAGE_LENGTH_DEFAULT = "2.5rem";

/** v5's ImageEntry height, 2.5rem stacked, where its column draws 2.5rem and 2rem. */
const IMAGE_ENTRY_HEIGHT_DEFAULT = "8rem";

const IMAGE_ENTRY_HEIGHT_DEFAULT_STACKED = "2.5rem";

const IMAGE_LENGTH_DEFAULT_STACKED = "2rem";

/** A CSS length the renderer is willing to put in a style; anything else is ignored. */
function imageLength(value: unknown): string | undefined {
    return typeof value === "string" && /^\d+(\.\d+)?(px|rem|em|%|vh|vw|ch)$/.test(value) ? value : undefined;
}

/**
 * An image cell's width and height as an inline style. An author-supplied length has no
 * authoring-time class literal (see the note at the top of this file), so it travels as a style.
 * The server refuses anything that is not a CSS length; this still falls back rather than emitting
 * a broken style, since the renderer does not control the wire.
 *
 * `size` is the one length both axes share, the shape imageSize() writes. When only one axis is
 * declared (`imageWidth` or `imageHeight`, which the server sends separately when they differ) v5's
 * rule applies: the height falls back to the default, and an undeclared width is the height on a
 * circular image and automatic otherwise, so a wide crop keeps its aspect ratio. An entry with
 * nothing declared takes v5's ImageEntry default by the same rule (`entry`); a column keeps its
 * square default.
 */
export function imageLengthStyle(
    size: unknown,
    stacked = false,
    axes: { width?: unknown; height?: unknown } = {},
    circular = false,
    entry = false,
): Record<string, string> {
    const fallback = entry
        ? (stacked ? IMAGE_ENTRY_HEIGHT_DEFAULT_STACKED : IMAGE_ENTRY_HEIGHT_DEFAULT)
        : (stacked ? IMAGE_LENGTH_DEFAULT_STACKED : IMAGE_LENGTH_DEFAULT);
    const declaredWidth = imageLength(axes.width);
    const declaredHeight = imageLength(axes.height);

    for (const [value, valid] of [[size, imageLength(size)], [axes.width, declaredWidth], [axes.height, declaredHeight]] as const) {
        if (typeof value === "string" && valid === undefined) {
            warnIgnored("image size", value);
        }
    }

    if (declaredWidth !== undefined || declaredHeight !== undefined || (entry && imageLength(size) === undefined)) {
        const height = declaredHeight ?? fallback;
        const width = declaredWidth ?? (circular ? height : undefined);

        return width === undefined ? { height } : { width, height };
    }

    const length = imageLength(size) ?? fallback;

    return { width: length, height: length };
}
