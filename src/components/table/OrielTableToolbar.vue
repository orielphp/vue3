<script setup lang="ts">
import { computed, onMounted } from "vue";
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
    filtersDropdownClass,
    filtersHasTrigger,
    filtersModalWidthClass,
    filtersTriggerTogglesBlock,
    type FiltersLayout,
} from "@/lib/filterFormClasses";
import { useSearchBox } from "@/composables/orielSearchBox";
import { groupMembers, nodeHasBulkAction } from "@/lib/bulkActions";
import { resolveIcon } from "@/lib/iconRegistry";
import type { SelectionPayload } from "@/composables/orielSelection";
import type { TableTr } from "@/lib/tableTranslations";
import { isDev, type OrielNode } from "@/protocol";
import OrielAction from "@/components/OrielAction.vue";
import OrielActionGroup from "@/components/OrielActionGroup.vue";
import OrielBulkAction from "./OrielBulkAction.vue";
import OrielColumnManager from "./OrielColumnManager.vue";
import OrielTableSavedViews from "./OrielTableSavedViews.vue";
import OrielTableGroupControl from "./OrielTableGroupControl.vue";
import OrielTableBulkActionsMenu from "./OrielTableBulkActionsMenu.vue";
import OrielTableFilters from "./OrielTableFilters.vue";

// `filters` arrives already filtered to the types this host tolerates (OrielTable.vue's
// KNOWN_FILTER_TYPES pass), the decision OrielTable makes once for every mounter.
//
// The pending-filters buffer and the open state are owned by OrielTable.vue, because several
// placements read and write them from outside this toolbar's template.
const props = defineProps<{
    search?: TableSearchState;
    filters: TableFilterState[];
    activeFilterCount: number;
    // Applied filters, which gate the form's reset; the badge counts chips as v5 does, and the two
    // differ on a chipless filter.
    appliedFilterCount: number;
    // Filters buffer in the popover, modal or block and apply on Apply by default; liveFilters
    // (deferFilters(false)) navigates per change and drops the Apply button.
    liveFilters: boolean;
    // The resolved layout, never undefined here: OrielTable.vue resolves the wire's optional
    // filtersLayout, dropdown included.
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
    columnManagerChrome?: Record<string, unknown>;
    commitSearch: (term: string) => void;
    tr: TableTr;
    toolbarActions: OrielNode[];
    selectionCount: number;
    selectionPayload: () => SelectionPayload;
    // Clears the selection after an action that asked to, owned by OrielTable's composable.
    clearSelection: () => void;
    // The column manager, owned by OrielTable and threaded to the toolbar's right slot. Record
    // reordering: `reorderable` is the endpoint's presence, so the toggle exists exactly where
    // declared; `reorderActive` is the reader's mode, which hides every selection-carrying
    // control, since a reorder is not a bulk operation on the selection.
    reorderable: boolean;
    reorderActive: boolean;
    onToggleReorder: () => void;
    reorderIcon?: string;
    filtersTriggerIcon?: string;
    filtersResetPosition?: string;
    reorderActiveIcon?: string;
    columnManagerActive: boolean;
    columnManagerColumns: { key: string; label?: string }[];
    columnManagerGroups?: { label: string; keys: string[]; pinned: number }[];
    isColumnHidden: (key: string) => boolean;
    toggleColumn: (key: string) => void;
    resetColumns: () => void;
    savedViews?: TableSavedViews;
    savedViewsCanPersistColumns: boolean;
    savedViewsColumnState: () => { order: string[]; hidden: string[] };
    applyView: (key: string) => void;
    clearView: () => void;
    // Record grouping. The toolbar renders the control and owns none of its state, as for the
    // column manager.
    groupOptions?: TableGroupOption[];
    groupDirectionHidden?: boolean;
    group?: TableGroupState;
    setGroup: (key: string | undefined, direction: "asc" | "desc") => void;
    // extraToolbarAttributes(): RAW, bound last so the author's key wins.
    extraAttributes?: Record<string, unknown>;
}>();

// The toggle's default icons swap per state, as v5's does (`ArrowsUpDown` idle, `Check` while
// reordering). The wire overrides either state independently, so renaming only the idle icon keeps
// the other default. Below, the filters trigger's default glyph; the wire carries a name only when
// the author moved it.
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

// The search box is seeded from the server-rendered value; input navigates through the debounced
// setter.
const { value: searchTerm, typing: searchTyping } = useSearchBox(() => props.search?.value);

// Plain actions always render; bulk actions collect behind the "Bulk actions" menu, mounted only
// once a selection exists. A flat bulk action and an action group holding bulk actions both feed
// that menu; an unknown type is tolerated rather than rendered.
//
// Plain actions split in two: one carries the selection envelope (accessesSelectedRecords) and
// dispatches through the bulk path, the other is an always-visible button. Both stay mounted,
// which distinguishes a selection-carrying action from a bulk action: the bulk one is revealed by
// a selection, this one only disabled without it.
const carriesSelection = (node: OrielNode): boolean =>
    node.type === "action" && node.props?.accessesSelectedRecords === true;

// A group is drawn in place with its plain members, as v5 draws every toolbar action, and its bulk
// members join the bulk menu.
const plainActions = computed(() =>
    props.toolbarActions.flatMap((node) => {
        if (node.type === "action-group") {
            return groupMembers(node, false) ?? [];
        }

        return node.type === "action" && !carriesSelection(node) ? [node] : [];
    }),
);
const selectionActions = computed(() => props.toolbarActions.filter(carriesSelection));
const bulkActions = computed(() => props.toolbarActions.flatMap((node) => (nodeHasBulkAction(node) ? (groupMembers(node, true) ?? []) : [])));

const filtersLabel = computed(() => props.tr("filters", "Filters"));

// The layouts that render a toolbar trigger at all (dropdown, modal, and the collapsible before and
// after-content variants), and the subset where a click toggles a block in OrielTable.vue's
// template rather than opening an overlay owned here.
const hasFiltersTrigger = computed(() => props.filters.length > 0 && filtersHasTrigger(props.filtersLayout));
const triggerTogglesBlock = computed(() => filtersTriggerTogglesBlock(props.filtersLayout));
const modalWidthClass = computed(() => filtersModalWidthClass(props.filtersFormWidth));
const dropdownClass = computed(() => filtersDropdownClass(props.filtersFormWidth));

// The props the dropdown's popover and the modal's dialog share; `columns` rides along for one
// code path, resolving to one column for both.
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
        if (node.type !== "action" && node.type !== "action-group" && !nodeHasBulkAction(node)) {
            console.warn(
                `[oriel] Ignoring an unsupported toolbar action node type "${node.type}"; the toolbar renders actions, action groups and bulk actions.`,
            );
        }
    }
});

function onSearchInput(value: string | number): void {
    searchTerm.value = String(value);
    props.setSearch(String(value));
}

// searchOnBlur(): the term commits when the input loses focus. The keystroke path is a no-op under
// that flag, so this is the only writer, and it navigates immediately. Enter commits too, since a
// reader who presses Enter has finished with the box.
function onSearchCommit(): void {
    props.commitSearch(searchTerm.value);
}

// The plain trigger of the collapsible before and after-content layouts: it toggles the block.
function onTriggerClick(): void {
    props.setFiltersOpen(!props.filtersOpen);
}
</script>

<template>
    <div class="flex flex-wrap items-center gap-2 pb-4" data-slot="table-toolbar" v-bind="props.extraAttributes">
        <!-- The toolbar-start region, v5's TOOLBAR_START: first, ahead of the bulk menu. -->
        <div v-if="$slots.start" class="flex flex-wrap items-center gap-2" data-slot="table-region" data-region="toolbar-start">
            <slot name="start" />
        </div>

        <!--
          Bulk actions collect behind one trigger at the leading edge, surfacing only once a
          selection exists, as in v5.
        -->
        <OrielTableBulkActionsMenu
            v-if="props.selectionCount > 0 && bulkActions.length > 0 && !props.reorderActive"
            :nodes="bulkActions"
            :payload="props.selectionPayload"
            :count="props.selectionCount"
            :label="props.tr('bulkActions', 'Bulk actions')"
            :on-completed="props.clearSelection"
        />

        <!--
          The trailing group: plain actions, the search box, then the icon-only filter trigger.
          `min-w-0` and `flex-wrap` because a flex item defaults to `min-width: auto`, so the
          group would hold its max-content width and push the document past a narrow viewport (the
          projects page's scroll-extent tests pin this). `justify-end` keeps wrapped rows
          trailing.
        -->
        <div class="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2" data-slot="table-toolbar-actions">
            <template v-for="(node, index) in props.reorderActive ? [] : plainActions" :key="node.key ?? `toolbar-${index}`">
                <OrielActionGroup v-if="node.type === 'action-group'" :node="node" />
                <OrielAction v-else :node="node" />
            </template>

            <!--
              A plain action carrying the selection: always visible, disabled while nothing is
              selected, dispatched through fireOrielBulkAction as a bulk action is.
            -->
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
                    @focus="searchTyping = true"
                    @blur="searchTyping = false; onSearchCommit()"
                    @keydown.enter.prevent="onSearchCommit"
                />
            </div>

            <!--
              The trigger family: the dropdown's popover and the modal's dialog share one trigger
              and open an overlay; the collapsible before and after-content layouts use the same
              button to toggle a block OrielTable.vue renders elsewhere. The plain before and
              after-content layouts draw no trigger: v5 draws one that toggles nothing.
            -->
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
                    <!--
                      Bounded: the panel grows with the filter count, and with `max-height: none`
                      a fifth filter pushed it past a 900px viewport, leaving the last option rows
                      painted, focusable and unreachable, since a fixed popover cannot be scrolled
                      into view. reka publishes the space available, so the panel takes that and
                      scrolls inside it. Kept 5px off the screen's edge, as v5's x-anchor shifts it.
                    -->
                    <PopoverContent
                        :class="dropdownClass"
                        data-slot="table-filters"
                        align="end"
                        :collision-padding="5"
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
                        <!--
                          v5's modal draws the form bare with Reset after Apply in its footer
                          whatever the position says; the server refuses a position on this
                          layout.
                        -->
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

            <!--
              The reorder-mode toggle, beside the column manager as table chrome rather than an
              action on the data. A toggle button with aria-pressed, so the control announces the
              state; v5's trigger swaps its label, saying the state twice and disagreeing with
              itself mid-swap.
            -->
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

            <!--
              The grouping selector, before the column manager: both are table chrome, and this
              one changes what the reader sees far more. Hidden while reordering, as v5 hides it,
              since the server stops resolving a grouping then and the control would do nothing.
            -->
            <OrielTableGroupControl
                v-if="props.groupOptions !== undefined && props.groupOptions.length > 0 && !props.reorderActive"
                :options="props.groupOptions"
                :group="props.group"
                :direction-hidden="props.groupDirectionHidden"
                :set-group="props.setGroup"
                :tr="props.tr"
            />

            <!--
              The saved views picker sits ahead of the column manager: it names what the reader is
              looking at, where the manager adjusts how it is drawn.
            -->
            <OrielTableSavedViews
                v-if="props.savedViews !== undefined && !props.reorderActive"
                :saved-views="props.savedViews"
                :can-persist-columns="props.savedViewsCanPersistColumns"
                :column-state="props.savedViewsColumnState"
                :apply-view="props.applyView"
                :clear-view="props.clearView"
                :tr="props.tr"
            />

            <OrielColumnManager
                v-if="props.columnManagerActive"
                :columns="props.columnManagerColumns"
                :groups="props.columnManagerGroups"
                :is-hidden="props.isColumnHidden"
                :toggle="props.toggleColumn"
                :reset="props.resetColumns"
                :chrome="props.columnManagerChrome"
                :tr="props.tr"
            />

            <!--
              The toolbar-end region, v5's TOOLBAR_END: last, inside the trailing group so it keeps
              to the end edge however the row wraps.
            -->
            <div v-if="$slots.end" class="flex flex-wrap items-center gap-2" data-slot="table-region" data-region="toolbar-end">
                <slot name="end" />
            </div>
        </div>
    </div>
</template>
