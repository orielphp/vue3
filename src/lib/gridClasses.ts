/* The layout class lookups. Every class below is a literal for the reason gridClassTables.ts gives. */

import { ownEntry } from "@/lib/ownEntry";
import { BREAKPOINTS, type Breakpoint, COL_ORDER, COL_SPAN, COL_START, GRID_COLS } from "@/lib/gridClassTables";

const FLEX_FROM: Record<Breakpoint, string> = {
    "default": "flex-row",
    "sm": "flex-col sm:flex-row",
    "md": "flex-col md:flex-row",
    "lg": "flex-col lg:flex-row",
    "xl": "flex-col xl:flex-row",
    "2xl": "flex-col 2xl:flex-row",
};

/**
 * The table layout Split's reflow table. A Split changes gap and cross-axis treatment at its
 * breakpoint as well as direction (stacked and loose below, a centred row from it), as v5's
 * split.css does. One contiguous literal per tier, so the host's scan of dist finds it verbatim.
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
 * The table layout Stack's three rhythm tiers, v5's fi-gap-sm/md/lg. v5 uses space-y-*; gap-*
 * resolves to the same spacing on a flex column without depending on child order, so a
 * conditionally absent first child still spaces correctly.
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
    // An out-of-vocabulary wire value warns and is ignored rather than throwing; the builder guard
    // makes this unreachable for PHP-built schemas.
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
        const mapped = ownEntry(lookup.lg, String(value));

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
                ? ownEntry(lookup[breakpoint], String(entry))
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
 * The pinned treatment, applied while a sticky row is out of its place and held at the bottom of
 * the viewport. `position: fixed`, not `sticky`, as in v5: a sticky element sticks within its
 * parent's box, and a row in a flex-column page whose children size to their content has no range
 * to stick through (measured: the row scrolled out of view). The background and padding stop the
 * content underneath reading through.
 */
const FLEX_PINNED = ["fixed", "bottom-0", "z-10", "bg-background", "py-2", "shadow-lg"];

/**
 * The flex container's own classes: horizontal at every width unless `from` names the breakpoint
 * it becomes horizontal at, with the two bounded alignment vocabularies. Vertical alignment
 * defaults to start, the useful default for panels of unequal height.
 */
export function flexClasses(from: unknown, align: unknown, verticalAlignment: unknown, sticky?: unknown, wrap?: unknown): string[] {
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

    // Core's actions row, v5's `.fi-ac`.
    if (wrap === true) {
        classes.push("flex-wrap");
    }

    return classes;
}

function pickAlignment(value: unknown, prop: string, table: Record<string, string>): string {
    if (value === undefined || value === null) {
        return table.start as string;
    }

    const mapped = typeof value === "string" ? ownEntry(table, value) : undefined;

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
 * A table layout Split container's classes: a flex row that stacks below its `from` breakpoint. An
 * absent `from` means horizontal at every width, which is also what the "default" breakpoint
 * spells.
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
 * A table layout Stack container's classes: a flex column with a bounded rhythm tier and a
 * cross-axis alignment from the Flex node's verticalAlignment table.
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
 * A table layout Panel container's box: Oriel token equivalents of v5's `bg-gray-50
 * ring-gray-950/5` (light) and `bg-white/5 ring-white/10` (dark), so the box follows the host's
 * theme.
 */
export function panelClasses(): string[] {
    return ["rounded-lg bg-muted/40 p-4 ring-1 ring-border ring-inset"];
}

/**
 * The node types that render no box, so a layout container must not wrap one in a grid or flex
 * item. `hidden` renders an `<input type="hidden">`, which takes no track, but a wrapper around it
 * would be a grid item and paint a blank cell.
 */
export function rendersNoBox(type: string): boolean {
    return type === "hidden";
}
