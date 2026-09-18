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

/*
 * The ADR-0032 additions to the same mechanism: order and start across the
 * bounded 1-12, -1 to -12, and keyword vocabulary, the flex direction rows, and
 * the flex alignment rows. Same rule as above: every class is an authoring-time
 * literal, never built by concatenation, because the host's Tailwind scan reads
 * this package's dist as source.
 *
 * Order and start have no implicit base, unlike a span: CSS defaults order to 0
 * and start to auto, so a bare wire value emits its lg row alone rather than a
 * base row plus an lg row.
 */

type OrderKey = number | "first" | "last";

type StartKey = number | "auto";

const COL_ORDER: Record<Breakpoint, Record<OrderKey, string>> = {
    "default": {
        1: "order-1",
        2: "order-2",
        3: "order-3",
        4: "order-4",
        5: "order-5",
        6: "order-6",
        7: "order-7",
        8: "order-8",
        9: "order-9",
        10: "order-10",
        11: "order-11",
        12: "order-12",
        "-1": "-order-1",
        "-2": "-order-2",
        "-3": "-order-3",
        "-4": "-order-4",
        "-5": "-order-5",
        "-6": "-order-6",
        "-7": "-order-7",
        "-8": "-order-8",
        "-9": "-order-9",
        "-10": "-order-10",
        "-11": "-order-11",
        "-12": "-order-12",
        first: "order-first",
        last: "order-last",
    },
    "sm": {
        1: "sm:order-1",
        2: "sm:order-2",
        3: "sm:order-3",
        4: "sm:order-4",
        5: "sm:order-5",
        6: "sm:order-6",
        7: "sm:order-7",
        8: "sm:order-8",
        9: "sm:order-9",
        10: "sm:order-10",
        11: "sm:order-11",
        12: "sm:order-12",
        "-1": "sm:-order-1",
        "-2": "sm:-order-2",
        "-3": "sm:-order-3",
        "-4": "sm:-order-4",
        "-5": "sm:-order-5",
        "-6": "sm:-order-6",
        "-7": "sm:-order-7",
        "-8": "sm:-order-8",
        "-9": "sm:-order-9",
        "-10": "sm:-order-10",
        "-11": "sm:-order-11",
        "-12": "sm:-order-12",
        first: "sm:order-first",
        last: "sm:order-last",
    },
    "md": {
        1: "md:order-1",
        2: "md:order-2",
        3: "md:order-3",
        4: "md:order-4",
        5: "md:order-5",
        6: "md:order-6",
        7: "md:order-7",
        8: "md:order-8",
        9: "md:order-9",
        10: "md:order-10",
        11: "md:order-11",
        12: "md:order-12",
        "-1": "md:-order-1",
        "-2": "md:-order-2",
        "-3": "md:-order-3",
        "-4": "md:-order-4",
        "-5": "md:-order-5",
        "-6": "md:-order-6",
        "-7": "md:-order-7",
        "-8": "md:-order-8",
        "-9": "md:-order-9",
        "-10": "md:-order-10",
        "-11": "md:-order-11",
        "-12": "md:-order-12",
        first: "md:order-first",
        last: "md:order-last",
    },
    "lg": {
        1: "lg:order-1",
        2: "lg:order-2",
        3: "lg:order-3",
        4: "lg:order-4",
        5: "lg:order-5",
        6: "lg:order-6",
        7: "lg:order-7",
        8: "lg:order-8",
        9: "lg:order-9",
        10: "lg:order-10",
        11: "lg:order-11",
        12: "lg:order-12",
        "-1": "lg:-order-1",
        "-2": "lg:-order-2",
        "-3": "lg:-order-3",
        "-4": "lg:-order-4",
        "-5": "lg:-order-5",
        "-6": "lg:-order-6",
        "-7": "lg:-order-7",
        "-8": "lg:-order-8",
        "-9": "lg:-order-9",
        "-10": "lg:-order-10",
        "-11": "lg:-order-11",
        "-12": "lg:-order-12",
        first: "lg:order-first",
        last: "lg:order-last",
    },
    "xl": {
        1: "xl:order-1",
        2: "xl:order-2",
        3: "xl:order-3",
        4: "xl:order-4",
        5: "xl:order-5",
        6: "xl:order-6",
        7: "xl:order-7",
        8: "xl:order-8",
        9: "xl:order-9",
        10: "xl:order-10",
        11: "xl:order-11",
        12: "xl:order-12",
        "-1": "xl:-order-1",
        "-2": "xl:-order-2",
        "-3": "xl:-order-3",
        "-4": "xl:-order-4",
        "-5": "xl:-order-5",
        "-6": "xl:-order-6",
        "-7": "xl:-order-7",
        "-8": "xl:-order-8",
        "-9": "xl:-order-9",
        "-10": "xl:-order-10",
        "-11": "xl:-order-11",
        "-12": "xl:-order-12",
        first: "xl:order-first",
        last: "xl:order-last",
    },
    "2xl": {
        1: "2xl:order-1",
        2: "2xl:order-2",
        3: "2xl:order-3",
        4: "2xl:order-4",
        5: "2xl:order-5",
        6: "2xl:order-6",
        7: "2xl:order-7",
        8: "2xl:order-8",
        9: "2xl:order-9",
        10: "2xl:order-10",
        11: "2xl:order-11",
        12: "2xl:order-12",
        "-1": "2xl:-order-1",
        "-2": "2xl:-order-2",
        "-3": "2xl:-order-3",
        "-4": "2xl:-order-4",
        "-5": "2xl:-order-5",
        "-6": "2xl:-order-6",
        "-7": "2xl:-order-7",
        "-8": "2xl:-order-8",
        "-9": "2xl:-order-9",
        "-10": "2xl:-order-10",
        "-11": "2xl:-order-11",
        "-12": "2xl:-order-12",
        first: "2xl:order-first",
        last: "2xl:order-last",
    },
};

const COL_START: Record<Breakpoint, Record<StartKey, string>> = {
    "default": {
        1: "col-start-1",
        2: "col-start-2",
        3: "col-start-3",
        4: "col-start-4",
        5: "col-start-5",
        6: "col-start-6",
        7: "col-start-7",
        8: "col-start-8",
        9: "col-start-9",
        10: "col-start-10",
        11: "col-start-11",
        12: "col-start-12",
        "-1": "-col-start-1",
        "-2": "-col-start-2",
        "-3": "-col-start-3",
        "-4": "-col-start-4",
        "-5": "-col-start-5",
        "-6": "-col-start-6",
        "-7": "-col-start-7",
        "-8": "-col-start-8",
        "-9": "-col-start-9",
        "-10": "-col-start-10",
        "-11": "-col-start-11",
        "-12": "-col-start-12",
        auto: "col-start-auto",
    },
    "sm": {
        1: "sm:col-start-1",
        2: "sm:col-start-2",
        3: "sm:col-start-3",
        4: "sm:col-start-4",
        5: "sm:col-start-5",
        6: "sm:col-start-6",
        7: "sm:col-start-7",
        8: "sm:col-start-8",
        9: "sm:col-start-9",
        10: "sm:col-start-10",
        11: "sm:col-start-11",
        12: "sm:col-start-12",
        "-1": "sm:-col-start-1",
        "-2": "sm:-col-start-2",
        "-3": "sm:-col-start-3",
        "-4": "sm:-col-start-4",
        "-5": "sm:-col-start-5",
        "-6": "sm:-col-start-6",
        "-7": "sm:-col-start-7",
        "-8": "sm:-col-start-8",
        "-9": "sm:-col-start-9",
        "-10": "sm:-col-start-10",
        "-11": "sm:-col-start-11",
        "-12": "sm:-col-start-12",
        auto: "sm:col-start-auto",
    },
    "md": {
        1: "md:col-start-1",
        2: "md:col-start-2",
        3: "md:col-start-3",
        4: "md:col-start-4",
        5: "md:col-start-5",
        6: "md:col-start-6",
        7: "md:col-start-7",
        8: "md:col-start-8",
        9: "md:col-start-9",
        10: "md:col-start-10",
        11: "md:col-start-11",
        12: "md:col-start-12",
        "-1": "md:-col-start-1",
        "-2": "md:-col-start-2",
        "-3": "md:-col-start-3",
        "-4": "md:-col-start-4",
        "-5": "md:-col-start-5",
        "-6": "md:-col-start-6",
        "-7": "md:-col-start-7",
        "-8": "md:-col-start-8",
        "-9": "md:-col-start-9",
        "-10": "md:-col-start-10",
        "-11": "md:-col-start-11",
        "-12": "md:-col-start-12",
        auto: "md:col-start-auto",
    },
    "lg": {
        1: "lg:col-start-1",
        2: "lg:col-start-2",
        3: "lg:col-start-3",
        4: "lg:col-start-4",
        5: "lg:col-start-5",
        6: "lg:col-start-6",
        7: "lg:col-start-7",
        8: "lg:col-start-8",
        9: "lg:col-start-9",
        10: "lg:col-start-10",
        11: "lg:col-start-11",
        12: "lg:col-start-12",
        "-1": "lg:-col-start-1",
        "-2": "lg:-col-start-2",
        "-3": "lg:-col-start-3",
        "-4": "lg:-col-start-4",
        "-5": "lg:-col-start-5",
        "-6": "lg:-col-start-6",
        "-7": "lg:-col-start-7",
        "-8": "lg:-col-start-8",
        "-9": "lg:-col-start-9",
        "-10": "lg:-col-start-10",
        "-11": "lg:-col-start-11",
        "-12": "lg:-col-start-12",
        auto: "lg:col-start-auto",
    },
    "xl": {
        1: "xl:col-start-1",
        2: "xl:col-start-2",
        3: "xl:col-start-3",
        4: "xl:col-start-4",
        5: "xl:col-start-5",
        6: "xl:col-start-6",
        7: "xl:col-start-7",
        8: "xl:col-start-8",
        9: "xl:col-start-9",
        10: "xl:col-start-10",
        11: "xl:col-start-11",
        12: "xl:col-start-12",
        "-1": "xl:-col-start-1",
        "-2": "xl:-col-start-2",
        "-3": "xl:-col-start-3",
        "-4": "xl:-col-start-4",
        "-5": "xl:-col-start-5",
        "-6": "xl:-col-start-6",
        "-7": "xl:-col-start-7",
        "-8": "xl:-col-start-8",
        "-9": "xl:-col-start-9",
        "-10": "xl:-col-start-10",
        "-11": "xl:-col-start-11",
        "-12": "xl:-col-start-12",
        auto: "xl:col-start-auto",
    },
    "2xl": {
        1: "2xl:col-start-1",
        2: "2xl:col-start-2",
        3: "2xl:col-start-3",
        4: "2xl:col-start-4",
        5: "2xl:col-start-5",
        6: "2xl:col-start-6",
        7: "2xl:col-start-7",
        8: "2xl:col-start-8",
        9: "2xl:col-start-9",
        10: "2xl:col-start-10",
        11: "2xl:col-start-11",
        12: "2xl:col-start-12",
        "-1": "2xl:-col-start-1",
        "-2": "2xl:-col-start-2",
        "-3": "2xl:-col-start-3",
        "-4": "2xl:-col-start-4",
        "-5": "2xl:-col-start-5",
        "-6": "2xl:-col-start-6",
        "-7": "2xl:-col-start-7",
        "-8": "2xl:-col-start-8",
        "-9": "2xl:-col-start-9",
        "-10": "2xl:-col-start-10",
        "-11": "2xl:-col-start-11",
        "-12": "2xl:-col-start-12",
        auto: "2xl:col-start-auto",
    },
};

const FLEX_FROM: Record<Breakpoint, string> = {
    "default": "flex-row",
    "sm": "flex-col sm:flex-row",
    "md": "flex-col md:flex-row",
    "lg": "flex-col lg:flex-row",
    "xl": "flex-col xl:flex-row",
    "2xl": "flex-col 2xl:flex-row",
};

/**
 * The table layout Split's reflow table (ADR-0034 L1). The same bounded
 * breakpoint vocabulary FLEX_FROM rides, with the gap and cross-axis treatment
 * folded in per tier, because a Split changes all three at its breakpoint:
 * stacked and loosely spaced below it, a centred row from it. That is exactly
 * what v5's split.css does across its own five tiers.
 *
 * One contiguous literal per tier rather than an array of tokens: Tailwind does
 * not run at build time here, so the host's scan of the built dist has to find
 * these strings verbatim (the same constraint headerContentClass records).
 */
const SPLIT_FROM: Record<Breakpoint, string> = {
    "default": "flex-row items-center gap-3",
    "sm": "flex-col gap-2 sm:flex-row sm:items-center sm:gap-3",
    "md": "flex-col gap-2 md:flex-row md:items-center md:gap-3",
    "lg": "flex-col gap-2 lg:flex-row lg:items-center lg:gap-3",
    "xl": "flex-col gap-2 xl:flex-row xl:items-center xl:gap-3",
    "2xl": "flex-col gap-2 2xl:flex-row 2xl:items-center 2xl:gap-3",
};

/**
 * The table layout Stack's three rhythm tiers (ADR-0034 L1), matching v5's
 * fi-gap-sm / fi-gap-md / fi-gap-lg. v5 reaches these with space-y-*; gap-* is
 * the same resolved spacing on a flex column and does not depend on child
 * ordering, so a stack whose first child is conditionally absent still spaces
 * correctly.
 */
const STACK_SPACE: Record<number, string> = {
    1: "gap-1",
    2: "gap-2",
    3: "gap-3",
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

const FLEX_ALIGN: Record<string, string> = {
    start: "justify-start",
    center: "justify-center",
    end: "justify-end",
    between: "justify-between",
};

const FLEX_VERTICAL_ALIGN: Record<string, string> = {
    start: "items-start",
    center: "items-center",
    end: "items-end",
};

/** The classes a growable flex child's wrapper carries. */
const FLEX_GROW = ["w-full", "flex-1"];

/**
 * Maps a wire `columnOrder` value to order classes. Meaningful on a flex item
 * as well as a grid one, because the CSS order property applies to both, so
 * this is the one span-family prop the flex adapter also emits.
 */
export function columnOrderClasses(order: unknown): string[] {
    return signedClasses(order, "columnOrder", COL_ORDER);
}

/**
 * Maps a wire `columnStart` value to grid-column-start classes. Grid-only: a
 * flex item has no grid line to start on, so the flex adapter ignores it.
 */
export function columnStartClasses(start: unknown): string[] {
    return signedClasses(start, "columnStart", COL_START);
}

/**
 * The shared lookup for the two no-implicit-base props. A bare value is the
 * lg-up shorthand and emits that row alone; an object maps breakpoints, in the
 * order the wire lists them (already mobile-first from the builder).
 */
function signedClasses(value: unknown, prop: string, table: Record<Breakpoint, Record<never, string>>): string[] {
    const lookup = table as unknown as Record<Breakpoint, Record<string, string | undefined>>;

    if (value === undefined || value === null) {
        return [];
    }

    if (typeof value === "number" || typeof value === "string") {
        const mapped = lookup.lg[String(value)];

        if (mapped === undefined) {
            warnIgnored(prop, value);

            return [];
        }

        return [mapped];
    }

    if (typeof value === "object" && !Array.isArray(value)) {
        const classes: string[] = [];

        for (const [breakpoint, entry] of Object.entries(value)) {
            const mapped = isBreakpoint(breakpoint) && (typeof entry === "number" || typeof entry === "string")
                ? lookup[breakpoint][String(entry)]
                : undefined;

            if (mapped === undefined) {
                warnIgnored(prop, { [breakpoint]: entry });
                continue;
            }

            classes.push(mapped);
        }

        return classes;
    }

    warnIgnored(prop, value);

    return [];
}

/**
 * The flex container's own classes: horizontal at every width unless `from`
 * names the breakpoint it becomes horizontal at, with the two bounded alignment
 * vocabularies. Vertical alignment defaults to start, the useful default for
 * panels of unequal height.
 */
/**
 * The PINNED treatment (ADR-0082), applied while a sticky row is out of its own
 * place and held at the bottom of the viewport.
 *
 * `position: fixed` rather than `position: sticky`, and the choice is a
 * MEASUREMENT rather than a preference. `sticky` was tried first, on the
 * reasoning that the browser already does what v5's two observers are written
 * to reproduce; measured in the playground, the row scrolled clean out of view
 * (painted top -671 after an 800px scroll). A sticky element sticks within its
 * PARENT's box, and a row inside a flex-column page whose children each size to
 * their own content has no range to stick through, so the property engages
 * never. v5 uses fixed for exactly this reason, and so does this.
 *
 * The background and the padding are not decoration: a pinned row with a
 * transparent background lets the content it is holding still read through it,
 * which is worse than not pinning it at all.
 */
const FLEX_PINNED = ["fixed", "bottom-0", "z-10", "bg-background", "py-2", "shadow-lg"];

export function flexClasses(from: unknown, align: unknown, verticalAlignment: unknown, sticky?: unknown): string[] {
    const classes = ["flex", "gap-4"];

    if (from === undefined || from === null) {
        classes.push(FLEX_FROM.default);
    } else if (typeof from === "string" && isBreakpoint(from)) {
        classes.push(FLEX_FROM[from]);
    } else {
        warnIgnored("from", from);
        classes.push(FLEX_FROM.default);
    }

    classes.push(pickAlignment(align, "align", FLEX_ALIGN));
    classes.push(pickAlignment(verticalAlignment, "verticalAlignment", FLEX_VERTICAL_ALIGN));

    if (sticky === true) {
        classes.push(...FLEX_PINNED);
    }

    return classes;
}

function pickAlignment(value: unknown, prop: string, table: Record<string, string>): string {
    if (value === undefined || value === null) {
        return table.start as string;
    }

    const mapped = typeof value === "string" ? table[value] : undefined;

    if (mapped === undefined) {
        warnIgnored(prop, value);

        return table.start as string;
    }

    return mapped;
}

/**
 * The classes a flex child's wrapper carries. Growing is the wire default, so
 * only an explicit `grow: false` produces a non-growing wrapper. A child's
 * columnOrder rides along, since order applies to flex items.
 */
export function flexItemClasses(grow: unknown, order: unknown): string[] {
    const classes = grow === false ? [] : [...FLEX_GROW];

    return [...classes, ...columnOrderClasses(order)];
}

/**
 * A table layout Split container's own classes (ADR-0034 L1): a flex row that
 * stacks below its `from` breakpoint. An absent `from` means horizontal at
 * every width, which is both the unset default and what the "default"
 * breakpoint spells on the server.
 */
export function splitClasses(from: unknown): string[] {
    if (from === undefined || from === null) {
        return ["flex", SPLIT_FROM.default];
    }

    if (typeof from === "string" && isBreakpoint(from)) {
        return ["flex", SPLIT_FROM[from]];
    }

    warnIgnored("from", from);

    return ["flex", SPLIT_FROM.default];
}

/**
 * A table layout Stack container's own classes (ADR-0034 L1): a flex column
 * with a bounded rhythm tier and a cross-axis alignment drawn from the same
 * table the Flex node's verticalAlignment already uses.
 */
export function stackClasses(align: unknown, space: unknown): string[] {
    const classes = ["flex", "flex-col", pickAlignment(align, "align", FLEX_VERTICAL_ALIGN)];

    if (space === undefined || space === null) {
        return classes;
    }

    const tier = typeof space === "number" ? STACK_SPACE[space] : undefined;

    if (tier === undefined) {
        warnIgnored("space", space);

        return classes;
    }

    return [...classes, tier];
}

/**
 * A table layout Panel container's box (ADR-0034 L1). v5 paints
 * `bg-gray-50 ring-gray-950/5` in light and `bg-white/5 ring-white/10` in dark;
 * these are the Oriel token equivalents, so the box follows the host's theme
 * (ADR-0010) instead of pinning two literal greys that would ignore it.
 */
export function panelClasses(): string[] {
    return ["rounded-lg bg-muted/40 p-4 ring-1 ring-border ring-inset"];
}

/**
 * The node types that render no box at all, so a layout container must not wrap
 * one in a grid or flex item (ADR-0049).
 *
 * `hidden` is the whole list today: its root element is an `<input type="hidden">`,
 * which the UA stylesheet paints `display: none !important`, so it takes no track
 * and adds no gap wherever it lands directly. An ITEM WRAPPER around it would,
 * though, because the wrapper is the grid item and nothing inside it can undo
 * that, which is exactly how a hidden field between two visible ones would paint
 * a blank cell.
 *
 * A type test rather than a registry flag: the containers already read their
 * children's own wire nodes to place them (a span belongs to the item, not to the
 * child's root), and this is the same kind of question about the same node. A
 * host-registered field that renders nothing would need its own answer, which is
 * a decision for the day one exists rather than a public flag invented now.
 */
export function rendersNoBox(type: string): boolean {
    return type === "hidden";
}
