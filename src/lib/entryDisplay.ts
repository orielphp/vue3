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

    return Array.isArray(value) && value.length === 0;
}
