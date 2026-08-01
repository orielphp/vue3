/*
 * ADR-0051 D2: the nine filtersLayout placements, as pure, mount-free
 * functions. Every one of these is a plain lookup over a bounded vocabulary,
 * so OrielTable.vue and OrielTableToolbar.vue both read the SAME answer for
 * "does this layout have a toolbar trigger", "is its content gated behind an
 * open/closed state", and "what is its default column count", rather than
 * three copies of the same nine-way switch drifting apart.
 */

export type FiltersLayout =
    | "dropdown"
    | "modal"
    | "above-content"
    | "above-content-collapsible"
    | "below-content"
    | "before-content"
    | "before-content-collapsible"
    | "after-content"
    | "after-content-collapsible";

const KNOWN_LAYOUTS: readonly string[] = [
    "dropdown",
    "modal",
    "above-content",
    "above-content-collapsible",
    "below-content",
    "before-content",
    "before-content-collapsible",
    "after-content",
    "after-content-collapsible",
];

/**
 * The wire's filtersLayout, tolerant of an absent or out-of-vocabulary value
 * (ADR-0002): both fall back to dropdown, Filament's own default
 * (HasFilters.php:329-332) and the layout every table shipped before this
 * ADR already renders.
 */
export function resolveFiltersLayout(value: string | undefined): FiltersLayout {
    return value !== undefined && KNOWN_LAYOUTS.includes(value) ? (value as FiltersLayout) : "dropdown";
}

// v5's own $hasFiltersTrigger = $hasFiltersDialog || $hasFiltersBeforeContent
// || $hasFiltersAfterContent (index.blade.php). Dialog covers both Dropdown
// and Modal, which share the one toolbar trigger.
const TRIGGER_LAYOUTS: readonly FiltersLayout[] = [
    "dropdown",
    "modal",
    "before-content",
    "before-content-collapsible",
    "after-content",
    "after-content-collapsible",
];

export function filtersHasTrigger(layout: FiltersLayout): boolean {
    return TRIGGER_LAYOUTS.includes(layout);
}

// Only these two collapsible variants toggle their block through the toolbar
// trigger; above-content-collapsible renders its own inline toggle instead
// (v5's index.blade.php: the *Collapsible variants add their own inline
// toggle badge rather than a toolbar trigger, except before/after content's
// pair, which is what makes the trigger family above a strict superset of
// "has a click-to-toggle trigger").
const TRIGGER_TOGGLES_BLOCK: readonly FiltersLayout[] = ["before-content-collapsible", "after-content-collapsible"];

export function filtersTriggerTogglesBlock(layout: FiltersLayout): boolean {
    return TRIGGER_TOGGLES_BLOCK.includes(layout);
}

const OPENS_OVERLAY: readonly FiltersLayout[] = ["dropdown", "modal"];

export function filtersOpensOverlay(layout: FiltersLayout): boolean {
    return OPENS_OVERLAY.includes(layout);
}

const COLLAPSIBLE_LAYOUTS: readonly FiltersLayout[] = [
    "above-content-collapsible",
    "before-content-collapsible",
    "after-content-collapsible",
];

export function filtersIsCollapsible(layout: FiltersLayout): boolean {
    return COLLAPSIBLE_LAYOUTS.includes(layout);
}

/**
 * Whether this layout's content is gated behind an open/closed boolean at
 * all: the two overlays (open state IS mount state) and the three
 * collapsible variants. Every other layout's content is unconditionally
 * visible, which is also the query this drives: OrielTable.vue's own
 * seed-on-visible watcher for the shared pending-filters buffer.
 */
export function filtersVisibility(layout: FiltersLayout, open: boolean): boolean {
    return filtersOpensOverlay(layout) || filtersIsCollapsible(layout) ? open : true;
}

// Filament's own filtersFormColumns() default (HasFilters.php:301-312):
// the responsive grid for the three layouts that render inline alongside the
// header or below the pagination, 1 (a vertical stack) for every other
// layout, dropdown and modal included.
const GRID_DEFAULT_LAYOUTS: readonly FiltersLayout[] = ["above-content", "above-content-collapsible", "below-content"];
const GRID_DEFAULT_COLUMNS: Record<string, number> = { sm: 2, lg: 3, xl: 4, "2xl": 5 };

/**
 * The resolved filtersFormColumns value an author's own setting always wins
 * over the per-layout default derived above; passed straight through to
 * OrielTableFilters's own `columns` prop, which turns it into
 * `gridColumnsClasses` classes on its internal grid wrapper.
 */
export function resolveFiltersFormColumns(
    layout: FiltersLayout,
    columns: number | Record<string, number> | undefined,
): number | Record<string, number> {
    if (columns !== undefined) {
        return columns;
    }

    return GRID_DEFAULT_LAYOUTS.includes(layout) ? GRID_DEFAULT_COLUMNS : 1;
}

// The Filament Width tokens filtersFormWidth actually carries: sm..6xl. Core
// refuses xs/7xl/screen (and Hidden layouts altogether) at construction, so
// this table never needs to hold them (ADR-0051 D2). These are the same
// literal strings OrielModal.vue's own WIDTHS map already established for the
// Filament Width enum (ADR-0018 D4); that map is private to OrielModal.vue
// (module-scope, unexported) and that file sits outside this change's
// ownership, so this is a second table rather than a shared import — but
// every string for every token the two tables both carry is identical.
const BLOCK_WIDTHS: Record<string, string> = {
    sm: "max-w-sm",
    md: "max-w-md",
    lg: "max-w-lg",
    xl: "max-w-xl",
    "2xl": "max-w-2xl",
    "3xl": "max-w-3xl",
    "4xl": "max-w-4xl",
    "5xl": "max-w-5xl",
    "6xl": "max-w-6xl",
};

const MODAL_WIDTHS: Record<string, string> = {
    sm: "sm:max-w-sm",
    md: "sm:max-w-md",
    lg: "sm:max-w-lg",
    xl: "sm:max-w-xl",
    "2xl": "sm:max-w-2xl",
    "3xl": "sm:max-w-3xl",
    "4xl": "sm:max-w-4xl",
    "5xl": "sm:max-w-5xl",
    "6xl": "sm:max-w-6xl",
};

/**
 * before-content/after-content are unbounded (no max-width class at all)
 * when filtersFormWidth is absent, rather than falling back to a synthetic
 * default: core never sends the prop at all for the three always-visible
 * layouts (ADR-0051 D2), and for the width-bounded ones an absent width is a
 * legitimate "the author didn't ask to bound this" rather than a value this
 * renderer should invent.
 */
export function filtersBlockWidthClass(width: string | undefined): string | undefined {
    return width !== undefined ? BLOCK_WIDTHS[width] : undefined;
}

/**
 * The filters modal's own dialog. Unlike the block placements, an unset
 * width still needs SOME bound (an unbounded dialog is a real defect, not a
 * neutral default), so this falls back to the same `sm:max-w-lg` OrielModal
 * itself falls back to absent an author width, rather than leaving the
 * vendored DialogContent's own narrower `sm:max-w-sm` default in place.
 */
export function filtersModalWidthClass(width: string | undefined): string {
    return (width !== undefined ? MODAL_WIDTHS[width] : undefined) ?? "sm:max-w-lg";
}
