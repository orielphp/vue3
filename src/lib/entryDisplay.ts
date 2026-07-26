/**
 * Shared helpers for the ADR-0036 infolist entries. An entry has no <td>, so it
 * cannot lean on OrielTable's own per-column alignment and wrap decision; the
 * same two-class mapping is restated here for the entry's value wrapper. The
 * class literals are plain strings (never built by concatenation), so they
 * survive into `dist/index.js` verbatim for the host's Tailwind scan without
 * needing a `check:classes` entry.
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
 * A blank resolved value per ADR-0036: null, an empty string, or an empty
 * list. Distinct from falsy: 0 and false are real values with something to
 * show, not blanks a placeholder should stand in for.
 */
export function isBlank(value: unknown): boolean {
    if (value === null || value === undefined || value === "") {
        return true;
    }

    if (Array.isArray(value)) {
        return value.length === 0;
    }

    // A non-text entry ALWAYS serializes a structured payload (ADR-0024 D2), so
    // an image or a colour whose underlying attribute is null arrives as
    // { value: null, alt } rather than as null. Without unwrapping, such an
    // entry is never blank, its placeholder never fires, and the reader sees a
    // label with nothing under it. Found in the ADR-0036 rule 3 visual pass, on
    // a project with no owner.
    //
    // An icon payload has no `value` key and is deliberately untouched: boolean
    // mode renders the false icon for a falsy state, which IS its value.
    if (typeof value === "object" && "value" in value) {
        return isBlank((value as { value: unknown }).value);
    }

    return false;
}
