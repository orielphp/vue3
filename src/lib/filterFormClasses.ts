/*
 * The nine filtersLayout placements as pure lookups, so OrielTable.vue and OrielTableToolbar.vue
 * read the same answer for the trigger, the open/closed gate and the default column count.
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

/** The wire's filtersLayout; an absent or unknown value falls back to dropdown, Filament's default. */
export function resolveFiltersLayout(value: string | undefined): FiltersLayout {
    return value !== undefined && KNOWN_LAYOUTS.includes(value) ? (value as FiltersLayout) : "dropdown";
}

// v5's $hasFiltersTrigger = $hasFiltersDialog || $hasFiltersBeforeContent ||
// $hasFiltersAfterContent. Dialog covers Dropdown and Modal, which share the toolbar trigger.
// Deliberate divergence: v5 also draws the button for the plain before and after-content layouts,
// where the form is always visible and a click toggles nothing, so those two draw none here. The
// collapsible variants keep it, since there it is the only control that opens the block.
const TRIGGER_LAYOUTS: readonly FiltersLayout[] = [
    "dropdown",
    "modal",
    "before-content-collapsible",
    "after-content-collapsible",
];

export function filtersHasTrigger(layout: FiltersLayout): boolean {
    return TRIGGER_LAYOUTS.includes(layout);
}

// Only these two collapsible variants toggle their block through the toolbar trigger;
// above-content-collapsible renders its own inline toggle, as in v5.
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
 * Whether this layout's content is gated behind an open/closed boolean: the two overlays (open
 * state is mount state) and the three collapsible variants. Drives OrielTable.vue's
 * seed-on-visible watcher for the pending-filters buffer.
 */
export function filtersVisibility(layout: FiltersLayout, open: boolean): boolean {
    return filtersOpensOverlay(layout) || filtersIsCollapsible(layout) ? open : true;
}

// Filament's filtersFormColumns() default: a responsive grid for the three inline layouts, 1 for
// every other layout.
const GRID_DEFAULT_LAYOUTS: readonly FiltersLayout[] = ["above-content", "above-content-collapsible", "below-content"];
const GRID_DEFAULT_COLUMNS: Record<string, number> = { sm: 2, lg: 3, xl: 4, "2xl": 5 };

/**
 * The resolved filtersFormColumns: an author's setting wins over the per-layout default. Passed to
 * OrielTableFilters's `columns` prop.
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

// The Width tokens filtersFormWidth carries: sm to 6xl. The core refuses xs, 7xl and screen at
// construction. Every string matches OrielModal.vue's private WIDTHS map for the tokens both
// carry.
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
 * before-content and after-content are unbounded when filtersFormWidth is absent: the core never
 * sends it for the always-visible layouts, and for the bounded ones an absent width means the
 * author asked for no bound.
 */
export function filtersBlockWidthClass(width: string | undefined): string | undefined {
    return width !== undefined ? BLOCK_WIDTHS[width] : undefined;
}

// The dropdown's popover, bounded and scrolling inside the space reka publishes. Unset keeps
// w-72; a declared width takes the screen up to that bound, as an action group's dropdownWidth()
// does. Spelled in full so the host's Tailwind scan finds each literal in `dist`.
const DROPDOWN_DEFAULT = "max-h-[var(--reka-popover-content-available-height)] w-72 overflow-y-auto";

const DROPDOWN_WIDTHS: Record<string, string> = {
    sm: "max-h-[var(--reka-popover-content-available-height)] w-screen max-w-sm overflow-y-auto",
    md: "max-h-[var(--reka-popover-content-available-height)] w-screen max-w-md overflow-y-auto",
    lg: "max-h-[var(--reka-popover-content-available-height)] w-screen max-w-lg overflow-y-auto",
    xl: "max-h-[var(--reka-popover-content-available-height)] w-screen max-w-xl overflow-y-auto",
    "2xl": "max-h-[var(--reka-popover-content-available-height)] w-screen max-w-2xl overflow-y-auto",
    "3xl": "max-h-[var(--reka-popover-content-available-height)] w-screen max-w-3xl overflow-y-auto",
    "4xl": "max-h-[var(--reka-popover-content-available-height)] w-screen max-w-4xl overflow-y-auto",
    "5xl": "max-h-[var(--reka-popover-content-available-height)] w-screen max-w-5xl overflow-y-auto",
    "6xl": "max-h-[var(--reka-popover-content-available-height)] w-screen max-w-6xl overflow-y-auto",
};

/** The Dropdown layout's popover classes, which filtersFormWidth() bounds as v5's dropdown does. */
export function filtersDropdownClass(width: string | undefined): string {
    return (width !== undefined ? DROPDOWN_WIDTHS[width] : undefined) ?? DROPDOWN_DEFAULT;
}

/**
 * The filters modal's dialog. An unbounded dialog is a defect, so an unset width falls back to
 * OrielModal's own `sm:max-w-lg` rather than the vendored DialogContent's narrower `sm:max-w-sm`.
 */
export function filtersModalWidthClass(width: string | undefined): string {
    return (width !== undefined ? MODAL_WIDTHS[width] : undefined) ?? "sm:max-w-lg";
}
