/**
 * The rich editor's second reading of the attributes the tail tools store. The server's belt
 * (`ContentAttributeSanitizer`, `CssColor` and `AlignmentClassSanitizer` in the core package)
 * filters every one of these when the content is displayed; this is the same table applied when
 * the editor parses a stored document, so the surface a reader edits on shows what the display
 * door will keep, and a value the belt would drop never round-trips through an edit as if it
 * were fine. It narrows and never widens: a value this accepts is one the server accepts, and the
 * two tables are asserted against each other by the same cases on both sides.
 */

import { BREAKPOINTS, type Breakpoint } from "@/lib/gridClassTables";

/** v5's six, in the order the picker offers them: the layout tables' own list. */
export const GRID_BREAKPOINTS = BREAKPOINTS;

export type GridBreakpoint = Breakpoint;

export const MAX_GRID_TRACKS = 12;
export const MAX_DIMENSION = 10_000;
export const MAX_ALT_LENGTH = 1000;

const FUNCTIONAL_COLOR = /^(?:rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color)\([0-9a-z.%/ ,+-]*\)$/i;
const HEX_COLOR = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const KEYWORD_COLOR = /^[a-z]{1,20}$/i;
const COLOR_NAME = /^[a-z][a-z0-9_-]{0,31}$/;

const PHP_TRIM = " \t\n\r\0\v";

/** PHP's trim(), not String.trim(): the server would keep a no-break space that one strips. */
function phpTrim(value: string): string {
    let start = 0;
    let end = value.length;

    while (start < end && PHP_TRIM.includes(value.charAt(start))) {
        start += 1;
    }

    while (end > start && PHP_TRIM.includes(value.charAt(end - 1))) {
        end -= 1;
    }

    return value.slice(start, end);
}

/**
 * A colour the belt carries, trimmed, or undefined: a hex, a keyword or a numeric functional
 * notation.
 */
export function cssColor(value: string | null | undefined): string | undefined {
    if (value === null || value === undefined) {
        return undefined;
    }

    const color = phpTrim(value);

    if (color === "" || color.length > 100) {
        return undefined;
    }

    return HEX_COLOR.test(color) || KEYWORD_COLOR.test(color) || FUNCTIONAL_COLOR.test(color) ? color : undefined;
}

/** What `data-color` may hold: a palette name, or a colour. */
export function isStorableColorName(name: string): boolean {
    return COLOR_NAME.test(name) || cssColor(name) === name;
}

/** The exact style a colour span carries, or undefined when either colour is not one. */
export function colorStyle(light: string, dark: string = light): string | undefined {
    const first = cssColor(light);
    const second = cssColor(dark);

    return first === undefined || second === undefined ? undefined : `--color: ${first}; --dark-color: ${second}`;
}

/** One to twelve, as plain digits. */
export function gridTrack(value: string | number | null | undefined): number | undefined {
    const text = String(value ?? "");

    if (!/^[1-9][0-9]?$/.test(text)) {
        return undefined;
    }

    const number = Number(text);

    return number <= MAX_GRID_TRACKS ? number : undefined;
}

export function gridBreakpoint(value: string | null | undefined): GridBreakpoint | undefined {
    return GRID_BREAKPOINTS.find((breakpoint) => breakpoint === value);
}

/** A positive number with an optional short decimal part, no larger than the cap. */
export function dimension(value: string | number | null | undefined): number | undefined {
    const text = String(value ?? "");

    if (!/^(?:0|[1-9][0-9]{0,4})(?:\.[0-9]{1,3})?$/.test(text)) {
        return undefined;
    }

    const number = Number(text);

    return number > 0 && number <= MAX_DIMENSION ? number : undefined;
}

/** v5's cap, counted in characters as the server counts them. */
export function clampAlt(value: string | null | undefined): string | null {
    return value === null || value === undefined ? null : Array.from(value).slice(0, MAX_ALT_LENGTH).join("");
}
