import { computed, onMounted, ref, watch } from "vue";
import {
    filterActiveCount,
    filterFields,
    isFilterActive,
    type FilterFields,
    type TableFilterState,
    type TableSavedViews,
    type TableSearchState,
} from "@/composables/orielTableState";
import { filtersBlockWidthClass, filtersVisibility, resolveFiltersFormColumns, resolveFiltersLayout } from "@/lib/filterFormClasses";
import type { TableTranslations } from "@/lib/tableTranslations";
import { isDev } from "@/protocol";

/** What the table's filters and saved-view shortcuts read from its props. */
export interface TableFilterBufferProps {
    filters?: TableFilterState[];
    search?: TableSearchState;
    columnSearches?: Record<string, string>;
    savedViews?: TableSavedViews;
    filtersLayout?: string;
    filtersFormColumns?: number | Record<string, number>;
    filtersFormWidth?: string;
    filtersResetPosition?: string;
    liveFilters?: boolean;
}

/** The table state's handlers the filters call, and the table's translator. */
export interface TableFilterBufferActions {
    applyView: (key: string) => void;
    setFilter: (name: string, fields: FilterFields) => void;
    applyFilters: (pending: Record<string, FilterFields>) => void;
    resetFilters: () => void;
    tr: (key: keyof TableTranslations, fallback: string) => string;
}

/**
 * The table's filter counts, layout and open state, the shared pending-filters buffer with its
 * apply and reset, and the saved-view shortcuts. Called where this code stood, since it registers
 * two mount hooks and two immediate watches.
 */
export function useOrielTableFilterBuffer(props: TableFilterBufferProps, actions: TableFilterBufferActions) {
    const filters = computed<TableFilterState[]>(() => props.filters ?? []);
    // Counts active filters, not active values: a multiple() filter with three values contributes one.
    const appliedFilterCount = computed(() => filters.value.filter(isFilterActive).length);
    // The trigger's badge sums each filter's own count, as v5 does, so it agrees with the chips the
    // server wrote.
    const activeFilterCount = computed(() => filters.value.filter((filter) => filter.placement === undefined).reduce((total, filter) => total + filterActiveCount(filter), 0));

    // A no-results state, distinct from the true empty state: a search or filter is active and matched
    // nothing, and it offers a reset.
    const isFiltered = computed(
        () =>
            (props.search?.value ?? "") !== "" ||
            appliedFilterCount.value > 0 ||
            Object.values(props.columnSearches ?? {}).some((term) => term !== ""),
    );

    // The filter types every mounter of the shared filter-form body tolerates: the untyped select
    // (single or multiple), the ternary and base shapes, and the query builder. A schema-carrying
    // filter keeps its type, so it needs no entry. An unknown type is dev-warned and skipped. This
    // allowlist is the deliberate gate in front of types this renderer has never heard of: a query
    // builder renders because the renderer knows one, not because it arrived carrying a schema.
    const KNOWN_FILTER_TYPES = [undefined, "ternary", "base", "query-builder"];
    const supportedFilters = computed(() => filters.value.filter((filter) => KNOWN_FILTER_TYPES.includes(filter.type)));
    // The views drawn as shortcuts. A plain click applies through the state visit, as the picker does;
    // the href carries the same address, so a modified click opens it in a new tab.
    const shortcutViews = computed(() => (props.savedViews?.items ?? []).filter((view) => view.shortcut === true));

    // The address reads the live URL, which a server render does not have, so the links take it once
    // mounted and a hydrating page never disagrees with its server markup.
    const shortcutsMounted = ref(false);

    onMounted(() => {
        shortcutsMounted.value = true;
    });

    function onShortcutClick(event: MouseEvent, key: string): void {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
            return;
        }

        event.preventDefault();
        actions.applyView(key);
    }

    // A placed filter is drawn in its region rather than the layout, so the layout and its trigger
    // take only the rest.
    const panelFilters = computed(() => supportedFilters.value.filter((filter) => filter.placement === undefined));

    function placedFilters(region: string): TableFilterState[] {
        return supportedFilters.value.filter((filter) => filter.placement === region);
    }


    onMounted(() => {
        if (!isDev()) {
            return;
        }

        for (const filter of filters.value) {
            if (!KNOWN_FILTER_TYPES.includes(filter.type)) {
                console.warn(`[oriel] Ignoring an unknown filter type "${filter.type}" on the filter "${filter.name}".`);
            }
        }
    });

    // The nine filter placements, resolved to a concrete layout (dropdown when absent, as in v5).
    const filtersLayout = computed(() => resolveFiltersLayout(props.filtersLayout));

    // One boolean serves both overlays (popover or dialog open) and the three collapsible variants
    // (block shown or hidden), since exactly one placement is active per render.
    const filtersOpen = ref(false);

    function setFiltersOpen(open: boolean): void {
        filtersOpen.value = open;
    }

    // Whether this layout's content is visible at all; filtersVisibility folds in which layouts gate
    // their content behind filtersOpen and which render it unconditionally.
    const filtersVisible = computed(() => filtersVisibility(filtersLayout.value, filtersOpen.value));

    // The shared pending-filters buffer: every control writes its verdict here as a field map keyed by
    // v5's field names. Deferred mode applies the whole buffer on Apply; live mode navigates per
    // change. It lives here because several placements read and write it from outside the toolbar.
    const pendingFilters = ref<Record<string, FilterFields>>({});

    function seedPendingFilters(filters: TableFilterState[]): void {
        const pending: Record<string, FilterFields> = { ...pendingFilters.value };

        for (const filter of filters) {
            pending[filter.name] = filterFields(filter);
        }

        pendingFilters.value = pending;
    }

    // Reseeds the layout's filters from the applied wire state whenever its content becomes
    // visible: an overlay opening, a collapsible block expanding, or once on mount for the
    // always-visible layouts. The placed filters are always drawn, so they reseed whenever their
    // applied state changes.
    watch(filtersVisible, (visible) => {
        if (visible) {
            seedPendingFilters(panelFilters.value);
        }
    }, { immediate: true });

    // Keyed on the applied values, so a re-render that leaves them alone (a poll, another region's
    // reload) keeps what the reader has staged.
    watch(
        () => JSON.stringify(supportedFilters.value.filter((filter) => filter.placement !== undefined).map((filter) => [filter.name, filterFields(filter)])),
        () => seedPendingFilters(supportedFilters.value.filter((filter) => filter.placement !== undefined)),
        { immediate: true },
    );

    // Rewrites one filter's whole field map, never merging, as the state composable replaces a
    // filter's whole query-string subtree, and applies it at once under live filters.
    //
    // Mutates the key in place rather than replacing pendingFilters: OrielTableFilters holds the same
    // reactive object by reference in its `pending` prop, and a wholesale replace would reach it only
    // on the next batched render, so two quick toggles of a checkbox group would read a stale prop and
    // lose the first. An in-place write is visible to the next read immediately.
    function setPendingFilter(name: string, fields: FilterFields): void {
        pendingFilters.value[name] = fields;

        if (props.liveFilters === true) {
            actions.setFilter(name, fields);
        }
    }

    // Applies the buffer and closes the popover or dialog for the two overlay placements only; an
    // always-visible or collapsible block has no close-on-apply in v5 either.
    function onApplyFilters(): void {
        actions.applyFilters({ ...pendingFilters.value });

        if (filtersLayout.value === "dropdown" || filtersLayout.value === "modal") {
            filtersOpen.value = false;
        }
    }

    // The filter form's Reset clears search and filters together at once; the local buffer clears with
    // it so an open or always-visible form reflects the reset immediately.
    function onResetFiltersBuffer(): void {
        pendingFilters.value = Object.fromEntries(supportedFilters.value.map((filter) => [filter.name, {}]));
        actions.resetFilters();
    }

    const resolvedFiltersFormColumns = computed(() => resolveFiltersFormColumns(filtersLayout.value, props.filtersFormColumns));

    // The props every direct OrielTableFilters mount here shares; the toolbar builds its own for the
    // dropdown and modal pair.
    const filtersFormProps = computed(() => ({
        filters: panelFilters.value,
        pending: pendingFilters.value,
        setPending: setPendingFilter,
        liveFilters: props.liveFilters === true,
        appliedFilterCount: appliedFilterCount.value,
        onApply: onApplyFilters,
        onReset: onResetFiltersBuffer,
        tr: actions.tr,
        columns: resolvedFiltersFormColumns.value,
        resetPosition: props.filtersResetPosition,
    }));

    function placedFiltersProps(region: string) {
        return { ...filtersFormProps.value, filters: placedFilters(region), inline: true };
    }

    // The before-content and after-content width bound; no class when filtersFormWidth is absent.
    const filtersBlockWidth = computed(() => filtersBlockWidthClass(props.filtersFormWidth));

    return {
        filters,
        appliedFilterCount,
        activeFilterCount,
        isFiltered,
        shortcutViews,
        shortcutsMounted,
        onShortcutClick,
        panelFilters,
        placedFilters,
        filtersLayout,
        filtersOpen,
        setFiltersOpen,
        filtersVisible,
        pendingFilters,
        setPendingFilter,
        onApplyFilters,
        onResetFiltersBuffer,
        resolvedFiltersFormColumns,
        filtersFormProps,
        placedFiltersProps,
        filtersBlockWidth,
    };
}
