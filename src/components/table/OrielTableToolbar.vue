<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type {
    FilterFields,
    TableFilterState,
    TableGroupOption,
    TableGroupState,
    TableSavedViews,
    TableSearchState,
} from "@/composables/orielTableState";
import {
    filtersHasTrigger,
    filtersModalWidthClass,
    filtersTriggerTogglesBlock,
    type FiltersLayout,
} from "@/lib/filterFormClasses";
import { nodeHasBulkAction } from "@/lib/bulkActions";
import { resolveIcon } from "@/lib/iconRegistry";
import type { SelectionPayload } from "@/composables/orielSelection";
import type { TableTr } from "@/lib/tableTranslations";
import { isDev, type OrielNode } from "@/protocol";
import OrielAction from "@/components/OrielAction.vue";
import OrielBulkAction from "./OrielBulkAction.vue";
import OrielColumnManager from "./OrielColumnManager.vue";
import OrielTableSavedViews from "./OrielTableSavedViews.vue";
import OrielTableGroupControl from "./OrielTableGroupControl.vue";
import OrielTableBulkActionsMenu from "./OrielTableBulkActionsMenu.vue";
import OrielTableFilters from "./OrielTableFilters.vue";

// The search and filter wire state, the active-filter count, the composable
// mutators the toolbar drives, the parent's string resolver, and the toolbar
// actions plus the live selection the bulk menu acts on (ADR-0019, ADR-0020).
//
// `filters` arrives ALREADY filtered to the types this host tolerates
// (OrielTable.vue's own KNOWN_FILTER_TYPES pass): which filter types a mounter
// supports is a decision every mounter shares, not something the shared
// OrielTableFilters body owns (its own doc comment), and OrielTable.vue is now
// the one place that decision is made, since it is also the one place that
// mounts a form outside this toolbar entirely (the seven block placements,
// ADR-0051 D2).
//
// The pending-filters buffer (`pendingFilters`/`setPendingFilter`) and the
// open/closed toggle (`filtersOpen`/`setFiltersOpen`) are OWNED by
// OrielTable.vue rather than this toolbar, for the same reason: three of the
// nine placements read and write that buffer from OUTSIDE this component's
// template entirely, so the buffer cannot live only where the dropdown's
// popover used to keep it.
const props = defineProps<{
    search?: TableSearchState;
    filters: TableFilterState[];
    activeFilterCount: number;
    // Applied filters, which gate the form's reset; the badge above counts
    // chips the v5 way (ADR-0097 D2), and the two differ on a chipless filter.
    appliedFilterCount: number;
    // Filters buffer in the popover/modal/block and apply on the Apply button
    // by default (ADR-0030 D5); liveFilters (deferFilters(false)) restores
    // per-change navigation and drops the Apply button.
    liveFilters: boolean;
    // The resolved layout (ADR-0051 D2); never undefined by the time it
    // reaches here — OrielTable.vue resolves the wire's optional
    // filtersLayout to a concrete FiltersLayout, dropdown included, before
    // passing it down.
    filtersLayout: FiltersLayout;
    filtersOpen: boolean;
    setFiltersOpen: (open: boolean) => void;
    pendingFilters: Record<string, FilterFields>;
    setPendingFilter: (name: string, fields: FilterFields) => void;
    onApplyFilters: () => void;
    onResetFilters: () => void;
    filtersFormColumns: number | Record<string, number>;
    filtersFormWidth?: string;
    setSearch: (term: string) => void;
    /** ADR-0082's column manager chrome, absent on a table that set none. */
    columnManagerChrome?: Record<string, unknown>;
    commitSearch: (term: string) => void;
    tr: TableTr;
    toolbarActions: OrielNode[];
    selectionCount: number;
    selectionPayload: () => SelectionPayload;
    // ADR-0040 T2: clears the selection after an action that asked to
    // (deselectRecordsAfterCompletion), owned by OrielTable's composable.
    clearSelection: () => void;
    // The column manager (ADR-0025), owned by OrielTable and threaded through to
    // the A1 right slot. Always supplied by the sole consumer (OrielTable).
    // Record reordering (ADR-0055 D5). `reorderable` is the endpoint's presence,
    // so the toggle exists exactly where the author declared one; `reorderActive`
    // is the reader's mode, which hides every selection-carrying control while it
    // is on, because a reorder is not a bulk operation on the selection.
    reorderable: boolean;
    reorderActive: boolean;
    onToggleReorder: () => void;
    // The toggle's icon per state (ADR-0071 D2's amendment). Absent unless an
    // author replaced one, so the defaults below are the renderer's own.
    reorderIcon?: string;
    filtersTriggerIcon?: string;
    filtersResetPosition?: string;
    reorderActiveIcon?: string;
    columnManagerActive: boolean;
    columnManagerColumns: { key: string; label?: string }[];
    isColumnHidden: (key: string) => boolean;
    toggleColumn: (key: string) => void;
    resetColumns: () => void;
    // Saved views (ADR-0069). Absent on every table that declared none, which is
    // what keeps the toolbar byte identical for them.
    savedViews?: TableSavedViews;
    savedViewsCanPersistColumns: boolean;
    savedViewsColumnState: () => { order: string[]; hidden: string[] };
    applyView: (key: string) => void;
    clearView: () => void;
    // Record grouping (ADR-0058 D4). The toolbar renders the control and owns
    // none of its state, exactly as it does for the column manager.
    groupOptions?: TableGroupOption[];
    groupDirectionHidden?: boolean;
    group?: TableGroupState;
    setGroup: (key: string | undefined, direction: "asc" | "desc") => void;
}>();

// The toggle's icon, and the DEFAULT PAIR IS A SWAP (ADR-0071 D2's amendment).
// Oriel drew one arrow in both states, where v5 swaps to a check while
// reordering (`Heroicon::ArrowsUpDown` / `Heroicon::Check`,
// `Table/Concerns/CanReorderRecords.php:76`, v5.7.6). The wire overrides either
// state independently, so a table that renamed only the idle icon keeps the
// default for the other.
// The filters trigger's default glyph, minimized against server-side so the
// wire carries the name only when the author moved it (ADR-0094).
const FILTERS_TRIGGER_ICON = "list-filter";

const filtersIconComponent = computed(() => resolveIcon(props.filtersTriggerIcon ?? FILTERS_TRIGGER_ICON));

const REORDER_ICON = "arrow-up-down";
const REORDER_DONE_ICON = "check";

const reorderIconComponent = computed(() =>
    resolveIcon(
        props.reorderActive
            ? (props.reorderActiveIcon ?? REORDER_DONE_ICON)
            : (props.reorderIcon ?? REORDER_ICON),
    ),
);

// The search box is seeded from the server-rendered value and resynced when the
// server returns a new one; user input navigates through the debounced setter.
const searchTerm = ref(props.search?.value ?? "");
watch(
    () => props.search?.value,
    (value) => {
        searchTerm.value = value ?? "";
    },
);

// Plain actions render always (ADR-0019 D4); bulk actions collect behind the
// "Bulk actions" menu, which the template mounts only once a selection exists
// (ADR-0020). A flat bulk action and an action group that holds bulk actions
// both feed that menu (the group renders as a labelled section, ADR-0015); an
// unknown type is tolerated rather than rendered.
// ADR-0040 S1 splits the plain actions in two. One carries the selection
// envelope (accessesSelectedRecords) and dispatches through the same path a
// bulk action does; the other is the always-visible button ADR-0019 D4 shipped.
// Both stay mounted at all times, which is what distinguishes a selection-
// carrying ACTION from a BULK ACTION: the bulk one is revealed by a selection,
// this one is merely disabled without it.
const carriesSelection = (node: OrielNode): boolean =>
    node.type === "action" && node.props?.accessesSelectedRecords === true;

const plainActions = computed(() => props.toolbarActions.filter((node) => node.type === "action" && !carriesSelection(node)));
const selectionActions = computed(() => props.toolbarActions.filter(carriesSelection));
const bulkActions = computed(() => props.toolbarActions.filter(nodeHasBulkAction));

const filtersLabel = computed(() => props.tr("filters", "Filters"));

// The four families that render a toolbar trigger at all (dropdown, modal,
// and both before/after-content variants), and the subset of those where a
// plain click TOGGLES the block elsewhere in OrielTable.vue's template rather
// than opening a popover or dialog owned by this component (ADR-0051 D2).
const hasFiltersTrigger = computed(() => props.filters.length > 0 && filtersHasTrigger(props.filtersLayout));
const triggerTogglesBlock = computed(() => filtersTriggerTogglesBlock(props.filtersLayout));
const modalWidthClass = computed(() => filtersModalWidthClass(props.filtersFormWidth));

// The props every OrielTableFilters mount here shares (dropdown's popover and
// modal's dialog); `columns` rides along even for these two so there is one
// code path rather than a special case, and resolves to grid-cols-1 (a plain
// vertical stack) for both today, since neither is in the grid-default family
// (ADR-0051 D2).
const filtersFormProps = computed(() => ({
    filters: props.filters,
    pending: props.pendingFilters,
    setPending: props.setPendingFilter,
    liveFilters: props.liveFilters,
    appliedFilterCount: props.appliedFilterCount,
    onApply: props.onApplyFilters,
    onReset: props.onResetFilters,
    tr: props.tr,
    columns: props.filtersFormColumns,
    resetPosition: props.filtersResetPosition,
}));

onMounted(() => {
    if (!isDev()) {
        return;
    }

    for (const node of props.toolbarActions) {
        if (node.type !== "action" && !nodeHasBulkAction(node)) {
            console.warn(
                `[oriel] Ignoring an unsupported toolbar action node type "${node.type}"; the toolbar renders standalone actions and bulk actions in v1.`,
            );
        }
    }
});

function onSearchInput(value: string | number): void {
    searchTerm.value = String(value);
    props.setSearch(String(value));
}

// searchOnBlur() (ADR-0082): the term commits when the input loses focus. The
// keystroke path above is already a no-op under that flag, so this is the only
// writer, and it navigates immediately rather than after a wait nobody is
// typing through. Enter commits too, because a reader who types a term and
// presses Enter has finished with the box whether or not focus moved.
function onSearchCommit(): void {
    props.commitSearch(searchTerm.value);
}

// The plain trigger button (before-content*/after-content* families): a
// toggle for the two collapsible variants, and a named, otherwise-inert
// affordance for the two non-collapsible ones, matching v5's own
// hasFiltersTrigger formula, which does not distinguish the two.
function onTriggerClick(): void {
    props.setFiltersOpen(!props.filtersOpen);
}
</script>

<template>
    <div class="flex flex-wrap items-center gap-2 pb-4">
        <!-- Bulk actions collect behind one trigger, pinned to the leading edge,
        surfacing only once a selection exists (ADR-0020, Filament placement). -->
        <OrielTableBulkActionsMenu
            v-if="props.selectionCount > 0 && bulkActions.length > 0 && !props.reorderActive"
            :nodes="bulkActions"
            :payload="props.selectionPayload"
            :count="props.selectionCount"
            :label="props.tr('bulkActions', 'Bulk actions')"
            :on-completed="props.clearSelection"
        />

        <!-- The trailing group: any plain actions, then the search box, then the
        icon-only filter trigger (ADR-0012 A1 home, restyled to Filament).
        `min-w-0` plus `flex-wrap` because a flex item defaults to
        `min-width: auto`, so without them this group holds its max-content
        width and pushes the document past the viewport: the projects toolbar
        measured a 495px scroll extent at 390px, handing that page a horizontal
        scrollbar (fixed 2026-08-10, pinned by the scroll-extent tests in
        OrielProjectsTest). `justify-end` keeps it trailing once it wraps, which
        `ml-auto` alone no longer guarantees for the wrapped rows. -->
        <div class="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2" data-slot="table-toolbar-actions">
            <OrielAction
                v-for="(node, index) in plainActions"
                :key="node.key ?? `toolbar-${index}`"
                :node="node"
            />

            <!-- ADR-0040 S1: a plain action that carries the selection. Always
            visible, disabled while nothing is selected, and dispatched through
            the same fireOrielBulkAction path a bulk action uses. -->
            <OrielBulkAction
                v-for="(node, index) in props.reorderActive ? [] : selectionActions"
                :key="node.key ?? `selection-${index}`"
                :node="node"
                :payload="props.selectionPayload"
                :count="props.selectionCount"
                disabled-when-empty
                :on-completed="props.clearSelection"
            />

            <div v-if="props.search?.enabled" data-slot="table-search" class="w-full sm:w-64">
                <Input
                    :model-value="searchTerm"
                    type="search"
                    :placeholder="props.tr('search', 'Search')"
                    :aria-label="props.tr('search', 'Search')"
                    class="w-full"
                    @update:model-value="onSearchInput"
                    @blur="onSearchCommit"
                    @keydown.enter.prevent="onSearchCommit"
                />
            </div>

            <!-- The trigger family (ADR-0051 D2): dropdown's popover and
            modal's dialog share one trigger button and open an overlay;
            before-content*/after-content* share the SAME button markup but
            toggle a block that OrielTable.vue renders elsewhere (or, for the
            two non-collapsible variants, toggle nothing at all — the button
            still renders and still names the affordance, matching v5's own
            hasFiltersTrigger formula, which does not distinguish the two). -->
            <template v-if="hasFiltersTrigger">
                <Popover v-if="props.filtersLayout === 'dropdown'" :open="props.filtersOpen" @update:open="props.setFiltersOpen">
                    <PopoverTrigger as-child>
                        <Button
                            variant="outline"
                            size="icon"
                            class="relative"
                            data-slot="table-filters-trigger"
                            :aria-label="filtersLabel"
                            :title="filtersLabel"
                        >
                            <component :is="filtersIconComponent" class="size-4" />
                            <span
                                v-if="props.activeFilterCount > 0"
                                data-slot="table-filters-count"
                                class="absolute -right-1.5 -top-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-none text-primary-foreground"
                            >
                                {{ props.activeFilterCount }}
                            </span>
                        </Button>
                    </PopoverTrigger>
                    <!-- BOUNDED, and it has to be (found by measuring, ADR-0061 V5).
                    The panel grows with the number of declared filters and had
                    `max-height: none` with `overflow-y: visible`, so a fifth filter
                    pushed the panel 69px past a 900px viewport: the last option rows
                    were painted, focusable, and unreachable, because a fixed popover
                    cannot be scrolled into view by the page. reka publishes the space
                    it actually has, so the panel takes that and scrolls inside it. -->
                    <PopoverContent
                        class="max-h-[var(--reka-popover-content-available-height)] w-72 overflow-y-auto"
                        data-slot="table-filters"
                        align="end"
                    >
                        <OrielTableFilters v-bind="filtersFormProps" />
                    </PopoverContent>
                </Popover>

                <Dialog v-else-if="props.filtersLayout === 'modal'" :open="props.filtersOpen" @update:open="props.setFiltersOpen">
                    <DialogTrigger as-child>
                        <Button
                            variant="outline"
                            size="icon"
                            class="relative"
                            data-slot="table-filters-trigger"
                            :aria-label="filtersLabel"
                            :title="filtersLabel"
                        >
                            <component :is="filtersIconComponent" class="size-4" />
                            <span
                                v-if="props.activeFilterCount > 0"
                                data-slot="table-filters-count"
                                class="absolute -right-1.5 -top-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-none text-primary-foreground"
                            >
                                {{ props.activeFilterCount }}
                            </span>
                        </Button>
                    </DialogTrigger>
                    <DialogContent data-slot="table-filters" :class="modalWidthClass">
                        <DialogHeader>
                            <DialogTitle>{{ filtersLabel }}</DialogTitle>
                            <DialogDescription class="sr-only">{{ filtersLabel }}</DialogDescription>
                        </DialogHeader>
                        <!-- v5's modal draws the form bare with Reset after
                        Apply in its footer, whatever the position says
                        (HasFilters.php:263-270); the server refuses a
                        position on this layout (ADR-0097). -->
                        <OrielTableFilters v-bind="filtersFormProps" reset-position="footer" />
                    </DialogContent>
                </Dialog>

                <Button
                    v-else
                    type="button"
                    variant="outline"
                    size="icon"
                    class="relative"
                    data-slot="table-filters-trigger"
                    :aria-label="filtersLabel"
                    :title="filtersLabel"
                    :aria-expanded="triggerTogglesBlock ? props.filtersOpen : undefined"
                    @click="onTriggerClick"
                >
                    <component :is="filtersIconComponent" class="size-4" />
                    <span
                        v-if="props.activeFilterCount > 0"
                        data-slot="table-filters-count"
                        class="absolute -right-1.5 -top-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-none text-primary-foreground"
                    >
                        {{ props.activeFilterCount }}
                    </span>
                </Button>
            </template>

            <!-- The reorder-mode toggle (ADR-0055 D5), beside the column
            manager because both are table-chrome switches rather than actions on
            the data. A real toggle button carrying aria-pressed, so the state is
            announced by the control rather than by a label that flips: v5's own
            trigger is an ordinary button whose label swaps, which says the state
            twice and disagrees with itself on the frame between. -->
            <Button
                v-if="props.reorderable"
                type="button"
                variant="outline"
                size="sm"
                data-slot="table-reorder-toggle"
                :aria-pressed="props.reorderActive"
                @click="props.onToggleReorder()"
            >
                <component :is="reorderIconComponent" v-if="reorderIconComponent" class="size-4" aria-hidden="true" />
                {{ props.reorderActive ? props.tr('reorderRecordsDone', 'Done reordering') : props.tr('reorderRecords', 'Reorder rows') }}
            </Button>

            <!-- The grouping selector (ADR-0058 D4), before the column manager
            because both are table-chrome switches and this one changes what the
            reader sees far more than a column toggle does. Hidden entirely while
            reordering, which is v5's own rule: its own
            $areGroupingSettingsVisible carries a (! $isReordering) term, and the
            server has already stopped resolving a grouping by then, so leaving
            the control up would offer a choice with no effect. -->
            <OrielTableGroupControl
                v-if="props.groupOptions !== undefined && props.groupOptions.length > 0 && !props.reorderActive"
                :options="props.groupOptions"
                :group="props.group"
                :direction-hidden="props.groupDirectionHidden"
                :set-group="props.setGroup"
                :tr="props.tr"
            />

            <!-- The saved views picker (ADR-0069) sits ahead of the column
            manager: it names WHAT the reader is looking at, where the manager
            adjusts how it is drawn, so the wider-scoped control reads first. -->
            <OrielTableSavedViews
                v-if="props.savedViews !== undefined && !props.reorderActive"
                :saved-views="props.savedViews"
                :can-persist-columns="props.savedViewsCanPersistColumns"
                :column-state="props.savedViewsColumnState"
                :apply-view="props.applyView"
                :clear-view="props.clearView"
                :tr="props.tr"
            />

            <!-- The column manager (ADR-0025) sits at the tail of the A1 right
            slot, after search and filters. -->
            <OrielColumnManager
                v-if="props.columnManagerActive"
                :columns="props.columnManagerColumns"
                :is-hidden="props.isColumnHidden"
                :toggle="props.toggleColumn"
                :reset="props.resetColumns"
                :chrome="props.columnManagerChrome"
                :tr="props.tr"
            />
        </div>
    </div>
</template>
