/*
 * The ADR-0028 literal class tables. Tailwind cannot mint classes from runtime
 * JSON: the host compiles its stylesheet by scanning class literals, including
 * this package's built dist via the oriel.css `@source "../dist"` directive,
 * so every class the renderer can ever emit for the bounded layout vocabulary
 * (columns 1-12, spans 1-12 or "full", breakpoints default/sm/md/lg/xl/2xl)
 * is written out here as an authoring-time constant. Never build these
 * strings by concatenation; an interpolated class does not survive the scan.
 */

const BREAKPOINTS = ["default", "sm", "md", "lg", "xl", "2xl"] as const;

type Breakpoint = (typeof BREAKPOINTS)[number];

const GRID_COLS: Record<Breakpoint, Record<number, string>> = {
    "default": {
        1: "grid-cols-1",
        2: "grid-cols-2",
        3: "grid-cols-3",
        4: "grid-cols-4",
        5: "grid-cols-5",
        6: "grid-cols-6",
        7: "grid-cols-7",
        8: "grid-cols-8",
        9: "grid-cols-9",
        10: "grid-cols-10",
        11: "grid-cols-11",
        12: "grid-cols-12",
    },
    "sm": {
        1: "sm:grid-cols-1",
        2: "sm:grid-cols-2",
        3: "sm:grid-cols-3",
        4: "sm:grid-cols-4",
        5: "sm:grid-cols-5",
        6: "sm:grid-cols-6",
        7: "sm:grid-cols-7",
        8: "sm:grid-cols-8",
        9: "sm:grid-cols-9",
        10: "sm:grid-cols-10",
        11: "sm:grid-cols-11",
        12: "sm:grid-cols-12",
    },
    "md": {
        1: "md:grid-cols-1",
        2: "md:grid-cols-2",
        3: "md:grid-cols-3",
        4: "md:grid-cols-4",
        5: "md:grid-cols-5",
        6: "md:grid-cols-6",
        7: "md:grid-cols-7",
        8: "md:grid-cols-8",
        9: "md:grid-cols-9",
        10: "md:grid-cols-10",
        11: "md:grid-cols-11",
        12: "md:grid-cols-12",
    },
    "lg": {
        1: "lg:grid-cols-1",
        2: "lg:grid-cols-2",
        3: "lg:grid-cols-3",
        4: "lg:grid-cols-4",
        5: "lg:grid-cols-5",
        6: "lg:grid-cols-6",
        7: "lg:grid-cols-7",
        8: "lg:grid-cols-8",
        9: "lg:grid-cols-9",
        10: "lg:grid-cols-10",
        11: "lg:grid-cols-11",
        12: "lg:grid-cols-12",
    },
    "xl": {
        1: "xl:grid-cols-1",
        2: "xl:grid-cols-2",
        3: "xl:grid-cols-3",
        4: "xl:grid-cols-4",
        5: "xl:grid-cols-5",
        6: "xl:grid-cols-6",
        7: "xl:grid-cols-7",
        8: "xl:grid-cols-8",
        9: "xl:grid-cols-9",
        10: "xl:grid-cols-10",
        11: "xl:grid-cols-11",
        12: "xl:grid-cols-12",
    },
    "2xl": {
        1: "2xl:grid-cols-1",
        2: "2xl:grid-cols-2",
        3: "2xl:grid-cols-3",
        4: "2xl:grid-cols-4",
        5: "2xl:grid-cols-5",
        6: "2xl:grid-cols-6",
        7: "2xl:grid-cols-7",
        8: "2xl:grid-cols-8",
        9: "2xl:grid-cols-9",
        10: "2xl:grid-cols-10",
        11: "2xl:grid-cols-11",
        12: "2xl:grid-cols-12",
    },
};

const COL_SPAN: Record<Breakpoint, Record<number | "full", string>> = {
    "default": {
        1: "col-span-1",
        2: "col-span-2",
        3: "col-span-3",
        4: "col-span-4",
        5: "col-span-5",
        6: "col-span-6",
        7: "col-span-7",
        8: "col-span-8",
        9: "col-span-9",
        10: "col-span-10",
        11: "col-span-11",
        12: "col-span-12",
        full: "col-span-full",
    },
    "sm": {
        1: "sm:col-span-1",
        2: "sm:col-span-2",
        3: "sm:col-span-3",
        4: "sm:col-span-4",
        5: "sm:col-span-5",
        6: "sm:col-span-6",
        7: "sm:col-span-7",
        8: "sm:col-span-8",
        9: "sm:col-span-9",
        10: "sm:col-span-10",
        11: "sm:col-span-11",
        12: "sm:col-span-12",
        full: "sm:col-span-full",
    },
    "md": {
        1: "md:col-span-1",
        2: "md:col-span-2",
        3: "md:col-span-3",
        4: "md:col-span-4",
        5: "md:col-span-5",
        6: "md:col-span-6",
        7: "md:col-span-7",
        8: "md:col-span-8",
        9: "md:col-span-9",
        10: "md:col-span-10",
        11: "md:col-span-11",
        12: "md:col-span-12",
        full: "md:col-span-full",
    },
    "lg": {
        1: "lg:col-span-1",
        2: "lg:col-span-2",
        3: "lg:col-span-3",
        4: "lg:col-span-4",
        5: "lg:col-span-5",
        6: "lg:col-span-6",
        7: "lg:col-span-7",
        8: "lg:col-span-8",
        9: "lg:col-span-9",
        10: "lg:col-span-10",
        11: "lg:col-span-11",
        12: "lg:col-span-12",
        full: "lg:col-span-full",
    },
    "xl": {
        1: "xl:col-span-1",
        2: "xl:col-span-2",
        3: "xl:col-span-3",
        4: "xl:col-span-4",
        5: "xl:col-span-5",
        6: "xl:col-span-6",
        7: "xl:col-span-7",
        8: "xl:col-span-8",
        9: "xl:col-span-9",
        10: "xl:col-span-10",
        11: "xl:col-span-11",
        12: "xl:col-span-12",
        full: "xl:col-span-full",
    },
    "2xl": {
        1: "2xl:col-span-1",
        2: "2xl:col-span-2",
        3: "2xl:col-span-3",
        4: "2xl:col-span-4",
        5: "2xl:col-span-5",
        6: "2xl:col-span-6",
        7: "2xl:col-span-7",
        8: "2xl:col-span-8",
        9: "2xl:col-span-9",
        10: "2xl:col-span-10",
        11: "2xl:col-span-11",
        12: "2xl:col-span-12",
        full: "2xl:col-span-full",
    },
};

function isBreakpoint(value: string): value is Breakpoint {
    return (BREAKPOINTS as readonly string[]).includes(value);
}

function warnIgnored(prop: string, detail: unknown): void {
    // ADR-0002 tolerant runtime: an out-of-vocabulary wire value warns and is
    // ignored rather than throwing; the builder guard makes this unreachable
    // for schemas built by the PHP package.
    console.warn(`[oriel] Ignoring an out-of-vocabulary ${prop} value:`, detail);
}

/**
 * Maps a wire `columns` value to grid-template classes. A bare integer is the
 * lg-up shorthand (that many columns from lg, one below); an object maps
 * breakpoints. `fallback` is the container type's own default column count
 * (2 for grid and fieldset, 1 for section), applied with the same bare
 * semantics when the prop is absent.
 */
export function gridColumnsClasses(columns: unknown, fallback: number): string[] {
    if (columns === undefined || columns === null) {
        return bareColumns(fallback) ?? ["grid-cols-1"];
    }

    if (typeof columns === "number") {
        const classes = bareColumns(columns);

        if (classes === undefined) {
            warnIgnored("columns", columns);

            return bareColumns(fallback) ?? ["grid-cols-1"];
        }

        return classes;
    }

    if (typeof columns === "object" && !Array.isArray(columns)) {
        const classes: string[] = [];
        let hasDefault = false;

        for (const [breakpoint, value] of Object.entries(columns)) {
            if (!isBreakpoint(breakpoint) || typeof value !== "number") {
                warnIgnored("columns", { [breakpoint]: value });
                continue;
            }

            const mapped = GRID_COLS[breakpoint][value];

            if (mapped === undefined) {
                warnIgnored("columns", { [breakpoint]: value });
                continue;
            }

            if (breakpoint === "default") {
                hasDefault = true;
            }

            classes.push(mapped);
        }

        if (!hasDefault) {
            classes.unshift("grid-cols-1");
        }

        return classes;
    }

    warnIgnored("columns", columns);

    return bareColumns(fallback) ?? ["grid-cols-1"];
}

function bareColumns(count: number): string[] | undefined {
    const base = GRID_COLS.default[1];
    const atLg = GRID_COLS.lg[count];

    if (base === undefined || atLg === undefined) {
        return undefined;
    }

    return count === 1 ? [base] : [base, atLg];
}

/**
 * Maps a wire `columnSpan` value to col-span classes on a grid item. A bare
 * integer or "full" is the lg-up shorthand over an implicit span of 1; an
 * object maps breakpoints. Returns an empty list for the implicit span.
 */
export function columnSpanClasses(span: unknown): string[] {
    if (span === undefined || span === null) {
        return [];
    }

    if (typeof span === "number" || typeof span === "string") {
        if (span === 1) {
            return [];
        }

        const key = typeof span === "number" ? span : span === "full" ? span : undefined;
        const atLg = key === undefined ? undefined : COL_SPAN.lg[key];

        if (atLg === undefined) {
            warnIgnored("columnSpan", span);

            return [];
        }

        return ["col-span-1", atLg];
    }

    if (typeof span === "object" && !Array.isArray(span)) {
        const classes: string[] = [];
        let hasDefault = false;

        for (const [breakpoint, value] of Object.entries(span)) {
            const key = typeof value === "number" ? value : value === "full" ? value : undefined;
            const mapped = isBreakpoint(breakpoint) && key !== undefined ? COL_SPAN[breakpoint][key] : undefined;

            if (mapped === undefined) {
                warnIgnored("columnSpan", { [breakpoint]: value });
                continue;
            }

            if (breakpoint === "default") {
                hasDefault = true;
            }

            classes.push(mapped);
        }

        if (classes.length > 0 && !hasDefault) {
            classes.unshift("col-span-1");
        }

        return classes;
    }

    warnIgnored("columnSpan", span);

    return [];
}
