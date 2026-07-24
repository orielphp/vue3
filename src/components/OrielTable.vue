<script setup lang="ts">
import { router } from "@inertiajs/vue3";
import { Check, ChevronDown, ChevronsUpDown, ChevronUp, GripVertical, Minus } from "@lucide/vue";
import { unrefElement } from "@vueuse/core";
import { useSortable } from "@vueuse/integrations/useSortable";
import type Sortable from "sortablejs";
import { computed, nextTick, onMounted, ref } from "vue";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
    isFilterActive,
    type TableFilterState,
    type TableSearchState,
    type TableSortState,
    useOrielTableState,
} from "@/composables/orielTableState";
import { useColumnManager } from "@/composables/orielColumnManager";
import { useOrielSelection } from "@/composables/orielSelection";
import { nodeHasBulkAction } from "@/lib/bulkActions";
import { recordLinkColumnKey } from "@/lib/recordLink";
import type { RowActionNode } from "@/lib/rowActions";
import { isInteractiveDescendant } from "@/lib/rowNavigation";
import type { TableTranslations } from "@/lib/tableTranslations";
import type { OrielNode } from "@/protocol";
import OrielTableFilterChips from "@/components/table/OrielTableFilterChips.vue";
import OrielTablePagination from "@/components/table/OrielTablePagination.vue";
import OrielTableCell from "@/components/table/OrielTableCell.vue";
import OrielTableRowActionsCell from "@/components/table/OrielTableRowActionsCell.vue";
import OrielTableSelectionBanner from "@/components/table/OrielTableSelectionBanner.vue";
import OrielTableToolbar from "@/components/table/OrielTableToolbar.vue";

interface TableColumn {
    key: string;
    label?: string;
    sortable?: boolean;
    searchable?: boolean;
    // ADR-0024 column display: the type discriminator (default text) and the
    // column-wide static display config. Per-record decoration rides the cell.
    type?: string;
    align?: string;
    wrap?: boolean;
    limit?: number;
    badge?: boolean;
    color?: string;
    tooltip?: string;
    circular?: boolean;
    size?: string;
    // ADR-0025 column manager: opt-in visibility flags and the per-column
    // fixed() opt out, omitted at their default (false) on the wire. Reordering
    // itself is the table-level reorderableColumns flag (below).
    toggleable?: boolean;
    toggledHiddenByDefault?: boolean;
    fixed?: boolean;
}

interface TablePagination {
    page: number;
    perPage: number;
    total: number;
    lastPage: number;
    perPageOptions: number[];
}

// _url is the reserved ADR-0017 D5 sibling of _key: present only when the
// table's recordUrl() resolved a url for this row.
type TableRowData = Record<string, unknown> & { _key: string; _url?: string };

// The wire props of the table node (ADR-0011, the ADR-0012 search prop, and the
// ADR-0014 translations bag). OrielNodeRenderer filters incoming wire props to
// exactly these, so an unknown prop never reaches the adapter.
const props = defineProps<{
    id?: string;
    columns?: TableColumn[];
    reorderableColumns?: boolean;
    rows?: TableRowData[];
    sort?: TableSortState;
    search?: TableSearchState;
    filters?: TableFilterState[];
    recordActions?: RowActionNode[];
    toolbarActions?: OrielNode[];
    pagination?: TablePagination;
    emptyStateHeading?: string;
    emptyStateDescription?: string;
    translations?: TableTranslations;
    recordUrlOpensInNewTab?: boolean;
    // deferFilters(false) on the wire: filters apply per change with no Apply
    // button; omitted means the deferred default (ADR-0030 D5).
    liveFilters?: boolean;
}>();

// All URL query state (sort, page, per page, search, filters) and the universal
// page reset rule live in one composable (ADR-0012 D7). clearFilters clears the
// filters alone for the chip row; resetFilters clears search and filters for the
// filtered empty state. A single instance owns the state; its handlers are
// threaded into the toolbar, chip row, and pagination child regions.
const { loading, isSorted, toggleSort, onPage, onPerPage, setSearch, setFilter, applyFilters, resetFilters, clearFilters } =
    useOrielTableState(props);

// A node owned string with its English tolerance fallback (ADR-0014).
function tr(key: keyof TableTranslations, fallback: string): string {
    return props.translations?.[key] ?? fallback;
}

const columns = computed<TableColumn[]>(() => props.columns ?? []);
const displayRows = computed<TableRowData[]>(() => props.rows ?? []);
const skeletonRowCount = computed(() => Math.min(props.pagination?.perPage ?? 5, 5));

// The column manager (ADR-0025) is the single source of truth for column order
// and visibility: the header, body, skeleton, colspan, and the manager dropdown
// all render from its visible/ordered lists. Persistence rehydrates after mount
// so the server render and first paint stay on the declared defaults.
const manager = useColumnManager(columns, tr, { reorderable: props.reorderableColumns });
const { visibleColumns, isManageable, announcement, grabbedKey, onReorderKeydown, toggleableColumns, isHidden, toggle, reset, isReorderableColumn } =
    manager;
const headerRowRef = ref<HTMLElement | null>(null);

// The cell that carries a navigable row's real <a>: the first visible text
// column, not positional index 0, which is the pinned avatar once a column is
// fixed() (ADR-0017 D5 amendment 2026-07-19). Reactive to hide/reorder because
// it reads visibleColumns.
const recordLinkKey = computed<string | undefined>(() => recordLinkColumnKey(visibleColumns.value));

onMounted(() => manager.hydrate());

// The pointer drag (ADR-0025 D5) shares the keyboard path's reorder: SortableJS
// moves a reorderable header cell (grip handle only), then we read the new
// reorderable order from the DOM, revert Sortable's node move so Vue owns the
// DOM, and apply the order to state (the pinned fixed block stays put). The
// keyboard grab-and-move is the deterministic path; this is the pointer
// enhancement.
//
// draggable is scoped to [data-oriel-reorderable], so a fixed column is neither a
// drag source nor a drop target: only the contiguous reorderable run participates,
// which keeps the pointer path aligned with the composable's contiguous model
// (ADR-0025 table-level amendment) rather than letting Sortable drop a column into
// the pinned fixed block.
let dragOrigin: { item: HTMLElement; nextSibling: Node | null } | null = null;

useSortable(headerRowRef, [], {
    handle: "[data-oriel-reorder-handle]",
    draggable: "[data-oriel-reorderable]",
    animation: 150,
    onStart: onColumnDragStart,
    onUpdate: onColumnDragUpdate,
});

// Records the dragged cell's original DOM anchor so the move can be reverted
// without index math against a child list that also holds the non-draggable
// selection and row-action header cells (the old parent.children[oldIndex] revert
// was off by those cells whenever the table carried them).
function onColumnDragStart(event: Sortable.SortableEvent): void {
    dragOrigin = { item: event.item, nextSibling: event.item.nextSibling };
}

function onColumnDragUpdate(event: Sortable.SortableEvent): void {
    const parent = event.from;
    const sequence = Array.from(parent.querySelectorAll<HTMLElement>("[data-oriel-reorderable]"))
        .map((element) => element.dataset.orielColKey)
        .filter((key): key is string => typeof key === "string");

    // Revert Sortable's DOM mutation to the captured origin so Vue's keyed render
    // stays the single source of truth, then drive the reorder through state.
    if (dragOrigin !== null) {
        parent.insertBefore(dragOrigin.item, dragOrigin.nextSibling);
        dragOrigin = null;
    }

    manager.applyReorderableOrder(sequence);
}

function reorderAria(column: TableColumn): string {
    return tr("reorderColumn", "Reorder :label").replaceAll(":label", column.label ?? column.key);
}

// The keyboard reorder mutates the order, so Vue re-renders and relocates the
// grabbed header cell, which drops focus off its grip and strands a keyboard
// user mid-move. After any key the composable acted on (it preventDefaults those,
// so defaultPrevented is the signal), re-acquire focus on the acted column's grip
// once the render has settled, keyed by column key so focus follows the moved
// node (ADR-0025 amendment 2026-07-18, the focus-follows-grip contract).
function handleReorderKeydown(event: KeyboardEvent, key: string): void {
    onReorderKeydown(event, key);

    if (event.defaultPrevented) {
        void nextTick(() => focusReorderHandle(key));
    }
}

function focusReorderHandle(key: string): void {
    // headerRowRef holds the TableRow component instance, so resolve it to the
    // underlying <tr> (unrefElement, the same resolution useSortable relies on)
    // before scoping the query to this table's header.
    const row = unrefElement(headerRowRef);
    const handle = row?.querySelector<HTMLElement>(
        `[data-oriel-col-key="${CSS.escape(key)}"] [data-oriel-reorder-handle]`,
    );

    handle?.focus();
}

const recordActions = computed<RowActionNode[]>(() => props.recordActions ?? []);
const hasRecordActions = computed(() => recordActions.value.length > 0);

// Bulk actions (ADR-0019): the selection checkbox column is renderer injected
// when the toolbar carries a bulk action, never authored. The selection is a set
// of the reserved _key values; it persists across pagination through the
// preserveState navigation and clears on a search or filter change.
const toolbarActions = computed<OrielNode[]>(() => props.toolbarActions ?? []);
const hasBulkActions = computed(() => toolbarActions.value.some(nodeHasBulkAction));
const selection = useOrielSelection(props);
const pageKeys = computed(() => displayRows.value.map((row) => row._key));
const headerState = computed(() => selection.pageState(pageKeys.value));

// The row-action and selection columns each widen the header, skeleton, and
// empty-state spans.
const columnSpan = computed(
    () => visibleColumns.value.length + (hasRecordActions.value ? 1 : 0) + (hasBulkActions.value ? 1 : 0),
);

const filters = computed<TableFilterState[]>(() => props.filters ?? []);
// The badge counts active filters, not active values (ADR-0030 D6): a
// multiple() filter with three values contributes one.
const activeFilterCount = computed(() => filters.value.filter(isFilterActive).length);

// A no-results state is distinct from the true empty state (ADR-0012 D6): it
// appears when a search or a filter is active but matched nothing, and it offers
// a reset.
const isFiltered = computed(() => (props.search?.value ?? "") !== "" || activeFilterCount.value > 0);

function ariaSort(key: string): "ascending" | "descending" | "none" {
    if (!isSorted(key)) {
        return "none";
    }

    return props.sort?.direction === "asc" ? "ascending" : "descending";
}

// Column-wide presentation (ADR-0024 D4): alignment and wrap ride the column
// definition and apply to every cell in the column, so they live on the cell
// element rather than the cell content (which OrielTableCell owns).
function cellClass(column: TableColumn): string[] {
    const classes: string[] = [];

    if (column.align === "center") {
        classes.push("text-center");
    } else if (column.align === "end") {
        classes.push("text-right");
    }

    if (column.wrap) {
        classes.push("whitespace-normal", "break-words");
    }

    return classes;
}

// Whole-row navigation (ADR-0017 D5): opening in a new tab reuses the exact
// call fireOrielAction makes for a url-type action's own new-tab path, so the
// two navigation surfaces behave identically.
function navigateToRecord(url: string): void {
    if (props.recordUrlOpensInNewTab) {
        window.open(url, "_blank", "noopener");

        return;
    }

    router.visit(url);
}

// The first cell's anchor click always goes through navigateToRecord() in
// same-tab mode (intercepting the default full-page anchor navigation for an
// Inertia visit instead); in new-tab mode the anchor's own href and target
// already do the right, most robust thing (respecting modifier and middle
// clicks natively), so the click is left alone entirely.
function onRecordLinkClick(event: MouseEvent, url: string): void {
    if (props.recordUrlOpensInNewTab) {
        return;
    }

    event.preventDefault();
    navigateToRecord(url);
}

// A click anywhere in a navigable row's cells, other than an interactive
// descendant (the first-cell anchor, a row action button, the kebab trigger,
// or a menu item), navigates via the same navigateToRecord() path. The
// dropdown menu's own content is portalled outside the row entirely, so only
// its trigger button ever reaches this guard in practice.
function onRowClick(event: MouseEvent, row: TableRowData): void {
    if (row._url === undefined || isInteractiveDescendant(event.target)) {
        return;
    }

    navigateToRecord(row._url);
}
</script>

<template>
    <div :aria-busy="loading || undefined">
        <div class="sr-only" role="status" aria-live="assertive" data-slot="table-reorder-live">{{ announcement }}</div>

        <OrielTableToolbar
            v-if="search?.enabled || filters.length > 0 || toolbarActions.length > 0 || isManageable"
            :search="search"
            :filters="filters"
            :active-filter-count="activeFilterCount"
            :live-filters="liveFilters === true"
            :set-search="setSearch"
            :set-filter="setFilter"
            :apply-filters="applyFilters"
            :reset-filters="resetFilters"
            :tr="tr"
            :toolbar-actions="toolbarActions"
            :selection-count="selection.count.value"
            :selection-payload="selection.payload"
            :column-manager-active="isManageable"
            :column-manager-columns="toggleableColumns"
            :is-column-hidden="isHidden"
            :toggle-column="toggle"
            :reset-columns="reset"
        />

        <OrielTableFilterChips
            :filters="filters"
            :set-filter="setFilter"
            :clear-filters="clearFilters"
            :tr="tr"
        />

        <OrielTableSelectionBanner
            v-if="hasBulkActions && selection.count.value > 0"
            :count="selection.count.value"
            :total="selection.total.value"
            :mode="selection.mode.value"
            :all-selected="selection.allSelected.value"
            :can-select-all="selection.canSelectAll.value"
            :select-all-matching="selection.selectAllMatching"
            :clear-selection="selection.clear"
            :tr="tr"
        />

        <Table>
            <TableHeader>
                <TableRow ref="headerRowRef">
                    <TableHead v-if="hasBulkActions" class="w-10">
                        <Checkbox
                            :model-value="headerState"
                            :aria-label="tr('selectPage', 'Select all on this page')"
                            data-slot="table-select-page"
                            @update:model-value="selection.togglePage(pageKeys)"
                        >
                            <Minus v-if="headerState === 'indeterminate'" class="size-3.5" />
                            <Check v-else class="size-3.5" />
                        </Checkbox>
                    </TableHead>
                    <TableHead
                        v-for="column in visibleColumns"
                        :key="column.key"
                        :aria-sort="ariaSort(column.key)"
                        data-oriel-col
                        :data-oriel-col-key="column.key"
                        :data-oriel-reorderable="isReorderableColumn(column.key) ? '' : undefined"
                    >
                        <div class="inline-flex items-center gap-1">
                            <button
                                v-if="isReorderableColumn(column.key)"
                                type="button"
                                class="-ml-1 inline-flex cursor-grab items-center rounded-md p-1 text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                                data-oriel-reorder-handle
                                :aria-label="reorderAria(column)"
                                :aria-pressed="grabbedKey === column.key"
                                @keydown="handleReorderKeydown($event, column.key)"
                            >
                                <GripVertical class="size-4" />
                            </button>
                            <button
                                v-if="column.sortable"
                                type="button"
                                class="-ml-1 inline-flex items-center gap-1 rounded-md px-2 py-1 hover:bg-muted"
                                @click="toggleSort(column.key)"
                            >
                                {{ column.label ?? column.key }}
                                <ChevronUp v-if="isSorted(column.key) && sort?.direction === 'asc'" class="size-4" />
                                <ChevronDown v-else-if="isSorted(column.key)" class="size-4" />
                                <ChevronsUpDown v-else class="size-4 text-muted-foreground" />
                            </button>
                            <span v-else>{{ column.label ?? column.key }}</span>
                        </div>
                    </TableHead>
                    <TableHead v-if="hasRecordActions" class="text-right">
                        <span class="sr-only">{{ tr('actions', 'Actions') }}</span>
                    </TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                <template v-if="loading">
                    <TableRow v-for="n in skeletonRowCount" :key="`skeleton-${n}`">
                        <TableCell v-if="hasBulkActions">
                            <Skeleton class="h-4 w-4" />
                        </TableCell>
                        <TableCell v-for="column in visibleColumns" :key="column.key">
                            <Skeleton class="h-4 w-full" />
                        </TableCell>
                        <TableCell v-if="hasRecordActions">
                            <Skeleton class="h-4 w-full" />
                        </TableCell>
                    </TableRow>
                </template>
                <TableEmpty v-else-if="displayRows.length === 0" :colspan="columnSpan">
                    <div v-if="isFiltered" class="flex flex-col items-center gap-2 text-center">
                        <p class="font-medium">{{ tr('filteredEmptyHeading', 'No records match') }}</p>
                        <p class="text-sm text-muted-foreground">
                            {{ tr('filteredEmptyDescription', 'No records match your search or filters. Reset them to see every record.') }}
                        </p>
                        <Button data-slot="table-reset-filters" variant="outline" size="sm" @click="resetFilters">
                            {{ tr('filteredEmptyReset', 'Reset') }}
                        </Button>
                    </div>
                    <div v-else class="flex flex-col items-center gap-1 text-center">
                        <p class="font-medium">{{ emptyStateHeading ?? "No records" }}</p>
                        <p v-if="emptyStateDescription" class="text-sm text-muted-foreground">
                            {{ emptyStateDescription }}
                        </p>
                    </div>
                </TableEmpty>
                <template v-else>
                    <TableRow
                        v-for="row in displayRows"
                        :key="row._key"
                        :class="row._url !== undefined ? 'cursor-pointer hover:bg-muted dark:hover:bg-muted/50' : undefined"
                        @click="onRowClick($event, row)"
                    >
                        <TableCell v-if="hasBulkActions" class="w-10" @click.stop>
                            <Checkbox
                                :model-value="selection.isSelected(row._key)"
                                :aria-label="tr('selectRow', 'Select row')"
                                data-slot="table-select-row"
                                @update:model-value="selection.toggle(row._key)"
                            />
                        </TableCell>
                        <TableCell v-for="column in visibleColumns" :key="column.key" :class="cellClass(column)">
                            <a
                                v-if="column.key === recordLinkKey && row._url !== undefined"
                                :href="row._url"
                                :target="recordUrlOpensInNewTab ? '_blank' : undefined"
                                :rel="recordUrlOpensInNewTab ? 'noopener noreferrer' : undefined"
                                @click="onRecordLinkClick($event, row._url)"
                            ><OrielTableCell :column="column" :value="row[column.key]" /></a>
                            <OrielTableCell v-else :column="column" :value="row[column.key]" />
                        </TableCell>
                        <OrielTableRowActionsCell
                            v-if="hasRecordActions"
                            :actions="recordActions"
                            :row-key="row._key"
                        />
                    </TableRow>
                </template>
            </TableBody>
        </Table>

        <OrielTablePagination
            v-if="pagination && pagination.total > 0"
            :pagination="pagination"
            :on-page="onPage"
            :on-per-page="onPerPage"
            :tr="tr"
        />
    </div>
</template>
