/**
 * Shared helpers for infolist entries. An entry has no <td>, so it cannot lean on OrielTable's
 * per-column alignment and wrap; the same mapping is restated for the entry's value wrapper. The
 * literals are plain strings, so they survive into `dist/index.js` for the host's Tailwind scan
 * without needing a `check:classes` entry.
 */
export function alignWrapClasses(align?: string, wrap?: boolean): string[] {
    const classes: string[] = [];

    if (align === "center") {
        classes.push("text-center");
    } else if (align === "end") {
        classes.push("text-right");
    }

    if (wrap === true) {
        classes.push("whitespace-normal", "break-words");
    }

    return classes;
}

/**
 * A blank resolved value: null, an empty string, or an empty list. Not falsy: 0 and false are real
 * values, not blanks for a placeholder.
 */
export function isBlank(value: unknown): boolean {
    if (value === null || value === undefined || value === "") {
        return true;
    }

    if (Array.isArray(value)) {
        return value.length === 0;
    }

    // A non-text entry always serializes a structured payload, so an image or colour whose
    // attribute is null arrives as { value: null, alt }. Without unwrapping, the entry is never
    // blank and its placeholder never fires.
    //
    // An icon payload has no `value` key and stays untouched: boolean mode renders the false icon
    // for a falsy state.
    if (typeof value === "object" && "value" in value) {
        return isBlank((value as { value: unknown }).value);
    }

    return false;
}
