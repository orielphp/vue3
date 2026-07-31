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
import { type SelectionPayload, useOrielSelection } from "@/composables/orielSelection";
import { nodeHasBulkAction } from "@/lib/bulkActions";
import { flattenLayoutColumns, type LayoutContainer, type LayoutNode } from "@/lib/layoutColumns";
import { recordLinkColumnKey } from "@/lib/recordLink";
import type { RowActionNode } from "@/lib/rowActions";
import { isInteractiveDescendant } from "@/lib/rowNavigation";
import type { TableTranslations } from "@/lib/tableTranslations";
import type { OrielNode } from "@/protocol";
import OrielTableFilterChips from "@/components/table/OrielTableFilterChips.vue";
import OrielTablePagination from "@/components/table/OrielTablePagination.vue";
import OrielTableCellContent from "@/components/table/OrielTableCellContent.vue";
import OrielTableLayoutRow from "@/components/table/OrielTableLayoutRow.vue";
import OrielTableRowActionsCell from "@/components/table/OrielTableRowActionsCell.vue";
import OrielTableSortControl from "@/components/table/OrielTableSortControl.vue";
import OrielTableHeader from "@/components/table/OrielTableHeader.vue";
import OrielTableSelectionBanner from "@/components/table/OrielTableSelectionBanner.vue";
import OrielTableSummary from "@/components/table/OrielTableSummary.vue";
import type { TableSummaryRow } from "@/components/table/OrielTableSummary.vue";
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
    // ADR-0033: the editable block (present only when the author declared an
    // endpoint), the select/text-input config, and the per-cell link or action.
    editable?: { url: string; method?: string; disabled?: boolean };
    options?: { value: unknown; label: unknown }[];
    placeholder?: string;
    selectablePlaceholder?: boolean;
    inputType?: string;
    url?: string;
    urlInNewTab?: boolean;
    urlPerRecord?: boolean;
    action?: RowActionNode;
    // ADR-0034 C1b: click-to-copy on a colour swatch, generalised to a text
    // column by ADR-0049.
    copyable?: boolean;
    copyMessage?: string;
    // The ADR-0049 display tuners, all column-wide statics the cell reads. Listed
    // here as well as on the cell's own CellColumn because this interface is the
    // documented shape of a wire column; the values themselves reach the cell
    // untouched either way, since prop filtering is per NODE, not per column key.
    weight?: string;
    icon?: string;
    iconPosition?: string;
    iconColor?: string;
    words?: number;
    stacked?: boolean;
    overlap?: number;
    ring?: number;
    limitedRemainingText?: boolean;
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
type TableRowData = Record<string, unknown> & { _key: string; _url?: string; _selectable?: boolean };

// The wire props of the table node (ADR-0011, the ADR-0012 search prop, and the
// ADR-0014 translations bag). OrielNodeRenderer filters incoming wire props to
// exactly these, so an unknown prop never reaches the adapter.
const props = defineProps<{
    id?: string;
    // A flat column list in the headed mode, a CONTAINER TREE in columns-layout
    // mode (ADR-0034 L1). The union is the honest shape: one wire key carries
    // both, and columnsLayout says which, exactly as v5's one $columns property
    // holds either.
    columns?: (TableColumn | LayoutContainer)[];
    reorderableColumns?: boolean;
    // The table's query string identity (ADR-0037 T1). Present only when the
    // server declared one, and its presence is what makes this table namespace
    // its own state instead of writing the bare keys.
    queryStringIdentifier?: string;
    rows?: TableRowData[];
    sort?: TableSortState;
    search?: TableSearchState;
    filters?: TableFilterState[];
    recordActions?: RowActionNode[];
    toolbarActions?: OrielNode[];
    // The header region (ADR-0044 H1): chrome above the toolbar and outside the
    // row model. All four are absent unless the table declared one, so no table
    // shipped before this record renders anything new.
    heading?: string;
    description?: string;
    headerActions?: OrielNode[];
    headerActionsPosition?: string;
    pagination?: TablePagination;
    emptyStateHeading?: string;
    emptyStateDescription?: string;
    translations?: TableTranslations;
    recordUrlOpensInNewTab?: boolean;
    // ADR-0040 S1: the table asked for a checkbox column of its own. Absent
    // when a bulk action already implies one, which is why the flag is an
    // addition to the inference rather than a replacement for it.
    selectable?: boolean;
    // ADR-0040 T2: suppress the cross-page "Select all :total" offer.
    selectCurrentPageOnly?: boolean;
    // The ADR-0040 amendment: keep the selection across a search or filter change.
    keepSelectionWhenFiltered?: boolean;
    // deferFilters(false) on the wire: filters apply per change with no Apply
    // button; omitted means the deferred default (ADR-0030 D5).
    liveFilters?: boolean;
    // ADR-0034 S4a: the footer summary rows, keyed by column so hiding or
    // reordering a column moves its summary with no server involvement.
    summaries?: TableSummaryRow[];
    // ADR-0034 L1: columns-layout mode. Set when any declared column is a
    // layout container, in which case `columns` carries a tree rather than a
    // flat list and the whole body renders as a record list instead of a table.
    columnsLayout?: boolean;
    // ADR-0026 D4: the survivors of the selection a bulk action just submitted.
    // Read by the selection composable, which REPLACES its own state with it.
    // Present only on the render that follows a handler which reconciled.
    reconciledSelection?: SelectionPayload;
}>();

// All URL query state (sort, page, per page, search, filters) and the universal
// page reset rule live in one composable (ADR-0012 D7). clearFilters clears the
// filters alone for the chip row; resetFilters clears search and filters for the
// filtered empty state. A single instance owns the state; its handlers are
// threaded into the toolbar, chip row, and pagination child regions.
const { loading, isSorted, toggleSort, setSort, onPage, onPerPage, setSearch, setFilter, applyFilters, resetFilters, clearFilters } =
    useOrielTableState(props);

// A node owned string with its English tolerance fallback (ADR-0014).
function tr(key: keyof TableTranslations, fallback: string): string {
    return props.translations?.[key] ?? fallback;
}

const displayRows = computed<TableRowData[]>(() => props.rows ?? []);
const skeletonRowCount = computed(() => Math.min(props.pagination?.perPage ?? 5, 5));

/**
 * Columns-layout mode (ADR-0034 L1): a SECOND RENDERING MODE, not an additive
 * container shape. The wire flag switches which branch of the template runs,
 * exactly as v5's hasColumnsLayout switches which branch of index.blade.php
 * runs, and three features go off with it: there is no header row, no column
 * manager, and no reordering.
 *
 * The declared tree, containers and all. Only the layout branch reads it.
 */
const layoutNodes = computed<LayoutNode[]>(() => (props.columns ?? []) as unknown as LayoutNode[]);
const isLayoutMode = computed(() => props.columnsLayout === true);

/**
 * The columns each mode feeds to everything downstream.
 *
 * Headed mode hands over the DECLARED columns and lets the manager own order
 * and visibility. Layout mode hands over the FLATTENED tree and no manager at
 * all: the containers are drawn by the layout branch, and every per-column
 * question (which cell carries the anchor, which columns are sortable, what the
 * row's identity is) is asked of the flat list, which is L2's "children are the
 * unit" on the client side.
 */
const columns = computed<TableColumn[]>(() =>
    isLayoutMode.value
        ? (flattenLayoutColumns(layoutNodes.value) as unknown as TableColumn[])
        // Not a tree: columnsLayout is false, so the server sent a flat list.
        // The union on the prop is what the wire key can hold across both
        // modes, and this branch is the one that knows which it got.
        : ((props.columns ?? []) as TableColumn[]),
);

// The column manager (ADR-0025) is the single source of truth for column order
// and visibility: the header, body, skeleton, colspan, and the manager dropdown
// all render from its visible/ordered lists. Persistence rehydrates after mount
// so the server render and first paint stay on the declared defaults.
//
// SUPPRESSED in columns-layout mode, matching v5's initTableColumnManager()
// early return. Oriel goes one step further than v5, which still renders its
// trigger button wired to state it never seeded: the server refuses
// toggleable() and reorderableColumns() outright there, and isManageable is
// forced false here so no manager chrome can reach the toolbar even if a
// hand-written envelope carried a toggleable column.
const manager = useColumnManager(columns, tr, { wireId: props.id, reorderable: props.reorderableColumns && !isLayoutMode.value });
const { visibleColumns, announcement, grabbedKey, onReorderKeydown, toggleableColumns, isHidden, toggle, reset, isReorderableColumn } =
    manager;
const headerRowRef = ref<HTMLElement | null>(null);

// The manager's own answer, overridden to false in layout mode. Asserted by
// tests rather than merely omitted from the template: "the chrome happens not
// to render" and "the chrome cannot render" are different guarantees, and only
// the second one survives a refactor.
const isManageable = computed(() => !isLayoutMode.value && manager.isManageable.value);

// The sortable columns the layout sort control offers (ADR-0034 L1). Drawn from
// the flattened tree, so a column nested three containers deep is offered
// exactly as a top-level one is.
const sortableColumns = computed(() => columns.value.filter((column) => column.sortable === true));

// The cell that carries a navigable row's real <a>: the first visible text
// column, not positional index 0, which is the pinned avatar once a column is
// fixed() (ADR-0017 D5 amendment 2026-07-19). Reactive to hide/reorder because
// it reads visibleColumns.
const recordLinkKey = computed<string | undefined>(() => recordLinkColumnKey(visibleColumns.value));

/**
 * The row's identity for a composed accessible name (ADR-0033 C1). The identity
 * is the eligible record-link column's text, which is the same cell already
 * chosen as the most human-meaningful in the row; when a table has no eligible
 * column it falls back to the first visible column, and then to the row key.
 *
 * The wrapper decision itself, and the cell markup each branch produces, now
 * live in lib/cellWrapper and OrielTableCellContent, because ADR-0034 L1 gave
 * the table a second rendering mode and ADR-0033's guarantee depends on there
 * being exactly ONE site that decides this.
 */
const identityKey = computed(() => recordLinkKey.value ?? visibleColumns.value[0]?.key);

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
const headerActions = computed<OrielNode[]>(() => props.headerActions ?? []);
const hasBulkActions = computed(() => toolbarActions.value.some(nodeHasBulkAction));

// ADR-0040 S1: a checkbox column now has two independent reasons to exist. The
// bulk-action inference is unchanged, so every table shipped before this renders
// identically; selectable() is the second reason, for a table whose dispatch
// path is a plain toolbar action carrying the selection.
const hasSelection = computed(() => props.selectable === true || hasBulkActions.value);

// ADR-0040 S2: the reserved row key, read back as a predicate. Only a row the
// server refused carries it, so the absent case is the selectable one.
const unselectableKeys = computed(
    () => new Set(displayRows.value.filter((row) => row._selectable === false).map((row) => row._key)),
);
const isRowSelectable = (key: string): boolean => !unselectableKeys.value.has(key);

const selection = useOrielSelection(props, isRowSelectable);
const pageKeys = computed(() => displayRows.value.map((row) => row._key));
const headerState = computed(() => selection.pageState(pageKeys.value));

// The row-action and selection columns each widen the header, skeleton, and
// empty-state spans.
const columnSpan = computed(
    () => visibleColumns.value.length + (hasRecordActions.value ? 1 : 0) + (hasSelection.value ? 1 : 0),
);

// The footer summary rows (ADR-0034). Suppressed while loading, because a
// skeleton table has no settled values to total, and suppressed on an empty
// result, where a footer under nothing reads as a stray row.
const summaryRows = computed<TableSummaryRow[]>(() =>
    loading.value || displayRows.value.length === 0 ? [] : (props.summaries ?? []),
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

// A header follows its column's alignment (ADR-0024 note, 2026-07-25). D4 put
// alignment on the body cells only, so an alignEnd column painted a
// right-aligned number, and after ADR-0034 a right-aligned total, under a
// left-aligned header. Filament v5 aligns the header cell with the column
// (fi-align-end sets text-end on the header cell and justify-end on its sort
// button), so the same two classes ride the th. The header's own content is an
// inline-flex box, which text-align does position; it is switched to a
// full-width flex row for a non-start alignment so the sort button's justify
// decides where the label sits, exactly as v5 does.
function headerClass(column: TableColumn): string[] {
    return cellClass(column);
}

// The sort button's -mx-2 (in the template) cancels its own px-2 on both sides,
// so the label text sits on the cell's padding edge whichever way the column is
// aligned, while the hover affordance keeps a comfortable hit area. Filament
// reaches the same place with a p-0 sort button and no hover surface at all.
// One contiguous string per branch rather than an array of tokens: Tailwind does
// not run at build time here, so the host's scan of the built dist has to find
// these literals verbatim, and an array serializes as separate quoted tokens that
// the check:classes guard cannot match (found by that guard, once it was written
// correctly).
function headerContentClass(column: TableColumn): string {
    if (column.align === "center") {
        return "flex w-full justify-center";
    }

    if (column.align === "end") {
        return "flex w-full justify-end";
    }

    return "inline-flex";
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
// url is optional so the template can call this from the row-link branch,
// where the wrapper computed already guaranteed a url but TypeScript cannot
// narrow through it. An absent url falls through to the browser's own default.
function onRecordLinkClick(event: MouseEvent, url: string | undefined): void {
    if (props.recordUrlOpensInNewTab || url === undefined) {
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

        <!-- ADR-0044 H1. First, above the toolbar, and outside every branch
        below it: the region survives columns-layout mode and an empty table
        because it is chrome, not part of the row model. -->
        <OrielTableHeader
            v-if="heading !== undefined || description !== undefined || headerActions.length > 0"
            :heading="heading"
            :description="description"
            :actions="headerActions"
            :actions-position="headerActionsPosition"
            :selection-payload="selection.payload"
            :selection-count="selection.count.value"
        />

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
            :clear-selection="selection.clear"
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
            v-if="hasSelection && selection.count.value > 0"
            :count="selection.count.value"
            :total="selection.total.value"
            :mode="selection.mode.value"
            :all-selected="selection.allSelected.value"
            :can-select-all="selection.canSelectAll.value"
            :select-all-matching="selection.selectAllMatching"
            :clear-selection="selection.clear"
            :tr="tr"
        />

        <!--
          COLUMNS-LAYOUT MODE (ADR-0034 L1). No <table>, no <thead>, no cells:
          v5 leaves the table element entirely in this mode and renders a list
          of records, and a card list genuinely is not tabular data.

          Everything above this point is shared with the headed mode and is
          unconditional in v5 too: the toolbar, the search field, the filter
          trigger and chips, the selection banner. Everything below it
          (pagination) likewise. Only the body branch differs.
        -->
        <template v-if="isLayoutMode">
            <!--
              The sort control is the WHOLE sort affordance here, because the
              header that normally carries it does not exist. ADR-0034 recorded
              v5 as offering none; it renders exactly this, gated the same way.
            -->
            <!--
              The content header: select-all-on-page and the sort control, the
              two things that lost their home when the header row went away.

              The checkbox carries a VISIBLE label, which v5's does not. Left
              bare it sits immediately before the words "Sort by" and reads as a
              checkbox labelled "Sort by" — caught in the visual review, and the
              kind of defect an aria-label hides from axe precisely because the
              accessible name is already correct. The separator keeps the two
              groups from reading as one control.
            -->
            <div
                v-if="hasSelection || sortableColumns.length > 0"
                class="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border py-3"
                data-slot="table-layout-header"
            >
                <label v-if="hasSelection" class="flex items-center gap-2 text-sm text-muted-foreground">
                    <Checkbox
                        :model-value="headerState"
                        :aria-label="tr('selectPage', 'Select all on this page')"
                        data-slot="table-select-page"
                        @update:model-value="selection.togglePage(pageKeys)"
                    >
                        <Minus v-if="headerState === 'indeterminate'" class="size-3.5" />
                        <Check v-else class="size-3.5" />
                    </Checkbox>
                    <span>{{ tr('selectPage', 'Select all on this page') }}</span>
                </label>
                <OrielTableSortControl
                    v-if="sortableColumns.length > 0"
                    :columns="sortableColumns"
                    :sort="sort"
                    :set-sort="setSort"
                    :tr="tr"
                    :class="hasSelection ? 'border-l border-border pl-4' : undefined"
                />
            </div>

            <div v-if="loading" class="flex flex-col gap-4 py-4" data-slot="table-layout-list">
                <div v-for="n in skeletonRowCount" :key="`skeleton-${n}`" class="flex flex-col gap-2">
                    <Skeleton class="h-4 w-1/3" />
                    <Skeleton class="h-4 w-2/3" />
                </div>
            </div>
            <div v-else-if="displayRows.length === 0" class="py-10" data-slot="table-layout-empty">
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
            </div>
            <div v-else role="list" data-slot="table-layout-list">
                <OrielTableLayoutRow
                    v-for="row in displayRows"
                    :key="row._key"
                    :nodes="layoutNodes"
                    :row="row"
                    :record-link-key="recordLinkKey"
                    :identity-key="identityKey"
                    :open-in-new-tab="recordUrlOpensInNewTab"
                    :has-selection="hasSelection && row._selectable !== false"
                    :is-selected="selection.isSelected(row._key)"
                    :record-actions="recordActions"
                    :tr="tr"
                    :on-toggle-select="selection.toggle"
                    :on-record-link-click="onRecordLinkClick"
                    :on-row-click="onRowClick"
                />
            </div>
        </template>

        <Table v-else>
            <TableHeader>
                <TableRow ref="headerRowRef">
                    <TableHead v-if="hasSelection" class="w-10">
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
                        :class="headerClass(column)"
                        data-oriel-col
                        :data-oriel-col-key="column.key"
                        :data-oriel-reorderable="isReorderableColumn(column.key) ? '' : undefined"
                    >
                        <div class="items-center gap-1" :class="headerContentClass(column)">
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
                                class="-mx-2 inline-flex items-center gap-1 rounded-md px-2 py-1 hover:bg-muted"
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
                        <TableCell v-if="hasSelection">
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
                        <TableCell v-if="hasSelection" class="w-10" @click.stop>
                            <Checkbox
                                v-if="row._selectable !== false"
                                :model-value="selection.isSelected(row._key)"
                                :aria-label="tr('selectRow', 'Select row')"
                                data-slot="table-select-row"
                                @update:model-value="selection.toggle(row._key)"
                            />
                        </TableCell>
                        <!--
                          One wrapper per cell, chosen by wrapperFor(), which is
                          the only place in the renderer that decides this
                          (ADR-0033 L1/L2). Because the branches are exclusive
                          here and eligibility already excluded linked and
                          acting columns from carrying the row anchor, no wire
                          shape can nest an <a> or a <button> inside another.
                        -->
                        <TableCell v-for="column in visibleColumns" :key="column.key" :class="cellClass(column)">
                            <OrielTableCellContent
                                :column="column"
                                :row="row"
                                :record-link-key="recordLinkKey"
                                :identity-key="identityKey"
                                :open-in-new-tab="recordUrlOpensInNewTab"
                                :tr="tr"
                                :on-record-link-click="onRecordLinkClick"
                            />
                        </TableCell>
                        <OrielTableRowActionsCell
                            v-if="hasRecordActions"
                            :actions="recordActions"
                            :row-key="row._key"
                        />
                    </TableRow>
                </template>
            </TableBody>
            <OrielTableSummary
                :rows="summaryRows"
                :columns="visibleColumns"
                :has-selection="hasSelection"
                :has-record-actions="hasRecordActions"
                :tr="tr"
            />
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
