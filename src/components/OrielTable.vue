<script setup lang="ts">
import { router } from "@inertiajs/vue3";
import { toast } from "vue-sonner";
import { ArrowDown, ArrowUp, Check, ChevronDown, ChevronsUpDown, ChevronUp, GripVertical, Minus } from "@lucide/vue";
import { unrefElement } from "@vueuse/core";
import { useSortable } from "@vueuse/integrations/useSortable";
import type Sortable from "sortablejs";
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
    filterFields,
    isFilterActive,
    filterActiveCount,
    type FilterFields,
    type TableFilterState,
    type TableGroupDescriptor,
    type TableSummaryRow,
    type TableGroupOption,
    type TableGroupState,
    type TableSavedViews,
    type TableSearchState,
    type TableSortState,
    type RecordActionsPosition,
    useOrielTableState,
} from "@/composables/orielTableState";
import { useColumnManager } from "@/composables/orielColumnManager";
import { type RecordReorderEndpoint, useRecordReorder } from "@/composables/orielRecordReorder";
import { type SelectionPayload, useOrielSelection } from "@/composables/orielSelection";
import { useOrielDeferredRegistry } from "@/composables/orielDeferred";
import { useOrielPoll } from "@/composables/orielPoll";
import { resolveIcon } from "@/lib/iconRegistry";
import { nodeHasBulkAction } from "@/lib/bulkActions";
import { isEditableCell } from "@/lib/cellWrapper";
import {
    filtersBlockWidthClass,
    filtersVisibility,
    resolveFiltersFormColumns,
    resolveFiltersLayout,
} from "@/lib/filterFormClasses";
import { flattenLayoutColumns, type LayoutContainer, type LayoutNode } from "@/lib/layoutColumns";
import { panelClasses } from "@/lib/gridClasses";
import { recordLinkColumnKey } from "@/lib/recordLink";
import type { RowActionNode } from "@/lib/rowActions";
import { isInteractiveDescendant } from "@/lib/rowNavigation";
import type { TableTranslations } from "@/lib/tableTranslations";
import { isDev, type OrielNode } from "@/protocol";
import OrielTableFilterChips from "@/components/table/OrielTableFilterChips.vue";
import OrielTableColumnSearch from "@/components/table/OrielTableColumnSearch.vue";
import OrielTableEmptyState from "@/components/table/OrielTableEmptyState.vue";
import OrielTableFilters from "@/components/table/OrielTableFilters.vue";
import OrielTablePagination from "@/components/table/OrielTablePagination.vue";
import OrielTableCellContent from "@/components/table/OrielTableCellContent.vue";
import OrielTableLayoutRow from "@/components/table/OrielTableLayoutRow.vue";
import OrielTableRowActionsCell from "@/components/table/OrielTableRowActionsCell.vue";
import OrielTableSortControl from "@/components/table/OrielTableSortControl.vue";
import OrielTableHeader from "@/components/table/OrielTableHeader.vue";
import OrielTableSelectionBanner from "@/components/table/OrielTableSelectionBanner.vue";
import OrielTableGroupHeader from "@/components/table/OrielTableGroupHeader.vue";
import OrielTableSummaryRow from "@/components/table/OrielTableSummaryRow.vue";
import OrielTableSummary from "@/components/table/OrielTableSummary.vue";
import OrielTableToolbar from "@/components/table/OrielTableToolbar.vue";
import OrielTableViewNotice from "@/components/table/OrielTableViewNotice.vue";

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
    // ADR-0051 D3: this column gets its own search input, rendered in the
    // column-search <tr> rather than the header cell.
    individuallySearchable?: boolean;
    // ADR-0033: the editable block (present only when the author declared an
    // endpoint), the select/text-input config, and the per-cell link or action.
    editable?: { url: string; method?: string; disabled?: boolean; name?: string };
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
    // The per-column header and cell chrome (ADR-0082). `width` is a verbatim
    // CSS length on the header cell, `wrapHeader` is the heading's own opt-out
    // of nowrap (distinct from `wrap`, which is the cell's), `headerTooltip`
    // explains the column rather than the value, `disabledClick` takes the
    // cell's own link and the row anchor away, and `verticalAlignment` is the
    // cross-axis placement, absent at its `center` default.
    width?: string;
    wrapHeader?: boolean;
    headerTooltip?: string;
    disabledClick?: boolean;
    verticalAlignment?: string;
}

// ADR-0100 D4: a simple table carries no total or last page, and a cursor one
// no page number either; the pagination bar reads which it has.
interface TablePagination {
    page?: number;
    perPage: number | "all";
    total?: number;
    lastPage?: number;
    pageOptions: (number | "all")[];
    hasMorePages?: boolean;
    previousCursor?: string;
    nextCursor?: string;
}

// _url is the reserved ADR-0017 D5 sibling of _key: present only when the
// table's recordUrl() resolved a url for this row.
type TableRowData = Record<string, unknown> & {
    _key: string;
    _url?: string;
    _selectable?: boolean;
    /**
     * `recordClasses()` on the wire (ADR-0071), already RESOLVED: the server
     * ran the closure and flattened Filament's conditional class-array form, so
     * this is one class string or nothing.
     */
    _class?: string;
    /**
     * The keys of the row actions THIS row hides (ADR-0080 D1), the fifth and
     * newest reserved key. Absent means nothing is hidden, which is the same
     * minimisation `_selectable` uses.
     *
     * It exists because `recordActions` is serialized ONCE for the whole table
     * while a soft-delete action's visibility varies per record: Restore only
     * makes sense on a trashed row, Delete only on a live one. The server
     * resolves that per row and names what it hid; matching is by the action
     * node's own `key`, which the server has already proved present and unique
     * for any action that varies. A group whose every child was hidden for a
     * row is named here too, so this renderer never has to decide whether a
     * dropdown would open onto nothing.
     */
    _hiddenActions?: string[];
};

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
    // ADR-0082: a curated-registry icon name above the heading, and ordinary
    // Action nodes beneath the description. Both absent unless the author asked.
    emptyStateIcon?: string;
    /** ADR-0082's column-manager chrome, absent on a table that set none. */
    columnManager?: {
        deferred?: boolean;
        layout?: string;
        resetPosition?: string;
        columns?: number | Record<string, number>;
        triggerIcon?: string;
    };
    emptyStateActions?: OrielNode[];
    translations?: TableTranslations;
    recordUrlOpensInNewTab?: boolean;
    // ADR-0040 S1: the table asked for a checkbox column of its own. Absent
    // when a bulk action already implies one, which is why the flag is an
    // addition to the inference rather than a replacement for it.
    selectable?: boolean;
    // ADR-0040 T2: suppress the cross-page "Select all :total" offer.
    selectCurrentPageOnly?: boolean;
    // ADR-0098: the group checkbox is the only selection control.
    selectGroupsOnly?: boolean;
    // ADR-0071's cap. DECLARED HERE and not only on the composable's own prop
    // interface: `useOrielSelection(props, ...)` reads this component's resolved
    // props, and Vue exposes only what defineProps names, so an undeclared key
    // reaches the composable as undefined however faithfully the wire carried it.
    maxSelectableRecords?: number;
    // ADR-0055 D4/D5: the app-owned reorder endpoint, and whether the reader has
    // the mode switched on. Absent on every table that never declared one, which
    // is what keeps this additive.
    reorder?: RecordReorderEndpoint;
    // ADR-0071's RecordActionsPosition, four cases (its enum's docblock carries
    // the measurement that kills v5's fifth). Absent means the MODE's default,
    // which is what the core minimises against.
    recordActionsPosition?: RecordActionsPosition;
    /**
     * ADR-0071 amendment 2. Absent means the table resolved to the default its
     * POSITION implies, which the server minimises against, so this prop only
     * ever carries a deliberate choice by the author.
     */
    recordActionsAlignment?: string;
    // The ADR-0040 amendment: keep the selection across a search or filter change.
    keepSelectionWhenFiltered?: boolean;
    // deferFilters(false) on the wire: filters apply per change with no Apply
    // button; omitted means the deferred default (ADR-0030 D5).
    /**
     * `striped()` on the wire (ADR-0071): draw every SECOND row on a tinted
     * background. Absent means off, which is v5's default too.
     */
    striped?: boolean;
    liveFilters?: boolean;
    // ADR-0051 D2: the nine filter placements. Omitted for the default
    // dropdown. filtersFormColumns/filtersFormWidth ride the same ADR;
    // absent means "derive the layout's own default" and "unbounded"
    // respectively (resolved in resolveFiltersFormColumns/filtersBlockWidthClass).
    filtersLayout?: string;
    filtersFormColumns?: number | Record<string, number>;
    filtersFormWidth?: string;
    // ADR-0051 D3: the applied per-column search terms, keyed by column. Also
    // read by useOrielTableState (resetFilters) and useOrielSelection (the
    // query signature a search or filter change clears the selection on) —
    // both already fold it in; passing the whole `props` object into each is
    // what wires it, with no extra plumbing on either composable's call.
    columnSearches?: Record<string, string>;
    // ADR-0034 S4a: the footer summary rows, keyed by column so hiding or
    // reordering a column moves its summary with no server involvement.
    summaries?: TableSummaryRow[];
    // Record grouping (ADR-0058). Three keys, each absent on an ungrouped table:
    // the selector's choices, the ACTIVE grouping, and this page's runs.
    groupOptions?: TableGroupOption[];
    groupDirectionHidden?: boolean;
    group?: TableGroupState;
    groups?: TableGroupDescriptor[];
    // ADR-0098: while a group is active, each group is one summary row and no
    // record renders, so there is no header per run, no sort and no selection.
    groupsOnly?: boolean;
    // ADR-0034 L1: columns-layout mode. Set when any declared column is a
    // layout container, in which case `columns` carries a tree rather than a
    // flat list and the whole body renders as a record list instead of a table.
    columnsLayout?: boolean;
    // ADR-0026 D4: the survivors of the selection a bulk action just submitted.
    // Read by the selection composable, which REPLACES its own state with it.
    // Present only on the render that follows a handler which reconciled.
    reconciledSelection?: SelectionPayload;
    // Saved views (ADR-0069). Absent on every table that declared none.
    savedViews?: TableSavedViews;
    // Live loading (ADR-0094), in milliseconds. Absent unless the table asked,
    // and suppressed server-side while the reorder mode is on.
    pollingInterval?: number;
    // Filters chrome (ADR-0094). The trigger glyph rides only when it moved off
    // the renderer's own default; the label replaces its translation key in
    // place, so it needs no prop.
    filtersTriggerIcon?: string;
    hiddenFilterIndicators?: boolean;
    // ADR-0097: only "footer" rides; absent means v5's header.
    filtersResetPosition?: string;
    // ADR-0099: the records are withheld on this response and follow on load.
    // A string rather than a boolean, the trigger vocabulary a container's
    // marker and a region's `deferred` share.
    withheld?: "load";
}>();

// All URL query state (sort, page, per page, search, filters) and the universal
// page reset rule live in one composable (ADR-0012 D7). clearFilters clears the
// filters alone for the chip row; resetFilters clears search and filters for the
// filtered empty state. A single instance owns the state; its handlers are
// threaded into the toolbar, chip row, and pagination child regions.
const {
    regionName,
    scopedProps,
    loading,
    isSorted,
    toggleSort,
    setSort,
    setGroup,
    onPage,
    onPerPage,
    setReordering,
    setSearch,
    commitSearch,
    setFilter,
    applyFilters,
    resetFilters,
    clearFilters,
    setColumnSearch,
    applyView,
    clearView,
} = useOrielTableState(props);

// ADR-0099. A withheld table draws its chrome and the loading body it already
// has for a sort, so the reader sees exactly what a slow sort shows.
const isWithheld = computed(() => props.withheld !== undefined);
const bodyLoading = computed(() => loading.value || isWithheld.value);

// The trigger is a WATCH, never onMounted: a same-page action patches this
// table in place with preserveState, so a table withheld again by that
// response is never remounted (ADR-0099 member 11). `columns` is in the source
// because every response that changed the envelope brings a new array, which
// is how a table that is still withheld learns that a NEWER response re-drew
// it while its follow-up was in flight, and renews that follow-up.
const deferredRegistry = useOrielDeferredRegistry();

watch(
    () => [props.withheld, props.columns] as const,
    ([withheld], previous) => {
        const key = props.id;

        if (withheld === undefined || key === undefined) {
            if (key !== undefined) {
                deferredRegistry?.arrived(key);
            }

            return;
        }

        const only = scopedProps();

        if (deferredRegistry === undefined || only === undefined) {
            if (isDev()) {
                console.warn(`[oriel] The table "${key}" defers its loading outside an OrielPage, so nothing can fetch its records.`);
            }

            return;
        }

        deferredRegistry.request(key, only, previous !== undefined);
    },
    { immediate: true },
);

// A follow-up that Inertia cancelled (a visit leaving the path cancels every
// async request) is asked for again at the next response. Its node may see no
// change of its own, because Inertia keeps a deep-equal envelope's old object.
watch(
    () => deferredRegistry?.responses.value,
    () => {
        const key = props.id;
        const only = scopedProps();

        if (props.withheld !== undefined && key !== undefined && only !== undefined && deferredRegistry?.isOwed(key) === true) {
            deferredRegistry.request(key, only);
        }
    },
);

// Live loading (ADR-0094). The same composable Stat and Chart mount, over the
// region the state visit already resolved, so a poll and a sort can never
// address different props.
useOrielPoll(
    regionName,
    computed(() => props.pollingInterval),
);

// The collapsible toggle draws the same glyph the toolbar trigger does, so it
// reads the same wire key (ADR-0094).
const filtersTriggerIconComponent = computed(() => resolveIcon(props.filtersTriggerIcon ?? "list-filter"));

// A node owned string with its English tolerance fallback (ADR-0014).
function tr(key: keyof TableTranslations, fallback: string): string {
    return props.translations?.[key] ?? fallback;
}

const displayRows = computed<TableRowData[]>(() => props.rows ?? []);
// Capped at five regardless, so "all" needs no row count of its own here: the
// skeleton is a hint about shape, not a promise about how many rows land.
const skeletonRowCount = computed(() => {
    const perPage = props.pagination?.perPage;

    return typeof perPage === "number" ? Math.min(perPage, 5) : 5;
});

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

/**
 * The reader's live column state, for a save that opts into carrying it
 * (ADR-0069 D3). Read off the MANAGER rather than off localStorage, because the
 * manager is already the single source of truth for order and visibility and
 * reading the store directly would be a second answer to the same question.
 */
function currentColumnState(): { order: string[]; hidden: string[] } {
    return {
        order: manager.orderedColumns.value.map((column) => column.key),
        hidden: manager.orderedColumns.value.filter((column) => isHidden(column.key)).map((column) => column.key),
    };
}

/**
 * Mount order is load bearing (ADR-0069 D3). `hydrate()` restores the reader's
 * own stored chrome first, and an APPLIED VIEW carrying column state then wins
 * over it, which is the precedence D3 states: localStorage stays the zero-setup
 * default and a view is the opt-in server side. Because applyViewColumns writes
 * through the same refs the persistence watcher observes, the view's layout
 * BECOMES the reader's stored layout, so there is one answer afterwards rather
 * than two stores disagreeing on the next visit.
 */
onMounted(() => {
    manager.hydrate();

    const activeKey = props.savedViews?.active;

    if (activeKey === undefined) {
        return;
    }

    const applied = (props.savedViews?.items ?? []).find((item) => item.key === activeKey);

    if (applied?.columns !== undefined) {
        manager.applyViewColumns(applied.columns);
    }
});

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
//
// A groupsOnly() report (ADR-0098) renders no record, so it has nothing to select
// and draws no checkbox column, as v5's does (`index.blade.php:115`).
const isGroupsOnly = computed(() => props.groupsOnly === true);
const hasSelection = computed(() => !isGroupsOnly.value && (props.selectable === true || hasBulkActions.value));

// selectGroupsOnly() (ADR-0098) removes the two controls that select across
// groups in one click, the page checkbox and the "Select all" offer, and keeps
// the row and group checkboxes. Those are v5's seven sites, every one of them a
// page checkbox or the select-all link (`index.blade.php:819-1902`); v5's row
// checkbox does not read the flag (`:2351`).
// Withheld: v5 withholds select-all with the records, and a page of no rows has
// nothing for it to select (ADR-0099).
const hasPageCheckbox = computed(() => hasSelection.value && props.selectGroupsOnly !== true && !isWithheld.value);

// ADR-0040 S2: the reserved row key, read back as a predicate. Only a row the
// server refused carries it, so the absent case is the selectable one.
const unselectableKeys = computed(
    () => new Set(displayRows.value.filter((row) => row._selectable === false).map((row) => row._key)),
);
const isRowSelectable = (key: string): boolean => !unselectableKeys.value.has(key);

const selection = useOrielSelection(props, isRowSelectable);
const pageKeys = computed(() => displayRows.value.map((row) => row._key));

// ADR-0071's cap message, and it is the one place this member exceeds v5. At the
// cap a v5 reader gets a bare disabled checkbox: no lang key for it anywhere in
// the Filament packages, no `title` attribute anywhere in its 2650-line table
// view, and no tooltip. Here the disabled control SAYS why, as its accessible
// name and as its tooltip, so the explanation reaches a reader who cannot see it
// and one who can.
const capReachedLabel = computed(() =>
    tr("selectionCapReached", "Selection limit reached, :max maximum").replaceAll(
        ":max",
        String(selection.cap.value ?? ""),
    ),
);

// The select-all-on-page control's own name, which becomes the cap message when
// the click it offers is the one being refused.
const pageSelectLabel = computed(() =>
    selection.canToggle(pageKeys.value) ? tr("selectPage", "Select all on this page") : capReachedLabel.value,
);
const headerState = computed(() => selection.pageState(pageKeys.value));

// ---------------------------------------------------------------------------
// Record reordering (ADR-0055 D4/D5/D6)
// ---------------------------------------------------------------------------

// The mode is a query-string flag read back off the wire, never client state.
// Oriel has no component to hold a boolean in, and a URL-bound mode is shareable
// and survives the back button. The toggle below writes it through the same
// navigate() every sort, filter and page change uses.
const bodyRef = ref<HTMLElement | null>(null);
const reorderEndpoint = computed<RecordReorderEndpoint | undefined>(() => props.reorder);
const isReordering = computed(() => props.reorder?.active === true);

// THE DRAG HANDLE DISPLACES THE CHECKBOX (D5's matrix), rather than sitting
// beside it. One leading cell either way, so the header, the skeleton, the
// column-search row, the summary footer and the empty-state colspan all keep
// counting the same number of columns. Selection itself is NOT cleared: it
// survives the mode toggle, and only the bulk-action menu hides while the mode
// is on, because a reorder is not a bulk operation on the selection.
const hasReorderHandle = computed(() => isReordering.value);
const hasLeadingCell = computed(() => hasReorderHandle.value || hasSelection.value);

// ADR-0071's RecordActionsPosition. The DEFAULT IS MODE-DERIVED, which is v5's
// own shape (`Table/Concerns/HasRecordActions.php:112-125`, v5.7.6): a classic
// table trails its actions and a columns-layout row puts them after the content.
// The core minimises the prop against that same default, so an untouched table
// carries no key and this fallback is the whole contract.
const actionsPosition = computed<RecordActionsPosition>(
    () => props.recordActionsPosition ?? (isLayoutMode.value ? "after-content" : "after-columns"),
);

const actionsBeforeCells = computed(() => hasRecordActions.value && actionsPosition.value === "before-cells");
const actionsBeforeColumns = computed(() => hasRecordActions.value && actionsPosition.value === "before-columns");
const actionsAfterColumns = computed(() => hasRecordActions.value && actionsPosition.value === "after-columns");

// How many cells stand ahead of the data cells. This is what a group header has
// to skip, and it is the ONLY count the position changes: columnSpan below sums
// both extras and so is position independent by construction.
const leadingCellCount = computed(
    () => (hasLeadingCell.value ? 1 : 0) + (actionsBeforeCells.value || actionsBeforeColumns.value ? 1 : 0),
);

// A row's human identity for the announcements and the handle's accessible name.
// The same column the row anchor descends to (ADR-0017), so the name a screen
// reader hears for "row 3" is the text a sighted reader reads in it. A row whose
// identity column is empty falls back to its key, which is never pretty but is
// never ambiguous either.
function reorderLabelFor(key: string): string {
    const row = displayRows.value.find((candidate) => candidate._key === key);
    const value = identityKey.value === undefined ? undefined : row?.[identityKey.value];
    const text = typeof value === "object" && value !== null && "value" in value ? (value as { value: unknown }).value : value;

    return typeof text === "string" && text !== "" ? text : key;
}

const recordReorder = useRecordReorder({
    endpoint: () => reorderEndpoint.value,
    serverKeys: () => displayRows.value.map((row) => row._key),
    labelFor: reorderLabelFor,
    tr,
    onFailure: (failure) => {
        if (failure.expired) {
            toast.error(tr("editExpired", "Your session has expired. Reload the page and try again."));

            return;
        }

        // The server's own Notification wins when it sent one, exactly as the
        // cell edit's does: an app that speaks for itself must not be spoken
        // over (ADR-0033 D4).
        if (failure.spokenByServer) {
            return;
        }

        toast.error(tr("reorderRecordFailed", "Could not save the new order."), { description: failure.message });
    },
});

// The rows in the order the READER put them, which is the working order while a
// commit is in flight and the server's order at every other moment. Non-reorder
// tables never touch it, so their body renders straight off the wire.
const orderedRows = computed<TableRowData[]>(() => {
    if (!isReordering.value) {
        return displayRows.value;
    }

    const byKey = new Map(displayRows.value.map((row) => [row._key, row]));

    return recordReorder.order.value
        .map((key) => byKey.get(key))
        .filter((row): row is TableRowData => row !== undefined);
});

/** Writes the mode flag through the shared state machine, so it is namespaced like every other parameter. */
function toggleReordering(): void {
    setReordering(!isReordering.value);
}

// The pointer path (D1, elected at the V3 checkpoint): the same useSortable the
// ADR-0025 column drag uses, at the same version v5 itself bundles, with the same
// revert-then-drive-state shape. Sortable moves a <tr>, we read the new key order
// out of the DOM, put the node back so Vue's keyed render stays the single source
// of truth, and apply the order to state, which commits.
let rowDragOrigin: { item: HTMLElement; nextSibling: Node | null } | null = null;

useSortable(bodyRef, [], {
    handle: "[data-oriel-row-reorder-handle]",
    draggable: "[data-oriel-reorderable-row]",
    animation: 150,
    onStart: (event: Sortable.SortableEvent) => {
        rowDragOrigin = { item: event.item, nextSibling: event.item.nextSibling };
    },
    onUpdate: (event: Sortable.SortableEvent) => {
        const parent = event.from;
        const sequence = Array.from(parent.querySelectorAll<HTMLElement>("[data-oriel-reorderable-row]"))
            .map((element) => element.dataset.orielRowKey)
            .filter((key): key is string => typeof key === "string");

        if (rowDragOrigin !== null) {
            parent.insertBefore(rowDragOrigin.item, rowDragOrigin.nextSibling);
            rowDragOrigin = null;
        }

        recordReorder.applyOrder(sequence);
    },
});

/**
 * The ADR-0025 focus-follows-grip contract, ported to rows. A keyboard move
 * re-renders the body and relocates the moved <tr>, which drops focus off its
 * handle and strands the reader mid-move. Re-acquire it on the row's own handle,
 * keyed by row so focus rides the moved node.
 */
function handleRowReorderKeydown(event: KeyboardEvent, key: string): void {
    recordReorder.onReorderKeydown(event, key);

    if (event.defaultPrevented) {
        void nextTick(() => focusRowReorderHandle(key));
    }
}

/** The same re-acquisition after a move-up / move-down button press. */
function stepRow(key: string, direction: -1 | 1): void {
    recordReorder.step(key, direction);
    void nextTick(() => focusRowReorderHandle(key, direction));
}

function focusRowReorderHandle(key: string, direction?: -1 | 1): void {
    const body = unrefElement(bodyRef);
    const row = body?.querySelector<HTMLElement>(`[data-oriel-row-key="${CSS.escape(key)}"]`);
    const selector = direction === -1 ? "[data-oriel-row-reorder-up]" : direction === 1 ? "[data-oriel-row-reorder-down]" : "[data-oriel-row-reorder-handle]";

    // A row at an edge loses the button that moved it there (it is disabled), so
    // focus falls back to the grip rather than being dropped on the document.
    const target = row?.querySelector<HTMLElement>(selector);
    const usable = target !== null && target !== undefined && !(target as HTMLButtonElement).disabled ? target : row?.querySelector<HTMLElement>("[data-oriel-row-reorder-handle]");

    usable?.focus();
}

/**
 * A per-row accessible name carrying the row's own identity. A table of
 * identically named "Reorder" buttons is unusable to a screen reader, which is
 * the same reason the ADR-0033 editable cell composes its name from the record.
 */
function rowReorderAria(key: "reorderRecord" | "reorderRecordUp" | "reorderRecordDown", fallback: string, rowKey: string): string {
    return tr(key, fallback).replaceAll(":label", reorderLabelFor(rowKey));
}

/**
 * A navigable row is clickable, EXCEPT while reordering: a row anchor and a drag
 * gesture on the same element fight each other, and a reader who nudges a row
 * would navigate away from the table they were sorting.
 */
function rowClass(row: TableRowData, rowIndex: number): string | undefined {
    // The stripe rides EVERY state, including the reorder mode: it is the
    // table's own alternation and a reader loses their place in the rows if it
    // disappears while they drag. `bg-muted/40` is deliberately weaker than the
    // hover and selection fills, both of which carry a pseudo-class or data
    // attribute and so win the cascade over a bare utility without needing any
    // ordering luck.
    const classes: string[] = stripedRows.value.has(rowIndex) ? ["bg-muted/40"] : [];

    // The author's own classes, LAST of the three sources so a deliberate
    // per-row treatment wins over the stripe it shares a row with. It is bound
    // through Vue's class binding like every other class here, which escapes
    // the value: a record-derived class name cannot break out of the attribute.
    const authored = typeof row._class === "string" && row._class !== "" ? [row._class] : [];

    if (isReordering.value) {
        // AN OUTLINE, NOT A BACKGROUND, and axe is what settled it. A `bg-muted`
        // lift indicator changes the backdrop under everything in the row, and on
        // a table carrying a destructive row action that took the button's
        // contrast from passing to 4.17:1 against the muted fill. An outline sits
        // outside the content box and changes no computed contrast at all, while
        // still reading as "this row is lifted" in both modes.
        if (recordReorder.grabbedKey.value === row._key) {
            classes.push("outline", "outline-2", "-outline-offset-2", "outline-ring");
        }

        return [...classes, ...authored].join(" ") || undefined;
    }

    if (row._url !== undefined) {
        classes.push("cursor-pointer", "hover:bg-muted", "dark:hover:bg-muted/50");
    }

    return [...classes, ...authored].join(" ") || undefined;
}

// The row-action and selection columns each widen the header, skeleton, and
// empty-state spans. The reorder handle displaces the checkbox rather than
// adding to it, so the leading cell is counted once for either.
const columnSpan = computed(
    () => visibleColumns.value.length + (hasRecordActions.value ? 1 : 0) + (hasLeadingCell.value ? 1 : 0),
);

// ---------------------------------------------------------------------------
// Record grouping (ADR-0058)
// ---------------------------------------------------------------------------

// The server hands over finished descriptors, so the client derives nothing: no
// title, no boundary, no collapse key. That is D1's whole point — a title can
// come from a getTitleFromRecordUsing() closure, and a closure cannot travel, so
// derivation is server work by construction rather than by preference.
//
// What IS computed here is the inverse index the template needs: which row index
// opens which run, and which run every row belongs to. Both fall out of walking
// the descriptors' counts once.
const groupedRows = computed(() => {
    const headerAt = new Map<number, TableGroupDescriptor>();
    const keyAt = new Map<number, string>();
    // ADR-0097 D3: the row index a group's summary follows, for the runs the
    // server gave one (a group continuing onto the next page has none yet).
    const summaryAfter = new Map<number, TableGroupDescriptor>();

    let index = 0;

    for (const descriptor of props.groups ?? []) {
        headerAt.set(index, descriptor);

        for (let offset = 0; offset < descriptor.count; offset++) {
            keyAt.set(index + offset, descriptor.key);
        }

        if (descriptor.summary !== undefined && descriptor.count > 0) {
            summaryAfter.set(index + descriptor.count - 1, descriptor);
        }

        index += descriptor.count;
    }

    return { headerAt, keyAt, summaryAfter };
});

const isGrouped = computed(() => (props.groups?.length ?? 0) > 0 && !isReordering.value);

/**
 * Which row indexes carry the stripe (ADR-0071), computed once per render
 * rather than per row.
 *
 * v5's rule, ported exactly: the flag starts FALSE and flips after each row
 * closes, so the first row is bare and the second is tinted, and it RESETS at
 * every group header so each group starts bare again
 * (`tables/resources/views/index.blade.php:1999,2207,2436` at v5.7.6). Reset at
 * the header rather than a global alternation is what keeps a two-row group
 * from reading as though its second row were selected.
 *
 * A collapsed group's rows are counted even though they are not rendered, which
 * is invisible by construction: the count only feeds the alternation INSIDE the
 * group, and the next group resets regardless.
 */
const stripedRows = computed<Set<number>>(() => {
    const striped = new Set<number>();

    if (props.striped !== true) {
        return striped;
    }

    const headers = groupedRows.value.headerAt;
    let tinted = false;

    for (let index = 0; index < orderedRows.value.length; index++) {
        if (isGrouped.value && headers.get(index) !== undefined) {
            tinted = false;
        }

        if (tinted) {
            striped.add(index);
        }

        tinted = !tinted;
    }

    return striped;
});

// The reader's collapse toggles, stored as the DELTA from what the server
// declared rather than as absolute state — the discipline OrielSection's
// persisted collapse already established. It means collapsedGroupsByDefault()
// changing on the server does not leave the client asserting a stale absolute.
//
// Purely in memory, and no request (D5). v5's is the same: `groupVisibility` is a
// plain Alpine array with no localStorage, no sessionStorage and no $persist
// behind it, so its collapse dies on reload too.
const collapseToggled = ref(new Set<string>());

function isGroupCollapsed(key: string): boolean {
    const toggled = collapseToggled.value.has(key);

    return props.group?.collapsedByDefault === true ? !toggled : toggled;
}

function toggleGroup(key: string): void {
    const next = new Set(collapseToggled.value);

    if (next.has(key)) {
        next.delete(key);
    } else {
        next.add(key);
    }

    collapseToggled.value = next;
}

// Picking a different group resets the folds, which v5 also does
// (x-on:change="resetCollapsedGroups()"). Without this the toggles would survive
// the visit — navigate() preserves component state — and a key from the old
// grouping could collide with one from the new.
watch(
    () => props.group?.key,
    () => {
        collapseToggled.value = new Set();
    },
);

function isRowCollapsed(rowIndex: number): boolean {
    if (!isGrouped.value) {
        return false;
    }

    const key = groupedRows.value.keyAt.get(rowIndex);

    return key !== undefined && isGroupCollapsed(key);
}

// The group checkbox selects the WHOLE group across every page (ADR-0098), v5's
// default: the server sends the group's keys, and they join the selection the
// table already holds through togglePage(), into the explicit list or out of the
// except-list, so the ADR-0022 envelope needs no third mode. Without them
// (selectCurrentPageOnly(), or a records() table) it covers the rows rendered
// here, which is every row of the group on a single-page source.
function groupSelectionKeys(groupKey: string): string[] {
    const whole = props.groups?.find((descriptor) => descriptor.key === groupKey)?.keys;

    if (whole !== undefined) {
        return whole;
    }

    const keys: string[] = [];

    orderedRows.value.forEach((row, index) => {
        if (groupedRows.value.keyAt.get(index) === groupKey && isRowSelectable(row._key)) {
            keys.push(row._key);
        }
    });

    return keys;
}

function groupSelectState(groupKey: string): boolean | "indeterminate" | null {
    // No group checkbox at a cap of one, which is v5's radio mode: every group
    // checkbox there sits inside `@if ($maxSelectableRecords !== 1)`
    // (`index.blade.php:2159`), and one click would otherwise select a whole
    // group the server then refuses (found by the ADR-0098 review).
    if (!hasSelection.value || selection.cap.value === 1) {
        return null;
    }

    const keys = groupSelectionKeys(groupKey);

    return keys.length === 0 ? null : selection.pageState(keys);
}

function toggleGroupSelection(groupKey: string): void {
    selection.togglePage(groupSelectionKeys(groupKey));
}

// The cap message when this group's click is the one the cap refuses, v5's
// `x-bind:disabled` on the group checkbox (`index.blade.php:2170-2175`).
function groupSelectRefusedLabel(groupKey: string): string | undefined {
    return selection.canToggle(groupSelectionKeys(groupKey)) ? undefined : capReachedLabel.value;
}

// A groupsOnly() report's rows: every group the server summarized, which in this
// mode is every group, because the server names each summarized column on every
// row, empty where nothing came out (ADR-0098 review).
const groupsOnlyRows = computed(() =>
    isGroupsOnly.value ? (props.groups ?? []).filter((descriptor) => descriptor.summary !== undefined) : [],
);
const hasNoRows = computed(() => (isGroupsOnly.value ? groupsOnlyRows.value.length === 0 : displayRows.value.length === 0));

// The footer summary rows (ADR-0034). Suppressed while loading, because a
// skeleton table has no settled values to total, and suppressed on an empty
// result, where a footer under nothing reads as a stray row.
const summaryRows = computed<TableSummaryRow[]>(() =>
    bodyLoading.value || hasNoRows.value ? [] : (props.summaries ?? []),
);

const filters = computed<TableFilterState[]>(() => props.filters ?? []);
// The badge counts active filters, not active values (ADR-0030 D6): a
// multiple() filter with three values contributes one.
const appliedFilterCount = computed(() => filters.value.filter(isFilterActive).length);
// The trigger's badge follows v5 since ADR-0097 D2: each filter's own count,
// so it agrees with the chips the server wrote rather than with applied state.
const activeFilterCount = computed(() => filters.value.reduce((total, filter) => total + filterActiveCount(filter), 0));

// A no-results state is distinct from the true empty state (ADR-0012 D6): it
// appears when a search or a filter is active but matched nothing, and it offers
// a reset.
const isFiltered = computed(() => (props.search?.value ?? "") !== "" || appliedFilterCount.value > 0);

// The filter type vocabulary every mounter of the shared filter-form body
// tolerates (ADR-0030 D6, re-affirmed as a per-mounter decision by ADR-0051):
// the untyped select (single or multiple) plus the discriminated ternary and
// base shapes. A schema-carrying filter (ADR-0051 D1) keeps whatever type it
// always had, so it needs no separate entry. An unknown type is dev-warned
// and skipped (ADR-0002). This used to live in OrielTableToolbar.vue alone;
// it moved here because the toolbar's popover is no longer the only mount
// site — six of the nine ADR-0051 placements render OrielTableFilters
// directly from this component's own template.
// ADR-0054 adds the fourth. It is listed rather than let through by the
// schema-presence branch below it, because this allowlist is the deliberate
// gate the ADR-0051 filter surface put in front of "a type this renderer has
// never heard of": a query builder renders because this renderer knows what one
// is, not because it happened to arrive carrying a schema.
const KNOWN_FILTER_TYPES = [undefined, "ternary", "base", "query-builder"];
const supportedFilters = computed(() => filters.value.filter((filter) => KNOWN_FILTER_TYPES.includes(filter.type)));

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

// ADR-0051 D2: the nine filter placements, resolved to a concrete layout
// (dropdown, absent a wire value, matching Filament's own default).
const filtersLayout = computed(() => resolveFiltersLayout(props.filtersLayout));

// One boolean serves the two overlays (popover/dialog open state) and the
// three collapsible variants (block shown/hidden), because exactly one of
// the nine placements is ever active for a given table render.
const filtersOpen = ref(false);

function setFiltersOpen(open: boolean): void {
    filtersOpen.value = open;
}

// Whether this layout's content is currently visible at all (filtersVisibility
// folds in which layouts gate their content behind filtersOpen, and which
// render it unconditionally).
const filtersVisible = computed(() => filtersVisibility(filtersLayout.value, filtersOpen.value));

// The shared pending-filters buffer (ADR-0030 D5, re-keyed by ADR-0051
// D1/D4a): every control writes its verdict here as a FIELD MAP, one entry
// per Filament field name. Deferred mode applies the whole buffer on Apply;
// live mode navigates per change. Lifted out of OrielTableToolbar.vue
// (ADR-0051 D2): three of the nine placements read and write it from outside
// that component's template, so it cannot live only where the dropdown's
// popover used to keep it.
const pendingFilters = ref<Record<string, FilterFields>>({});

function seedPendingFilters(): void {
    const pending: Record<string, FilterFields> = {};

    for (const filter of supportedFilters.value) {
        pending[filter.name] = filterFields(filter);
    }

    pendingFilters.value = pending;
}

// Reseeds from the applied wire state every time this layout's content
// becomes visible — the dropdown/modal's open transition, a collapsible
// block's expand, or (for the six always-visible layouts, where
// filtersVisible never changes) once, on mount.
watch(filtersVisible, (visible) => {
    if (visible) {
        seedPendingFilters();
    }
}, { immediate: true });

// Rewrites one filter's whole field map — never merges into the prior one,
// matching how the state composable's setFilter()/applyFilters() replace a
// filter's whole query-string subtree — and, under live filters, applies it
// immediately.
//
// Mutates the key IN PLACE rather than replacing the whole pendingFilters
// object: OrielTableFilters holds the same reactive object by reference in
// its `pending` prop, and a wholesale replace would only reach it on the next
// render, which Vue batches. A checkbox group toggled twice with no `await`
// between the two DOM events would read the FIRST toggle's write through a
// still-stale prop and clobber it, losing the first member. An in-place
// write on the shared object is visible to the next read immediately, with
// no render in between to wait for.
function setPendingFilter(name: string, fields: FilterFields): void {
    pendingFilters.value[name] = fields;

    if (props.liveFilters === true) {
        setFilter(name, fields);
    }
}

// Applies the buffer and, for the two overlay placements only, closes the
// popover/dialog: an always-visible or collapsible block has no such
// "closes on apply" affordance in v5 either, so it stays open.
function onApplyFilters(): void {
    applyFilters({ ...pendingFilters.value });

    if (filtersLayout.value === "dropdown" || filtersLayout.value === "modal") {
        filtersOpen.value = false;
    }
}

// The filter form's own Reset is an immediate, complete intent covering
// search and filters together (ADR-0012 D6 scope), unchanged by ADR-0051; the
// local buffer clears with it so a still-open or always-visible form reflects
// the reset at once rather than waiting for the next visible-transition reseed.
function onResetFiltersBuffer(): void {
    pendingFilters.value = Object.fromEntries(supportedFilters.value.map((filter) => [filter.name, {}]));
    resetFilters();
}

// The resolved filtersFormColumns (ADR-0051 D2): an author's own setting
// always wins, otherwise the layout family's own default. Passed straight
// through to every OrielTableFilters mount's own `columns` prop.
const resolvedFiltersFormColumns = computed(() => resolveFiltersFormColumns(filtersLayout.value, props.filtersFormColumns));

// The props every direct OrielTableFilters mount in THIS component's own
// template shares (the seven block placements; the toolbar builds its own
// equivalent for the dropdown/modal pair it owns).
const filtersFormProps = computed(() => ({
    filters: supportedFilters.value,
    pending: pendingFilters.value,
    setPending: setPendingFilter,
    liveFilters: props.liveFilters === true,
    appliedFilterCount: appliedFilterCount.value,
    onApply: onApplyFilters,
    onReset: onResetFiltersBuffer,
    tr,
    columns: resolvedFiltersFormColumns.value,
    resetPosition: props.filtersResetPosition,
}));

// before-content/after-content's own width bound (ADR-0051 D2); unbounded
// (no class at all) when filtersFormWidth is absent, which core never sends
// for the three always-visible layouts and need not send for these two either.
const filtersBlockWidth = computed(() => filtersBlockWidthClass(props.filtersFormWidth));

// The column-search row (ADR-0051 D3): shown whenever any VISIBLE column
// carries individuallySearchable, regardless of whether any row matched.
// Columns-layout mode renders no <table> at all (ADR-0034 L1), so this row
// has nowhere to go there; it is scoped to the headed branch's own template
// below rather than gated by an extra flag here, which is the same choice
// the header row and every other <table>-only region already made.
const hasColumnSearch = computed(() => visibleColumns.value.some((column) => column.individuallySearchable === true));

function ariaSort(key: string): "ascending" | "descending" | "none" {
    if (!isSorted(key)) {
        return "none";
    }

    return props.sort?.direction === "asc" ? "ascending" : "descending";
}

// Column-wide presentation (ADR-0024 D4): alignment and wrap ride the column
// definition and apply to every cell in the column, so they live on the cell
// element rather than the cell content (which OrielTableCell owns).
// The horizontal alignment both a body cell and its heading take, so the two
// cannot drift apart.
function alignClass(column: TableColumn): string[] {
    if (column.align === "center") {
        return ["text-center"];
    }

    if (column.align === "end") {
        return ["text-right"];
    }

    return [];
}

// The cross-axis placement of a cell's content (ADR-0082). `center` is the
// vendored <td>'s own `align-middle`, so it carries no class and no wire key.
const VERTICAL_ALIGN: Record<string, string> = {
    start: "align-top",
    end: "align-bottom",
};

function cellClass(column: TableColumn): string[] {
    const classes = alignClass(column);

    if (column.wrap) {
        classes.push("whitespace-normal", "break-words");
    }

    const vertical = column.verticalAlignment === undefined ? undefined : VERTICAL_ALIGN[column.verticalAlignment];

    if (vertical !== undefined) {
        classes.push(vertical);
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
// A HEADING wraps on its own flag, never on the cell's (ADR-0082). This used to
// return cellClass() whole, which made wrap() wrap the heading too; v5 keeps the
// two apart (`fi-wrapped` on the header cell comes from canHeaderWrap() alone,
// index.blade.php:1791 at v5.8.2) and so does this now. Vertical alignment is
// likewise a CELL property in v5 and never reaches the heading.
function headerClass(column: TableColumn): string[] {
    const classes = alignClass(column);

    if (column.wrapHeader) {
        classes.push("whitespace-normal", "break-words");
    }

    return classes;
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
    if (isReordering.value || row._url === undefined || isInteractiveDescendant(event.target)) {
        return;
    }

    navigateToRecord(row._url);
}
</script>

<template>
    <div :aria-busy="bodyLoading || undefined">
        <div class="sr-only" role="status" aria-live="assertive" data-slot="table-reorder-live">{{ announcement }}</div>

        <!-- ADR-0099: v5's loading announcement, which the table's own loading
        body never had. Present from first paint and only written into, the
        condition for a live region to be observed at all. -->
        <div class="sr-only" role="status" aria-live="polite" data-slot="table-loading-live">{{ isWithheld ? tr('loading', 'Loading...') : '' }}</div>

        <!-- The RECORD reorder's own live region (ADR-0055 D6), separate from the
        ADR-0025 column one above. Two regions rather than one shared string,
        because the two reorders can be announced in the same session and a
        single node would have to be cleared between them to re-announce the same
        text. Both exist in the DOM from first paint and are only ever written
        into, which is the documented condition for a live region to be observed
        at all. -->
        <div class="sr-only" role="status" aria-live="assertive" data-slot="table-record-reorder-live">{{ recordReorder.announcement.value }}</div>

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

        <!-- above-content / above-content-collapsible (ADR-0051 D2): between
        the header region and the toolbar. The collapsible variant renders its
        OWN inline toggle (v5's own choice, not the toolbar trigger, which
        renders no trigger at all for this family), which is also this
        control's whole accessible name, so the block passes no separate
        heading; the plain variant has no toggle of any kind, so it names
        itself with one instead. -->
        <div
            v-if="filtersLayout === 'above-content' || filtersLayout === 'above-content-collapsible'"
            data-slot="table-filters-block"
            data-placement="above-content"
            class="mb-4 flex flex-col gap-2"
        >
            <button
                v-if="filtersLayout === 'above-content-collapsible'"
                type="button"
                data-slot="table-filters-toggle"
                class="inline-flex w-fit items-center gap-1.5 rounded-md px-2 py-1 text-sm font-medium text-foreground hover:bg-muted"
                :aria-expanded="filtersOpen"
                @click="setFiltersOpen(!filtersOpen)"
            >
                <component :is="filtersTriggerIconComponent" class="size-4" />
                {{ tr('filters', 'Filters') }}
                <ChevronDown v-if="!filtersOpen" class="size-3.5" />
                <ChevronUp v-else class="size-3.5" />
            </button>
            <div v-if="filtersVisible" :class="panelClasses()">
                <OrielTableFilters
                    v-bind="filtersFormProps"
                    :heading="filtersLayout === 'above-content' ? tr('filters', 'Filters') : undefined"
                />
            </div>
        </div>

        <OrielTableViewNotice v-if="props.savedViews !== undefined" :saved-views="props.savedViews" :tr="tr" />

        <OrielTableToolbar
            v-if="search?.enabled || filters.length > 0 || toolbarActions.length > 0 || isManageable || reorderEndpoint !== undefined || (groupOptions?.length ?? 0) > 0 || props.savedViews !== undefined"
            :search="search"
            :filters="supportedFilters"
            :active-filter-count="activeFilterCount"
            :applied-filter-count="appliedFilterCount"
            :live-filters="liveFilters === true"
            :filters-layout="filtersLayout"
            :filters-open="filtersOpen"
            :set-filters-open="setFiltersOpen"
            :pending-filters="pendingFilters"
            :set-pending-filter="setPendingFilter"
            :on-apply-filters="onApplyFilters"
            :on-reset-filters="onResetFiltersBuffer"
            :filters-form-columns="resolvedFiltersFormColumns"
            :filters-form-width="filtersFormWidth"
            :set-search="setSearch"
            :commit-search="commitSearch"
            :tr="tr"
            :toolbar-actions="toolbarActions"
            :selection-count="selection.count.value"
            :selection-payload="selection.payload"
            :clear-selection="selection.clear"
            :reorderable="reorderEndpoint !== undefined"
            :reorder-active="isReordering"
            :on-toggle-reorder="toggleReordering"
            :reorder-icon="reorder?.icon"
            :filters-trigger-icon="props.filtersTriggerIcon"
            :filters-reset-position="props.filtersResetPosition"
            :reorder-active-icon="reorder?.activeIcon"
            :column-manager-active="isManageable"
            :column-manager-columns="toggleableColumns"
            :column-manager-chrome="columnManager"
            :is-column-hidden="isHidden"
            :toggle-column="toggle"
            :reset-columns="reset"
            :group-options="groupOptions"
            :group-direction-hidden="groupDirectionHidden"
            :group="group"
            :set-group="setGroup"
            :saved-views="props.savedViews"
            :saved-views-can-persist-columns="isManageable"
            :saved-views-column-state="currentColumnState"
            :apply-view="applyView"
            :clear-view="clearView"
        />

        <!--
            ADR-0094. hiddenFilterIndicators() suppresses the chip row and
            nothing else: the trigger's active count is client-derived and stays,
            which is NARROWER than v5's flag, and deliberately so — v5's hides
            three indicator sources and Oriel has only this one, the search term
            never having been a chip here (ADR-0012 A2).
        -->
        <OrielTableFilterChips
            v-if="!props.hiddenFilterIndicators"
            :filters="filters"
            :set-filter="setFilter"
            :clear-filters="clearFilters"
            :tr="tr"
        />

        <OrielTableSelectionBanner
            v-if="hasSelection && !isWithheld && selection.count.value > 0"
            :count="selection.count.value"
            :total="selection.total.value"
            :mode="selection.mode.value"
            :all-selected="selection.allSelected.value"
            :can-select-all="selection.canSelectAll.value && props.selectGroupsOnly !== true"
            :select-all-matching="selection.selectAllMatching"
            :clear-selection="selection.clear"
            :tr="tr"
        />

        <!-- before-content / before-content-collapsible (ADR-0051 D2): a
        width-bounded block BEFORE the table body, as its own sibling of the
        table container. Both variants share the toolbar's trigger; the
        collapsible one toggles this block through it, the plain one renders
        an always-visible block beside a trigger that names the affordance
        without toggling anything (v5's own hasFiltersTrigger formula does
        not distinguish the two, ADR-0051 D2). -->
        <div
            v-if="(filtersLayout === 'before-content' || filtersLayout === 'before-content-collapsible') && filtersVisible"
            data-slot="table-filters-block"
            data-placement="before-content"
            :class="[panelClasses(), filtersBlockWidth, 'mb-4']"
        >
            <OrielTableFilters v-bind="filtersFormProps" />
        </div>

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
                <label v-if="hasPageCheckbox" class="flex items-center gap-2 text-sm text-muted-foreground">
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

            <div v-if="bodyLoading" class="flex flex-col gap-4 py-4" data-slot="table-layout-list">
                <div v-for="n in skeletonRowCount" :key="`skeleton-${n}`" class="flex flex-col gap-2">
                    <Skeleton class="h-4 w-1/3" />
                    <Skeleton class="h-4 w-2/3" />
                </div>
            </div>
            <div v-else-if="displayRows.length === 0" class="py-10" data-slot="table-layout-empty">
                <OrielTableEmptyState
                    :is-filtered="isFiltered"
                    :heading="emptyStateHeading"
                    :description="emptyStateDescription"
                    :icon="emptyStateIcon"
                    :actions="emptyStateActions"
                    :tr="tr"
                    :on-reset="resetFilters"
                />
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
                    :record-actions-alignment="recordActionsAlignment"
                    :actions-before-columns="actionsPosition === 'before-columns'"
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
                    <!-- The reorder handle DISPLACES the checkbox (ADR-0055 D5),
                    so the leading cell is one cell either way and every span that
                    counts columns keeps counting the same number. The header cell
                    is deliberately empty and not a <th> with a label: the column
                    holds a per-row control whose own accessible name names the
                    row, so a column heading would be read before every one of
                    them and say nothing. -->
                    <!-- The actions cell sits in ONE of three slots
                    (ADR-0071's RecordActionsPosition), so it is written out
                    three times rather than moved by a class: a <td> order is
                    document order, and reordering with CSS would leave the
                    accessibility tree and the tab order reading the old one. -->
                    <TableHead v-if="actionsBeforeCells" class="w-0 whitespace-nowrap" data-oriel-actions-header>
                        <span class="sr-only">{{ tr('actions', 'Actions') }}</span>
                    </TableHead>
                    <TableHead v-if="hasReorderHandle" class="w-10" data-slot="table-reorder-header" />
                    <TableHead v-else-if="hasSelection" class="w-10">
                        <Checkbox
                            v-if="hasPageCheckbox"
                            :model-value="headerState"
                            :aria-label="pageSelectLabel"
                            :title="selection.canToggle(pageKeys) ? undefined : capReachedLabel"
                            :disabled="!selection.canToggle(pageKeys)"
                            data-slot="table-select-page"
                            @update:model-value="selection.togglePage(pageKeys)"
                        >
                            <Minus v-if="headerState === 'indeterminate'" class="size-3.5" />
                            <Check v-else class="size-3.5" />
                        </Checkbox>
                    </TableHead>
                    <TableHead v-if="actionsBeforeColumns" class="w-0 whitespace-nowrap" data-oriel-actions-header>
                        <span class="sr-only">{{ tr('actions', 'Actions') }}</span>
                    </TableHead>
                    <TableHead
                        v-for="column in visibleColumns"
                        :key="column.key"
                        :aria-sort="ariaSort(column.key)"
                        :class="headerClass(column)"
                        :style="column.width ? { width: column.width } : undefined"
                        :title="column.headerTooltip"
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
                            <!-- The sort control is SUPPRESSED while the reorder
                            mode is on (ADR-0055 D5). The server has already
                            forced the order to the sequence column and dropped
                            the reader's sort, so a header that still offered to
                            sort would be offering something the next render
                            ignores. v5 suppresses the same control the same way,
                            gating isColumnSortable on the mode
                            (index.blade.php:1749, v5.7.6). The heading itself
                            stays, as plain text, so the column is still named. -->
                            <!-- Suppressed in a groupsOnly() report too (ADR-0098):
                            there is no record for a sort to order, and v5
                            ignores the sort in that mode while still drawing
                            the control (`Concerns/CanSortRecords.php:80`). -->
                            <button
                                v-if="column.sortable && !isReordering && !isGroupsOnly"
                                type="button"
                                data-slot="table-sort-column"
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
                    <TableHead v-if="actionsAfterColumns" class="text-right" data-oriel-actions-header>
                        <span class="sr-only">{{ tr('actions', 'Actions') }}</span>
                    </TableHead>
                </TableRow>
                <!--
                  The per-column search row (ADR-0051 D3), one <td>-shaped cell
                  per rendered column, rendered even when there are zero rows so
                  a search that matches nothing keeps its inputs.

                  DIVERGENCE from v5, deliberate. v5 puts this row inside
                  <tbody> as its first child (index.blade.php:1932-1995), which
                  makes a row of CHROME indistinguishable from a record: every
                  `tbody tr:first-child` selector silently starts pointing at
                  the inputs instead of the first record, and anything counting
                  rows (assistive tech announcing "row 1 of N" included) counts
                  one that holds no data. It lives in <thead> here, which is
                  where a per-column filter row conventionally sits and which
                  keeps "the first row of the body" meaning the first record for
                  every consumer. The cells stay <th>-free: they are ordinary
                  cells in a header row, carrying no column scope of their own.

                  The leading selection cell and trailing actions cell mirror
                  the counts the data row emits, so this row cannot go out of
                  alignment with it if either ever changes.

                  Columns-layout mode renders no <table> at all (ADR-0034 L1),
                  so this row has no home there; that branch never reaches this
                  template.
                -->
                <TableRow v-if="hasColumnSearch" data-slot="table-column-search-row">
                    <TableCell v-if="actionsBeforeCells" class="w-0" />
                    <TableCell v-if="hasLeadingCell" class="w-10" />
                    <TableCell v-if="actionsBeforeColumns" class="w-0" />
                    <TableCell v-for="column in visibleColumns" :key="`search-${column.key}`">
                        <OrielTableColumnSearch
                            v-if="column.individuallySearchable"
                            :column-key="column.key"
                            :column-label="column.label ?? column.key"
                            :term="columnSearches?.[column.key] ?? ''"
                            :tr="tr"
                            :set-column-search="setColumnSearch"
                        />
                    </TableCell>
                    <TableCell v-if="actionsAfterColumns" />
                </TableRow>
            </TableHeader>
            <TableBody ref="bodyRef">
                <template v-if="bodyLoading">
                    <TableRow v-for="n in skeletonRowCount" :key="`skeleton-${n}`">
                        <TableCell v-if="actionsBeforeCells" class="w-0">
                            <Skeleton class="h-4 w-10" />
                        </TableCell>
                        <TableCell v-if="hasLeadingCell">
                            <Skeleton class="h-4 w-4" />
                        </TableCell>
                        <TableCell v-if="actionsBeforeColumns" class="w-0">
                            <Skeleton class="h-4 w-10" />
                        </TableCell>
                        <TableCell v-for="column in visibleColumns" :key="column.key">
                            <Skeleton class="h-4 w-full" />
                        </TableCell>
                        <TableCell v-if="actionsAfterColumns">
                            <Skeleton class="h-4 w-full" />
                        </TableCell>
                    </TableRow>
                </template>
                <TableEmpty v-else-if="hasNoRows" :colspan="columnSpan">
                    <OrielTableEmptyState
                        :is-filtered="isFiltered"
                        :heading="emptyStateHeading"
                        :description="emptyStateDescription"
                        :icon="emptyStateIcon"
                        :actions="emptyStateActions"
                        :tr="tr"
                        :on-reset="resetFilters"
                    />
                </TableEmpty>
                <!-- A groupsOnly() report (ADR-0098): one summary row per group,
                headed by the group's title as the row's own header, and nothing
                else in the body. -->
                <template v-else-if="isGroupsOnly">
                    <OrielTableSummaryRow
                        v-for="descriptor in groupsOnlyRows"
                        :key="descriptor.key"
                        :row="descriptor.summary!"
                        :columns="visibleColumns"
                        :has-selection="hasLeadingCell"
                        :has-record-actions="hasRecordActions"
                        :actions-before-cells="actionsBeforeCells"
                        :actions-before-columns="actionsBeforeColumns"
                        heading-is-row-header
                        data-slot="table-group-summary"
                        :data-oriel-group-summary="descriptor.key"
                    />
                </template>
                <template v-else>
                    <template v-for="(row, rowIndex) in orderedRows" :key="row._key">
                    <!-- The group header is a real row BETWEEN the runs it
                    separates (ADR-0058 D1), emitted wherever the server's
                    descriptors say a run opens. The client decides nothing about
                    where that is. -->
                    <OrielTableGroupHeader
                        v-if="isGrouped && groupedRows.headerAt.get(rowIndex) !== undefined"
                        :descriptor="groupedRows.headerAt.get(rowIndex)!"
                        :colspan="columnSpan - leadingCellCount"
                        :has-leading-cell="hasLeadingCell"
                        :actions-before-cells="actionsBeforeCells"
                        :actions-before-columns="actionsBeforeColumns"
                        :collapsible="group?.collapsible === true"
                        :collapsed="isGroupCollapsed(groupedRows.headerAt.get(rowIndex)!.key)"
                        :select-state="groupSelectState(groupedRows.headerAt.get(rowIndex)!.key)"
                        :select-refused-label="groupSelectRefusedLabel(groupedRows.headerAt.get(rowIndex)!.key)"
                        :tr="tr"
                        :on-toggle="toggleGroup"
                        :on-select="toggleGroupSelection"
                    />
                    <!-- v5's fi-selected: a fill plus a start edge. The fill is
                    the stripe's weight, not the vendored bg-muted, which takes
                    muted-foreground text to 4.31:1 in light mode (measured). -->
                    <TableRow
                        v-if="!isRowCollapsed(rowIndex)"
                        :data-oriel-row-key="row._key"
                        :data-oriel-reorderable-row="hasReorderHandle ? '' : undefined"
                        :data-oriel-row-grabbed="recordReorder.grabbedKey.value === row._key ? '' : undefined"
                        :data-state="hasSelection && selection.isSelected(row._key) ? 'selected' : undefined"
                        class="data-[state=selected]:bg-muted/40 data-[state=selected]:[&>td:first-child]:inset-shadow-[2px_0_0_0_var(--primary)] rtl:data-[state=selected]:[&>td:first-child]:inset-shadow-[-2px_0_0_0_var(--primary)]"
                        :class="rowClass(row, rowIndex)"
                        @click="onRowClick($event, row)"
                    >
                        <!-- The reorder cell, which REPLACES the checkbox while
                        the mode is on (ADR-0055 D5). Three controls, one move:
                        the grip is the pointer drag handle AND the keyboard
                        lift, and the two arrows are the single-pointer path with
                        no dragging that WCAG 2.2 SC 2.5.7 asks for. All three end
                        at the same step(), so they cannot disagree.

                        Every accessible name interpolates the row's own identity,
                        because a table of identical "Reorder" buttons is unusable
                        to a screen reader, which is the same reason the ADR-0033
                        editable cell composes its name from the record. -->
                        <OrielTableRowActionsCell
                            v-if="actionsBeforeCells"
                            :align="recordActionsAlignment"
                            leading
                            :actions="recordActions"
                            :row-key="row._key"
                            :hidden-actions="row._hiddenActions"
                        />
                        <TableCell v-if="hasReorderHandle" class="w-10" @click.stop>
                            <!-- ROW, NOT A STACK, and 24px targets, because WCAG
                            2.2 SC 2.5.8 Target Size (Minimum) is Level AA and
                            asks for 24 by 24 CSS pixels. Measured at 20 by 12 in
                            a vertical stack, which also failed the spacing
                            exception because the two buttons touch. Laying them
                            out in a row keeps the row height unchanged where
                            stacking two 24px targets would have grown it. -->
                            <div class="flex items-center gap-0.5">
                                <button
                                    type="button"
                                    data-oriel-row-reorder-handle
                                    data-slot="table-reorder-handle"
                                    class="inline-flex size-6 cursor-grab items-center justify-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                                    :aria-label="rowReorderAria('reorderRecord', 'Reorder :label', row._key)"
                                    @keydown="handleRowReorderKeydown($event, row._key)"
                                >
                                    <GripVertical class="size-4" aria-hidden="true" />
                                </button>
                                <div class="flex items-center">
                                    <button
                                        type="button"
                                        data-oriel-row-reorder-up
                                        data-slot="table-reorder-up"
                                        class="inline-flex size-6 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground disabled:opacity-40 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                                        :disabled="rowIndex === 0"
                                        :aria-label="rowReorderAria('reorderRecordUp', 'Move :label up', row._key)"
                                        @click="stepRow(row._key, -1)"
                                    >
                                        <ArrowUp class="size-3.5" aria-hidden="true" />
                                    </button>
                                    <button
                                        type="button"
                                        data-oriel-row-reorder-down
                                        data-slot="table-reorder-down"
                                        class="inline-flex size-6 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground disabled:opacity-40 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                                        :disabled="rowIndex === orderedRows.length - 1"
                                        :aria-label="rowReorderAria('reorderRecordDown', 'Move :label down', row._key)"
                                        @click="stepRow(row._key, 1)"
                                    >
                                        <ArrowDown class="size-3.5" aria-hidden="true" />
                                    </button>
                                </div>
                            </div>
                        </TableCell>
                        <TableCell v-else-if="hasSelection" class="w-10" @click.stop>
                            <Checkbox
                                v-if="row._selectable !== false"
                                :model-value="selection.isSelected(row._key)"
                                :aria-label="selection.canToggle([row._key]) ? tr('selectRow', 'Select row') : capReachedLabel"
                                :title="selection.canToggle([row._key]) ? undefined : capReachedLabel"
                                :disabled="!selection.canToggle([row._key])"
                                data-slot="table-select-row"
                                @update:model-value="selection.toggle(row._key)"
                            />
                        </TableCell>
                        <OrielTableRowActionsCell
                            v-if="actionsBeforeColumns"
                            :align="recordActionsAlignment"
                            leading
                            :actions="recordActions"
                            :row-key="row._key"
                            :hidden-actions="row._hiddenActions"
                        />
                        <!--
                          One wrapper per cell, chosen by wrapperFor(), which is
                          the only place in the renderer that decides this
                          (ADR-0033 L1/L2). Because the branches are exclusive
                          here and eligibility already excluded linked and
                          acting columns from carrying the row anchor, no wire
                          shape can nest an <a> or a <button> inside another.
                        -->
                        <TableCell
                            v-for="column in visibleColumns"
                            :key="column.key"
                            :class="cellClass(column)"
                            :data-oriel-editable-cell="isEditableCell(column) ? '' : undefined"
                        >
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
                            v-if="actionsAfterColumns"
                            :align="recordActionsAlignment"
                            :actions="recordActions"
                            :row-key="row._key"
                            :hidden-actions="row._hiddenActions"
                        />
                    </TableRow>
                    <!-- A group's summary row (ADR-0097 D3), after its last row
                    and OUTSIDE the collapse gate above, so a folded group still
                    shows its total, as v5's does. Suppressed while loading, as
                    the footer is. -->
                    <OrielTableSummaryRow
                        v-if="isGrouped && !bodyLoading && groupedRows.summaryAfter.get(rowIndex)?.summary !== undefined"
                        :row="groupedRows.summaryAfter.get(rowIndex)!.summary!"
                        :columns="visibleColumns"
                        :has-selection="hasLeadingCell"
                        :has-record-actions="hasRecordActions"
                        :actions-before-cells="actionsBeforeCells"
                        :actions-before-columns="actionsBeforeColumns"
                        class="bg-muted/50 hover:bg-muted/50 font-medium"
                        data-slot="table-group-summary"
                        :data-oriel-group-summary="groupedRows.summaryAfter.get(rowIndex)!.key"
                    />
                    </template>
                </template>
            </TableBody>
            <OrielTableSummary
                :rows="summaryRows"
                :columns="visibleColumns"
                :has-selection="hasLeadingCell"
                :has-record-actions="hasRecordActions"
                :actions-before-cells="actionsBeforeCells"
                :actions-before-columns="actionsBeforeColumns"
                :tr="tr"
            />
        </Table>

        <OrielTablePagination
            v-if="pagination && (pagination.total ?? props.rows?.length ?? 0) > 0"
            :pagination="pagination"
            :on-page="onPage"
            :on-per-page="onPerPage"
            :tr="tr"
        />

        <!-- below-content (ADR-0051 D2): inside the table container, AFTER
        the pagination bar. v5 renders no trigger at all for this layout, so
        it has no toolbar affordance to share and always carries its own
        heading. -->
        <div
            v-if="filtersLayout === 'below-content'"
            data-slot="table-filters-block"
            data-placement="below-content"
            :class="[panelClasses(), 'mt-4']"
        >
            <OrielTableFilters v-bind="filtersFormProps" :heading="tr('filters', 'Filters')" />
        </div>

        <!-- after-content / after-content-collapsible (ADR-0051 D2): a
        width-bounded block after EVERYTHING, which is what distinguishes it
        from below-content. v5 renders below-content inside the content
        container after the pagination bar and after-content outside that
        container altogether, so after-content is last in DOM order and the
        pagination bar sits above it, not below
        (`index.blade.php:2568-2576` versus `:2579-2600`, v5.7.5). Oriel paints
        one flat container, so the ordering IS the distinction, and getting it
        backwards put a width-bounded block between the rows and their own
        pagination. -->
        <div
            v-if="(filtersLayout === 'after-content' || filtersLayout === 'after-content-collapsible') && filtersVisible"
            data-slot="table-filters-block"
            data-placement="after-content"
            :class="[panelClasses(), filtersBlockWidth, 'mt-4']"
        >
            <OrielTableFilters v-bind="filtersFormProps" />
        </div>
    </div>
</template>
