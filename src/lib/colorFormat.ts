/**
 * The colour string shapes an ADR-0049 `color-picker` reads and writes.
 *
 * The field's wire value is a colour string in whichever `format()` the field
 * declares (hex, hsl, rgb, or rgba: there is no hsla, matching v5's own
 * surface). The platform's `<input type="color">` speaks 6-digit hex and nothing
 * else, so the swatch's picked colour has to be translated back into the
 * declared format before it is written, which is what this module is for.
 */

/** The declared wire formats. */
export type ColorFormat = "hex" | "hsl" | "rgb" | "rgba";

/** The one shape every format converts through. Channels are 0-255, alpha 0-1. */
export interface Rgba {
    r: number;
    g: number;
    b: number;
    a: number;
}

const FORMATS: readonly string[] = ["hex", "hsl", "rgb", "rgba"];

/** Narrows a wire string to a declared format, falling back to the wire's own "hex" default. */
export function toColorFormat(value: string | undefined): ColorFormat {
    return value !== undefined && FORMATS.includes(value) ? (value as ColorFormat) : "hex";
}

function clampChannel(value: number): number {
    return Math.min(255, Math.max(0, Math.round(value)));
}

function clampAlpha(value: number): number {
    return Math.min(1, Math.max(0, value));
}

function parseNumber(raw: string | undefined): number | undefined {
    if (raw === undefined) {
        return undefined;
    }

    const parsed = Number.parseFloat(raw.endsWith("%") ? raw.slice(0, -1) : raw);

    if (!Number.isFinite(parsed)) {
        return undefined;
    }

    return raw.endsWith("%") ? parsed / 100 : parsed;
}

function expand(hex: string): string {
    // #rgb and #rgba are the shorthand forms: each digit doubles.
    return hex.length <= 4
        ? [...hex].map((digit) => `${digit}${digit}`).join("")
        : hex;
}

function parseHex(value: string): Rgba | undefined {
    const digits = expand(value.slice(1));

    if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/.test(digits)) {
        return undefined;
    }

    const channel = (at: number): number => Number.parseInt(digits.slice(at, at + 2), 16);
    const alpha = digits.length === 8 ? channel(6) / 255 : 1;

    return { r: channel(0), g: channel(2), b: channel(4), a: alpha };
}

function hslToRgb(h: number, s: number, l: number, a: number): Rgba {
    const hue = ((h % 360) + 360) % 360;
    const chroma = (1 - Math.abs(2 * l - 1)) * s;
    const secondary = chroma * (1 - Math.abs(((hue / 60) % 2) - 1));
    const match = l - chroma / 2;
    const sector = Math.floor(hue / 60) % 6;
    const rows: Array<[number, number, number]> = [
        [chroma, secondary, 0],
        [secondary, chroma, 0],
        [0, chroma, secondary],
        [0, secondary, chroma],
        [secondary, 0, chroma],
        [chroma, 0, secondary],
    ];
    const row = rows[sector] ?? [0, 0, 0];

    return {
        r: clampChannel((row[0] + match) * 255),
        g: clampChannel((row[1] + match) * 255),
        b: clampChannel((row[2] + match) * 255),
        a: clampAlpha(a),
    };
}

function rgbToHsl(color: Rgba): { h: number; s: number; l: number } {
    const r = color.r / 255;
    const g = color.g / 255;
    const b = color.b / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const delta = max - min;
    const l = (max + min) / 2;

    if (delta === 0) {
        return { h: 0, s: 0, l };
    }

    const s = delta / (1 - Math.abs(2 * l - 1));
    const h = max === r
        ? 60 * (((g - b) / delta) % 6)
        : max === g
            ? 60 * ((b - r) / delta + 2)
            : 60 * ((r - g) / delta + 4);

    return { h: ((h % 360) + 360) % 360, s, l };
}

const FUNCTIONAL = /^(rgba?|hsla?)\(([^)]*)\)$/;

/**
 * Reads any of the four declared formats (plus the shorthand hex and the
 * `hsla()`/slash-alpha spellings a hand-written value may arrive in) into the
 * shared shape. Returns undefined for anything unreadable, which includes the
 * empty value and a half-typed one: the caller decides what to paint then.
 */
export function parseColor(value: string | undefined): Rgba | undefined {
    if (value === undefined) {
        return undefined;
    }

    const trimmed = value.trim().toLowerCase();

    if (trimmed === "") {
        return undefined;
    }

    if (trimmed.startsWith("#")) {
        return parseHex(trimmed);
    }

    const functional = FUNCTIONAL.exec(trimmed);

    if (functional === null) {
        return undefined;
    }

    const parts = (functional[2] ?? "")
        .split(/[\s,/]+/)
        .filter((part) => part !== "");
    const first = parseNumber(parts[0]);
    const second = parseNumber(parts[1]);
    const third = parseNumber(parts[2]);
    const fourth = parts.length > 3 ? parseNumber(parts[3]) : 1;

    if (first === undefined || second === undefined || third === undefined || fourth === undefined) {
        return undefined;
    }

    if ((functional[1] ?? "").startsWith("hsl")) {
        // A bare `s`/`l` number in an hsl() is already a fraction once
        // parseNumber has divided the percentage out.
        return hslToRgb(first, clampAlpha(second), clampAlpha(third), clampAlpha(fourth));
    }

    return {
        r: clampChannel(first),
        g: clampChannel(second),
        b: clampChannel(third),
        a: clampAlpha(fourth),
    };
}

function hexChannel(value: number): string {
    return clampChannel(value).toString(16).padStart(2, "0");
}

/**
 * The 6-digit hex the `<input type="color">` swatch understands. An unreadable
 * or absent value falls back to black, because the platform control has no empty
 * state to show (its own default value is `#000000`).
 */
export function toSwatchHex(color: Rgba | undefined): string {
    if (color === undefined) {
        return "#000000";
    }

    return `#${hexChannel(color.r)}${hexChannel(color.g)}${hexChannel(color.b)}`;
}

function alphaString(alpha: number): string {
    return String(Math.round(clampAlpha(alpha) * 1000) / 1000);
}

/**
 * Writes the colour back out in the field's declared format.
 *
 * Alpha survives wherever the declared format can express it: `rgba()` carries
 * it, and hex widens to its 8-digit form rather than dropping it silently. `rgb`
 * and `hsl` have no alpha slot in Oriel's format list (v5 exposes no `hsla`), so
 * a translucent colour written into either loses its alpha, which is a property
 * of the format the author chose rather than of the swatch.
 */
export function formatColor(color: Rgba, format: ColorFormat): string {
    const r = clampChannel(color.r);
    const g = clampChannel(color.g);
    const b = clampChannel(color.b);
    const a = clampAlpha(color.a);

    if (format === "rgb") {
        return `rgb(${r}, ${g}, ${b})`;
    }

    if (format === "rgba") {
        return `rgba(${r}, ${g}, ${b}, ${alphaString(a)})`;
    }

    if (format === "hsl") {
        const { h, s, l } = rgbToHsl({ r, g, b, a });

        return `hsl(${Math.round(h)}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%)`;
    }

    const hex = `#${hexChannel(r)}${hexChannel(g)}${hexChannel(b)}`;

    return a < 1 ? `${hex}${hexChannel(a * 255)}` : hex;
}
