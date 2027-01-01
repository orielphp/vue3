<script setup lang="ts">
import { cellBag } from "@/lib/cellBag";
import { router } from "@inertiajs/vue3";
import { ArrowDown, ArrowUp, Check, ChevronDown, ChevronsUpDown, ChevronUp, GripVertical, Minus } from "@lucide/vue";
import { computed, inject, onMounted, provide, ref, watch } from "vue";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
    type TableFilterState,
    type TableGroupDescriptor,
    type TableSummaryRow,
    type TableGroupOption,
    type TableGroupState,
    type TableSavedViews,
    type TableTab,
    type TableSearchState,
    type TableSortState,
    type RecordActionsPosition,
    useOrielTableState,
} from "@/composables/orielTableState";
import { type PersistedState, useColumnManager } from "@/composables/orielColumnManager";
import { speakWriteFailure } from "@/composables/orielErrors";
import { columnStateSender } from "@/lib/columnPersistence";
import { orielModalKey } from "@/composables/orielModals";
import { orielStackedKey } from "@/composables/orielStacked";
import { useViewport } from "@/composables/orielViewport";
import type { RecordReorderEndpoint } from "@/composables/orielRecordReorder";
import { type SelectionPayload, useOrielSelection } from "@/composables/orielSelection";
import { orielTableSelectKey } from "@/composables/orielTableSelect";
import { useOrielTableDeferred } from "@/composables/orielTableDeferred";
import { useOrielTableFilterBuffer } from "@/composables/orielTableFilterBuffer";
import { useOrielTableColumnReorder } from "@/composables/orielTableColumnReorder";
import { useOrielTableRowReorder } from "@/composables/orielTableRowReorder";
import { useOrielTableGroups } from "@/composables/orielTableGroups";
import { useOrielPoll } from "@/composables/orielPoll";
import { type MountedRecordAction, useOrielTableMountedAction } from "@/composables/orielTableMountedAction";
import { drawnLayoutNodes, isOffScreen, offScreenColumnKeys } from "@/lib/breakpoints";
import { resolveIcon } from "@/lib/iconRegistry";
import { nodeHasBulkAction } from "@/lib/bulkActions";
import { isEditableCell, recordUrl } from "@/lib/cellWrapper";
import { flattenLayoutColumns, type LayoutContainer, type LayoutNode } from "@/lib/layoutColumns";
import { gridColumnsClasses, panelClasses } from "@/lib/gridClasses";
import { cellClass, DESKTOP_ROW_CLASS, headerClass, headerContentClass, STACKED_ROW_CLASS } from "@/lib/tableClasses";
import { recordActionNodeKey, recordLinkAttributesKey, recordLinkColumnKey } from "@/lib/recordLink";
import { findRowAction, orielOuterRowsKey, type RowActionNode, substituteOuterRows, substituteRowActionKey } from "@/lib/rowActions";
import { isInteractiveDescendant } from "@/lib/rowNavigation";
import type { TableTranslations } from "@/lib/tableTranslations";
import type { OrielNode } from "@/protocol";
import { filtersFormSchemaKey } from "@/composables/orielTableFilterSlot";
import OrielTableFilterChips from "@/components/table/OrielTableFilterChips.vue";
import OrielTableColumnSearch from "@/components/table/OrielTableColumnSearch.vue";
import OrielTableEmptyState from "@/components/table/OrielTableEmptyState.vue";
import OrielTableFilters from "@/components/table/OrielTableFilters.vue";
import OrielTablePagination from "@/components/table/OrielTablePagination.vue";
import OrielTableContentHeader from "@/components/table/OrielTableContentHeader.vue";
import OrielTableCellContent from "@/components/table/OrielTableCellContent.vue";
import OrielTableLayoutRow from "@/components/table/OrielTableLayoutRow.vue";
import OrielTableRowActionsCell from "@/components/table/OrielTableRowActionsCell.vue";
import OrielTableHeader from "@/components/table/OrielTableHeader.vue";
import OrielAction from "@/components/OrielAction.vue";
import OrielTableSelectionBanner from "@/components/table/OrielTableSelectionBanner.vue";
import OrielTableTabs from "@/components/table/OrielTableTabs.vue";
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
    // The type discriminator (default text) and the column-wide static display config; per-record
    // decoration rides the cell.
    type?: string;
    align?: string;
    wrap?: boolean;
    limit?: number;
    badge?: boolean;
    color?: string;
    tooltip?: string;
    circular?: boolean;
    /** v5's square(): with no width set, the width is the height. */
    square?: boolean;
    size?: string;
    // Omitted at false. Reordering is the table-level reorderableColumns flag below.
    toggleable?: boolean;
    toggledHiddenByDefault?: boolean;
    fixed?: boolean;
    // Rendered in the column-search <tr>, not the header cell.
    individuallySearchable?: boolean;
    // Present only when the author declared an endpoint.
    editable?: { url: string; method?: string; disabled?: boolean; name?: string };
    options?: { value: unknown; label: unknown }[];
    placeholder?: string;
    selectablePlaceholder?: boolean;
    inputType?: string;
    url?: string;
    urlInNewTab?: boolean;
    urlPerRecord?: boolean;
    action?: RowActionNode;
    // Content for the table's footer row under this column (ADR-0174), not the table's own `footer` region.
    footer?: OrielNode[];
    copyable?: boolean;
    copyMessage?: string;
    // The display tuners, column-wide statics the cell reads, listed here because this interface
    // documents a wire column; they reach the cell regardless, since prop filtering is per node,
    // not per column key.
    weight?: string;
    icon?: string;
    iconPosition?: string;
    iconColor?: string;
    words?: number;
    stacked?: boolean;
    overlap?: number;
    ring?: number;
    limitedRemainingText?: boolean;
    // Per-column header and cell chrome. `width` is a verbatim CSS length on the header cell,
    // `wrapHeader` the heading's opt-out of nowrap (distinct from the cell's `wrap`),
    // `headerTooltip` explains the column rather than the value, `disabledClick` removes the
    // cell's own link and the row anchor, and `verticalAlignment` is the cross-axis placement,
    // absent at `center`.
    width?: string;
    wrapHeader?: boolean;
    headerTooltip?: string;
    disabledClick?: boolean;
    verticalAlignment?: string;
    // The breakpoints that take this column off the screen, once the viewport reaches `hiddenFrom`
    // or until it reaches `visibleFrom`. The viewport's, never the reader's: neither is stored.
    hiddenFrom?: string;
    visibleFrom?: string;
    // The author's raw attribute bags for this column's heading cell and its body cell. Bound ahead
    // of the renderer's own identity attributes, so a bag cannot rename the column to the reorder
    // code or hide an editable cell from the row click.
    extraHeaderAttributes?: Record<string, unknown>;
    extraCellAttributes?: Record<string, unknown>;
    // The column names its row: its body cells are row headers.
    rowHeader?: boolean;
    // Pinned to the inline start while the table scrolls sideways.
    sticky?: boolean;
    // The base bag, for the element that holds the column's content inside the cell.
    extraAttributes?: Record<string, unknown>;
}

// A simple table carries no total or last page, and a cursor one no page number; the pagination
// bar reads which it has.
interface TablePagination {
    page?: number;
    perPage: number | "all";
    total?: number;
    lastPage?: number;
    // Absent on a records() array: the server sends no select it cannot honour.
    pageOptions?: (number | "all")[];
    hasMorePages?: boolean;
    previousCursor?: string;
    nextCursor?: string;
}

// _url is the reserved sibling of _key, present only when the table's recordUrl() resolved a url
// for this row.
type TableRowData = Record<string, unknown> & {
    _key: string;
    _url?: string;
    _selectable?: boolean;
    /**
     * `recordClasses()`, already resolved: the server ran the closure and flattened v5's
     * conditional class-array form, so this is one class string or nothing.
     */
    _class?: string;
    /**
     * The keys of the row actions this row hides; absent means none, the minimisation
     * `_selectable` uses. `recordActions` is serialized once for the table while a soft-delete
     * action's visibility varies per record (Restore only on a trashed row, Delete only on a live
     * one), so the server resolves it per row and names what it hid, matching by the action's own
     * `key`, which it has proved present and unique. A group whose every child is hidden is named
     * too, so the renderer never decides whether a dropdown would open onto nothing.
     */
    _hiddenActions?: string[];
    _actionUrls?: Record<string, string>;
    _actionProps?: Record<string, Record<string, unknown>>;
    /** A ModalTableSelect's table only: the label a pick writes into its field. */
    _label?: string;
};

// A heading over a contiguous run of the leaf columns, naming its members by key.
// `extraHeaderAttributes` is the raw author bag, bound onto the group's header cell verbatim.
interface TableColumnGroup {
    label: string;
    columns: string[];
    align?: string;
    wrapHeader?: boolean;
    hiddenFrom?: string;
    visibleFrom?: string;
    extraHeaderAttributes?: Record<string, unknown>;
}

// Incoming props are filtered to exactly these, so an unknown prop never reaches
// the adapter.
const props = defineProps<{
    id?: string;
    // A flat column list in headed mode and a container tree in columns-layout mode: one wire key
    // carries both and columnsLayout says which, as v5's one $columns property holds either.
    columns?: (TableColumn | LayoutContainer)[];
    // Headed mode only: the headings over runs of `columns`, drawn in a row above theirs.
    columnGroups?: TableColumnGroup[];
    reorderableColumns?: boolean;
    // The table's query string identity, present only when declared; its presence makes this table
    // namespace its own state instead of writing bare keys.
    queryStringIdentifier?: string;
    // Set when the server restored the reader's remembered state inside this response (a region or
    // relation manager table); the composable makes the address say so.
    restoredQuery?: Record<string, string>;
    rows?: TableRowData[];
    sort?: TableSortState;
    search?: TableSearchState;
    filters?: TableFilterState[];
    recordActions?: RowActionNode[];
    /** A row action the address opens for a record (v5's `?tableAction=`), answered by the server. */
    mountedRecordAction?: MountedRecordAction;
    /** The outer row, inside another table's row modal, filled by that row's substitution. */
    record?: string;
    /** Every row on the path to this table inside row modals, outermost first, filled the same way. */
    outerRecords?: string[];
    toolbarActions?: OrielNode[];
    // The header region: chrome above the toolbar and outside the row model, each key absent
    // unless declared.
    heading?: string;
    description?: string;
    headerActions?: OrielNode[];
    headerActionsPosition?: string;
    pagination?: TablePagination;
    emptyStateHeading?: string;
    emptyStateDescription?: string;
    // A curated-registry icon above the empty-state heading, and ordinary Action nodes beneath the
    // description, each absent unless asked for.
    emptyStateIcon?: string;
    columnManager?: {
        // The key core derives from the declaring class and the table id: one stored preference for
        // a manager's table on every record path.
        key?: string;
        deferred?: boolean;
        layout?: string;
        resetPosition?: string;
        columns?: number | Record<string, number>;
        triggerIcon?: string;
        // persistColumnsUsing(): the page's columns endpoint and the state the host holds.
        persist?: { url: string; state?: PersistedState };
    };
    emptyStateActions?: OrielNode[];
    translations?: TableTranslations;
    recordUrlOpensInNewTab?: boolean;
    // The author's raw bag for the row anchors, bound ahead of the anchor's own identity attribute.
    extraRecordLinkAttributes?: Record<string, unknown>;
    // In a page's widget band: drawn as a card like the band's chart cards, as v5 frames a table widget.
    widget?: boolean;
    // The RAW bags on the table's root, its toolbar row and its pagination bar.
    extraAttributes?: Record<string, unknown>;
    extraToolbarAttributes?: Record<string, unknown>;
    extraPaginationAttributes?: Record<string, unknown>;
    // The table asked for a checkbox column of its own. Absent when a bulk action already implies
    // one: an addition to the inference, not a replacement.
    selectable?: boolean;
    selectCurrentPageOnly?: boolean;
    // The group checkbox is the only cross-group selection control.
    selectGroupsOnly?: boolean;
    // The selection cap, declared here as well as on the composable: `useOrielSelection(props,
    // ...)` reads this component's resolved props, and Vue exposes only what defineProps names.
    maxSelectableRecords?: number;
    // The app-owned reorder endpoint, and whether the reader has the mode on; absent on a table
    // that declared none.
    reorder?: RecordReorderEndpoint;
    // Where row actions sit, four cases (see the enum's docblock for v5's fifth). Absent means the
    // mode's default, which core minimises against.
    recordActionsPosition?: RecordActionsPosition;
    /**
     * Absent means the default the position implies, which core minimises against, so this only
     * carries an author's deliberate choice.
     */
    recordActionsAlignment?: string;
    keepSelectionWhenFiltered?: boolean;
    /** `striped()`: every second row on a tinted background. Absent means off, v5's default too. */
    striped?: boolean;
    // deferFilters(false): filters apply per change with no Apply button; omitted means the
    // deferred default.
    liveFilters?: boolean;
    // The nine filter placements, omitted for the default dropdown. Absent filtersFormColumns and
    // filtersFormWidth mean the layout's own default and unbounded respectively
    // (resolveFiltersFormColumns, filtersBlockWidthClass).
    filtersLayout?: string;
    filtersFormColumns?: number | Record<string, number>;
    filtersFormWidth?: string;
    filtersFormMaxHeight?: string;
    filtersFormSchema?: OrielNode[];
    // The applied per-column search terms, keyed by column. useOrielTableState (resetFilters) and
    // useOrielSelection (the query signature that clears a selection) read them too, through the
    // whole `props` object each is passed.
    columnSearches?: Record<string, string>;
    // The footer summary rows, keyed by column so hiding or reordering a column moves its summary
    // with no server involvement.
    summaries?: TableSummaryRow[];
    // Record grouping, three keys each absent on an ungrouped table: the selector's choices, the
    // active grouping, and this page's runs.
    groupOptions?: TableGroupOption[];
    groupDirectionHidden?: boolean;
    group?: TableGroupState;
    groups?: TableGroupDescriptor[];
    // While a group is active in groups-only mode, each group is one summary row and no record
    // renders, so there is no header per run, no sort and no selection.
    groupsOnly?: boolean;
    // Columns-layout mode: set when any declared column is a layout container, in which case
    // `columns` is a tree and the body renders as a record list instead of a table.
    columnsLayout?: boolean;
    // Columns-layout mode only: the records draw as cards in a responsive grid, as v5's
    // contentGrid(). A bare count applies from lg up, as Grid's columns do.
    contentGrid?: number | Record<string, number>;
    // Headed mode only: under the sm breakpoint each row draws as a block of label and value pairs.
    stackedOnMobile?: boolean;
    // The survivors of the selection a bulk action just submitted, which the selection composable
    // adopts in place of its own state. Present only on the render after a handler that
    // reconciled.
    reconciledSelection?: SelectionPayload;
    savedViews?: TableSavedViews;
    // List tabs (ADR-0157): the strip above the table, and where lazy badges are asked.
    tabs?: TableTab[];
    tabBadgesUrl?: string;
    // Live loading, in milliseconds. Absent unless asked, and suppressed server side while the
    // reorder mode is on.
    pollingInterval?: number;
    // Filters chrome. The trigger glyph rides only when moved off the renderer's default; the
    // label replaces its translation key in place, so it needs no prop.
    filtersTriggerIcon?: string;
    hiddenFilterIndicators?: boolean;
    // Only "footer" rides; absent means v5's header.
    filtersResetPosition?: string;
    // The records are withheld on this response and follow on load, or once the table is on
    // screen ("visible", a lazy relation manager). A string rather than a
    // boolean, the trigger vocabulary a container's marker and a region's `deferred` share.
    withheld?: "load" | "visible";
}>();

// clearFilters clears the filters alone for the chip row; resetFilters clears search and
// filters for the filtered empty state. One instance owns the state, its handlers threaded
// into the toolbar, chip row and pagination.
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
    viewHref,
    clearView,
    selectTab,
    tabHref,
} = useOrielTableState(props);

// A withheld table draws its chrome and the loading body it already has for a sort, so the reader
// sees what a slow sort shows.
const isWithheld = computed(() => props.withheld !== undefined);
const bodyLoading = computed(() => loading.value || isWithheld.value);

const root = ref<HTMLElement | null>(null);

useOrielTableDeferred(props, scopedProps, () => root.value ?? undefined);

// Live loading, through the composable Stat and Chart mount, over the region the state visit
// resolved, so a poll and a sort address the same props.
useOrielPoll(
    regionName,
    computed(() => props.pollingInterval),
);

// The collapsible toggle draws the toolbar trigger's glyph, so it reads the same wire key.
const filtersTriggerIconComponent = computed(() => resolveIcon(props.filtersTriggerIcon ?? "list-filter"));

function tr(key: keyof TableTranslations, fallback: string): string {
    return props.translations?.[key] ?? fallback;
}

const displayRows = computed<TableRowData[]>(() => props.rows ?? []);
// Capped at five regardless: the skeleton hints at shape, not at how many rows land.
const skeletonRowCount = computed(() => {
    const perPage = props.pagination?.perPage;

    return typeof perPage === "number" ? Math.min(perPage, 5) : 5;
});

/**
 * Columns-layout mode is a second rendering mode, not an additive container shape: the wire flag
 * switches which template branch runs, as v5's hasColumnsLayout does, and there is no header row,
 * column manager or reordering. This is the declared tree, read only by the layout branch.
 */
const layoutNodes = computed<LayoutNode[]>(() => (props.columns ?? []) as unknown as LayoutNode[]);
const isLayoutMode = computed(() => props.columnsLayout === true);

/**
 * The columns each mode feeds downstream. Headed mode hands over the declared columns and lets the
 * manager own order and visibility. Layout mode hands over the flattened tree and no manager: the
 * containers are drawn by the layout branch, and every per-column question (which cell carries the
 * anchor, which columns sort, the row's identity) is asked of the flat list.
 */
const columns = computed<TableColumn[]>(() =>
    isLayoutMode.value
        ? (flattenLayoutColumns(layoutNodes.value) as unknown as TableColumn[])
        // columnsLayout is false, so the server sent a flat list.
        : ((props.columns ?? []) as TableColumn[]),
);

// What the reader's viewport takes off the screen, from the declared columns or, in layout mode,
// the container tree (a container's flags take everything under it). It is the manager's third
// input beside the server's drop and the reader's toggle, so the anchor, the identity, the
// footer, the colspan and the reorder run all read one answer.
const viewport = useViewport();
const columnGroups = computed<TableColumnGroup[]>(() => (isLayoutMode.value ? [] : (props.columnGroups ?? [])));
// A group's own flags take its members off with it, as a container's take its children: one more
// source for the viewport input, never a fourth notion of hidden.
const offScreenKeys = computed(() => {
    const keys = offScreenColumnKeys(isLayoutMode.value ? layoutNodes.value : columns.value, viewport.reached);

    for (const group of columnGroups.value) {
        if (isOffScreen(group, viewport.reached)) {
            group.columns.forEach((key) => keys.add(key));
        }
    }

    return keys;
});
const drawnNodes = computed(() => drawnLayoutNodes(layoutNodes.value, viewport.reached));

// A column search the viewport took the input off still narrows the rows, and no chip says so
// (the server writes every chip, and writes none for a column search). Its input comes back above
// the table for as long as it carries a term, so an applied filter is always visible and clearable.
const offScreenSearches = computed(() =>
    isLayoutMode.value
        ? []
        : columns.value.filter(
              (column) =>
                  column.individuallySearchable === true && offScreenKeys.value.has(column.key) && (props.columnSearches?.[column.key] ?? "") !== "",
          ),
);

// stackedOnMobile(): below sm each row draws as a block of label and value pairs. It changes how
// the columns are drawn and never which are, so it reads the viewport itself and leaves the
// column manager's list alone. Headed mode only: the server refuses it beside layout columns,
// where v5 would ignore it.
const isStacked = computed(() => props.stackedOnMobile === true && !isLayoutMode.value && !viewport.reached("sm"));
provide(orielStackedKey, isStacked);
provide(filtersFormSchemaKey, computed(() => props.filtersFormSchema));
provide(recordLinkAttributesKey, computed(() => props.extraRecordLinkAttributes));
provide(recordActionNodeKey, (row) => {
    const action = row._recordAction === undefined ? undefined : findRowAction(props.recordActions ?? [], row._recordAction);

    return action === undefined ? undefined : substituteRowActionKey(action, row._key, row._actionUrls, row._actionProps, outerRows.value);
});
const contentGridClasses = computed(() =>
    props.contentGrid === undefined ? undefined : ["grid gap-4 py-4", ...gridColumnsClasses(props.contentGrid, 1)],
);

// The column manager is the source of truth for column order and visibility: the header,
// body, skeleton, colspan and manager dropdown all render from its lists. Persistence
// rehydrates after mount, so the first paint uses the declared defaults.
//
// Suppressed in columns-layout mode, as v5's initTableColumnManager() returns early. Oriel goes
// further than v5, which still renders a trigger wired to unseeded state: the server refuses
// toggleable() and reorderableColumns() there, and isManageable is forced false so no manager
// chrome can reach the toolbar even from a hand-written envelope.
const columnPersistence = props.columnManager?.persist;

const manager = useColumnManager(columns, tr, {
    persisted: columnPersistence === undefined
        ? undefined
        : {
            state: columnPersistence.state,
            save: columnStateSender(columnPersistence.url, (failure) => speakWriteFailure(failure, {
                expired: tr("editExpired", "Your session has expired. Reload the page and try again."),
                failed: tr("columnsSaveFailed", "Could not save your column layout. It applies until you leave the page."),
            })),
        },
    tableId: props.columnManager?.key,
    wireId: props.id,
    reorderable: props.reorderableColumns && !isLayoutMode.value,
    offScreen: (key) => offScreenKeys.value.has(key),
    groups: () => columnGroups.value.map((group) => group.columns),
    groupLabels: () => columnGroups.value.map((group) => group.label),
});
const {
    visibleColumns,
    announcement,
    grabbedKey,
    grabbedGroup,
    toggleableColumns,
    isHidden,
    toggle,
    reset,
    isReorderableColumn,
    isReorderableGroup,
} = manager;
const headerRowRef = ref<HTMLElement | null>(null);
const groupRowRef = ref<HTMLElement | null>(null);

// The manager's answer, forced false in layout mode and asserted by tests: "the chrome happens not
// to render" and "the chrome cannot render" are different guarantees, and only the second survives
// a refactor.
const isManageable = computed(() => !isLayoutMode.value && manager.isManageable.value);

// What the manager's list needs of each group: its toggleable members, whose checkbox the group's
// is, and how many members the reader cannot toggle, which keep it partly drawn.
const managerGroups = computed(() =>
    columnGroups.value.map((group) => {
        const toggleable = group.columns.filter((key) => toggleableColumns.value.some((column) => column.key === key));

        return { label: group.label, keys: toggleable, pinned: group.columns.length - toggleable.length };
    }),
);

// The sortable columns the layout sort control offers, from the flattened tree, so a deeply nested
// column is offered like a top-level one.
const sortableColumns = computed(() => columns.value.filter((column) => column.sortable === true));

// The sort choices the stacked header offers: every sortable column the reader has not toggled
// away, drawn or not at this width, since the sort is the server's and the viewport does not
// gate it.
const stackedSortableColumns = computed(() =>
    sortableColumns.value.filter((column) => !isHidden(column.key)),
);

// v5's root heading level is 2, and an action modal's table gets 3 (rootHeadingLevel(3)), under the
// modal's own h2 title.
const headingLevel = inject(orielModalKey, undefined) === undefined ? 2 : 3;

// The cell carrying a navigable row's real <a>: the first visible text column, not index 0, which
// is a pinned avatar once a column is fixed(). Reactive to hide and reorder.
const recordLinkKey = computed<string | undefined>(() => recordLinkColumnKey(visibleColumns.value));

/**
 * The row's identity for a composed accessible name: the eligible record-link column's text, the
 * row's most human-meaningful cell; else the first visible column, then the row key. The wrapper
 * decision and each branch's markup live in lib/cellWrapper and OrielTableCellContent, the one
 * site that decides it for both rendering modes.
 */
const identityKey = computed(() => recordLinkKey.value ?? visibleColumns.value[0]?.key);

/**
 * The reader's live column state, for a save that carries it, read off the manager, the source of
 * truth, rather than localStorage.
 */
function currentColumnState(): { order: string[]; hidden: string[] } {
    return {
        order: manager.orderedColumns.value.map((column) => column.key),
        hidden: manager.orderedColumns.value.filter((column) => isHidden(column.key)).map((column) => column.key),
    };
}

/**
 * Mount order is load-bearing: `hydrate()` restores the reader's stored chrome first, and an
 * applied view carrying column state then wins over it, so localStorage is the zero-setup default
 * and a view the opt-in. applyViewColumns writes through the refs the persistence watcher
 * observes, so the view's layout becomes the stored layout and there is one answer afterwards.
 */
function applyActiveViewColumns(): void {
    const activeKey = props.savedViews?.active;

    if (activeKey === undefined) {
        return;
    }

    const applied = (props.savedViews?.items ?? []).find((item) => item.key === activeKey);

    if (applied?.columns !== undefined) {
        manager.applyViewColumns(applied.columns);
    }
}

onMounted(() => {
    manager.hydrate();
    applyActiveViewColumns();
    // Applying a view is a preserveState partial, so the view a later answer applies arrives here.
    watch(() => props.savedViews?.active, applyActiveViewColumns);
});

const { reorderAria, reorderAriaFor, handleGroupReorderKeydown, handleReorderKeydown } = useOrielTableColumnReorder(manager, headerRowRef, groupRowRef, tr);

const recordActions = computed<RowActionNode[]>(() => props.recordActions ?? []);
const outerRows = computed<readonly string[]>(() => props.outerRecords ?? []);
const addressed = useOrielTableMountedAction(() => props.mountedRecordAction, () => recordActions.value, () => outerRows.value);
const addressedConfirmation = addressed.confirming;
const hasRecordActions = computed(() => recordActions.value.length > 0);

// The selection checkbox column is injected by the renderer when the toolbar carries a bulk
// action, never authored. The selection is a set of reserved _key values; it persists across
// pagination through preserveState and clears on a search or filter change.
const toolbarActions = computed<OrielNode[]>(() => (props.toolbarActions ?? []).map((node) => substituteOuterRows(node, outerRows.value)));
const headerActions = computed<OrielNode[]>(() => (props.headerActions ?? []).map((node) => substituteOuterRows(node, outerRows.value)));
const emptyStateActions = computed<OrielNode[] | undefined>(() => props.emptyStateActions?.map((node) => substituteOuterRows(node, outerRows.value)));
const hasBulkActions = computed(() => toolbarActions.value.some(nodeHasBulkAction));

// A checkbox column has two independent reasons: the bulk-action inference, and selectable() for a
// table whose dispatch is a plain toolbar action carrying the selection. A groupsOnly() report
// renders no record, so it has nothing to select and draws no checkbox column, as in v5.
const isGroupsOnly = computed(() => props.groupsOnly === true);
const hasSelection = computed(() => !isGroupsOnly.value && (props.selectable === true || hasBulkActions.value));

// selectGroupsOnly() removes the two controls that select across groups in one click, the page
// checkbox and the "Select all" offer, keeping the row and group checkboxes, as v5 does. A
// withheld table has no rows, so no page checkbox either.
// None at a cap of one, as v5 draws none: ticking a page there would exceed the cap.
const hasPageCheckbox = computed(
    () => hasSelection.value && props.selectGroupsOnly !== true && !isWithheld.value && props.maxSelectableRecords !== 1,
);

// The reserved row key read back as a predicate: only a row the server refused carries it.
const unselectableKeys = computed(
    () => new Set(displayRows.value.filter((row) => row._selectable === false).map((row) => row._key)),
);
const isRowSelectable = (key: string): boolean => !unselectableKeys.value.has(key);

const selection = useOrielSelection(props, isRowSelectable);

// Inside a ModalTableSelect's slide-over: the field's value is ticked on open, and every change
// reports its keys with the labels of the rows it can see.
const tableSelect = inject(orielTableSelectKey, null);

provide(orielOuterRowsKey, outerRows);

if (tableSelect !== null) {
    selection.replaceWith({ mode: "explicit", records: tableSelect.initialKeys() });

    watch(selection.keys, (keys) => {
        const labels = new Map<string, string>();

        for (const row of displayRows.value) {
            if (keys.includes(row._key) && typeof row._label === "string") {
                labels.set(row._key, row._label);
            }
        }

        tableSelect.changed(keys, labels);
    });
}
const pageKeys = computed(() => displayRows.value.map((row) => row._key));

// The cap message, where Oriel exceeds v5: at the cap v5 shows a bare disabled checkbox with no
// explanation anywhere. Here the disabled control says why, as its accessible name and its
// tooltip.
const capReachedLabel = computed(() =>
    tr("selectionCapReached", "Selection limit reached, :max maximum").replaceAll(
        ":max",
        String(selection.cap.value ?? ""),
    ),
);

// The select-all-on-page control's name, which becomes the cap message when its click is the one
// refused.
const pageSelectLabel = computed(() =>
    selection.canToggle(pageKeys.value) ? tr("selectPage", "Select all on this page") : capReachedLabel.value,
);
const headerState = computed(() => selection.pageState(pageKeys.value));


const bodyRef = ref<HTMLElement | null>(null);
const { isReordering, recordReorder, orderedRows, toggleReordering, handleRowReorderKeydown, stepRow, rowReorderAria } = useOrielTableRowReorder(
    props,
    { displayRows, identityKey, tr, setReordering },
    bodyRef,
);

const hasLeadingCell = computed(() => isReordering.value || hasSelection.value);

// The default is mode-derived, v5's shape: a classic table trails its actions, and a
// columns-layout row puts them after the content. Core minimises against the same default, so an
// untouched table carries no key and this fallback is the whole contract.
const actionsPosition = computed<RecordActionsPosition>(
    () => props.recordActionsPosition ?? (isLayoutMode.value ? "after-content" : "after-columns"),
);

const actionsBeforeCells = computed(() => hasRecordActions.value && actionsPosition.value === "before-cells");
const actionsBeforeColumns = computed(() => hasRecordActions.value && actionsPosition.value === "before-columns");
const actionsAfterColumns = computed(() => hasRecordActions.value && actionsPosition.value === "after-columns");

// How many cells stand ahead of the data cells: what a group header must skip, and the only count
// the position changes. columnSpan below sums both extras, so it is position-independent.
const leadingCellCount = computed(
    () => (hasLeadingCell.value ? 1 : 0) + (actionsBeforeCells.value || actionsBeforeColumns.value ? 1 : 0),
);

/**
 * A navigable row is clickable except while reordering: a row anchor and a drag gesture on one
 * element fight, and a reader nudging a row would navigate away.
 */
function rowClass(row: TableRowData, rowIndex: number): string | undefined {
    // The stripe rides every state, reorder mode included, since a reader loses their place if the
    // alternation disappears mid-drag. `bg-muted/40` is weaker than the hover and selection fills,
    // which carry a pseudo-class or data attribute and so win the cascade over a bare utility.
    const classes: string[] = stripedRows.value.has(rowIndex) ? ["bg-muted/40"] : [];

    // The author's classes come last, so a deliberate per-row treatment wins over the stripe.
    // Bound through Vue's class binding, which escapes the value, so a record-derived class name
    // cannot break out of the attribute.
    const authored = typeof row._class === "string" && row._class !== "" ? [row._class] : [];

    if (isReordering.value) {
        // An outline, not a background: a `bg-muted` lift would change the backdrop under the
        // whole row and drop a destructive row action's contrast to 4.17:1. An outline sits
        // outside the content box and changes no computed contrast.
        if (recordReorder.grabbedKey.value === row._key) {
            classes.push("outline", "outline-2", "-outline-offset-2", "outline-ring");
        }

        return [...classes, ...authored].join(" ") || undefined;
    }

    if (recordUrl(row) !== undefined || row._recordAction !== undefined) {
        classes.push("cursor-pointer", "hover:bg-muted", "dark:hover:bg-muted/50");
    }

    return [...classes, ...authored].join(" ") || undefined;
}

// The row-action and selection columns each widen the header, skeleton and empty-state spans; the
// reorder handle displaces the checkbox, so the leading cell counts once either way.
const columnSpan = computed(
    () => visibleColumns.value.length + (hasRecordActions.value ? 1 : 0) + (hasLeadingCell.value ? 1 : 0),
);

// The header row above the leaf headings has one cell per run of the drawn columns: a group's
// cell spans its members still on screen and an ungrouped column gets an empty data cell.
// Read off visibleColumns, so a group with nothing on screen has no run and draws nothing.
const groupOfKey = computed(() => new Map(columnGroups.value.flatMap((group) => group.columns.map((key) => [key, group] as const))));
const groupHeaderCells = computed(() => {
    const cells: { key: string; span: number; group?: TableColumnGroup; groupIndex: number }[] = [];

    for (const column of visibleColumns.value) {
        const group = groupOfKey.value.get(column.key);
        const last = cells.at(-1);

        if (group !== undefined && last?.group === group) {
            last.span++;

            continue;
        }

        cells.push({ key: column.key, span: 1, group, groupIndex: group === undefined ? -1 : columnGroups.value.indexOf(group) });
    }

    return cells;
});
// One pinned column, the first that asks: two would sit on the same edge, one over the other. A
// stacked table does not scroll sideways, so it pins none.
const stickyKey = computed(() => (isStacked.value ? undefined : visibleColumns.value.find((column) => column.sticky === true)?.key));
// Not on a stacked table, whose header row is gone too.
const hasGroupHeaderRow = computed(() => !isStacked.value && groupHeaderCells.value.some((cell) => cell.group !== undefined));


const { groupedRows, isGrouped, isGroupCollapsed, toggleGroup, isRowCollapsed, groupSelectState, toggleGroupSelection, groupSelectRefusedLabel, groupsOnlyRows, hasNoRows } = useOrielTableGroups(props, {
    isReordering,
    orderedRows,
    displayRows,
    isRowSelectable,
    hasSelection,
    isGroupsOnly,
    selection,
    capReachedLabel,
});

/**
 * Which rows carry the stripe, computed once per render. v5's rule: the flag starts false and
 * flips after each row, so the first row is bare and the second tinted, and it resets at every
 * group header, so a two-row group's second row does not read as selected. A collapsed group's
 * rows are counted though not rendered, which affects only the alternation inside that group.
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

// The footer summary rows, suppressed while loading (a skeleton has no settled values) and on an
// empty result, where a footer under nothing reads as a stray row.
const summaryRows = computed<TableSummaryRow[]>(() =>
    bodyLoading.value || hasNoRows.value ? [] : (props.summaries ?? []),
);

// The column footer row (ADR-0174): content, so unlike a summary it needs no settled values, but
// it is dropped with them under a skeleton or an empty state, where a row of controls under
// nothing reads as a stray one.
const footerColumns = computed(() =>
    visibleColumns.value.map((column) =>
        column.footer === undefined ? column : { ...column, footer: column.footer.map((node) => substituteOuterRows(node, outerRows.value)) },
    ),
);
const hasColumnFooter = computed(() => !bodyLoading.value && !hasNoRows.value && visibleColumns.value.some((column) => (column.footer?.length ?? 0) > 0));

const {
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
} = useOrielTableFilterBuffer(props, { applyView, setFilter, applyFilters, resetFilters, tr });

// The column-search row shows whenever any visible column is individuallySearchable, whether or
// not any row matched. Columns-layout mode renders no <table>, so the row is scoped to the headed
// branch's template, like every other table-only region.
const hasColumnSearch = computed(() => visibleColumns.value.some((column) => column.individuallySearchable === true));

function ariaSort(key: string): "ascending" | "descending" | "none" {
    if (!isSorted(key)) {
        return "none";
    }

    return props.sort?.direction === "asc" ? "ascending" : "descending";
}

// Whole-row navigation. Opening in a new tab reuses the call fireOrielAction makes for a url
// action's new-tab path, so the two navigation surfaces behave identically.
function navigateToRecord(url: string): void {
    if (props.recordUrlOpensInNewTab) {
        window.open(url, "_blank", "noopener");

        return;
    }

    router.visit(url);
}

// In same-tab mode the first cell's anchor click goes through navigateToRecord(), an Inertia visit
// instead of a full page load; in new-tab mode the anchor's own href and target handle it,
// respecting modifier and middle clicks natively. url is optional because TypeScript cannot narrow
// through the wrapper computed; an absent url falls through to the browser default.
function onRecordLinkClick(event: MouseEvent, url: string | undefined): void {
    if (props.recordUrlOpensInNewTab || url === undefined) {
        return;
    }

    event.preventDefault();
    navigateToRecord(url);
}

// A click anywhere in a navigable row's cells, except on an interactive descendant (the first-cell
// anchor, a row action, the kebab trigger, a menu item), navigates through navigateToRecord(). The
// dropdown's content is portalled outside the row, so only its trigger reaches this guard.
function onRowClick(event: MouseEvent, row: TableRowData): void {
    if (isReordering.value || isInteractiveDescendant(event.target)) {
        return;
    }

    // The record action fires through the button its link cell draws, so the click and the
    // keyboard take one path.
    if (row._recordAction !== undefined && event.currentTarget instanceof Element) {
        event.currentTarget.querySelector<HTMLElement>('[data-slot="table-record-action"] button')?.click();

        return;
    }

    const url = recordUrl(row);

    if (url === undefined) {
        return;
    }

    navigateToRecord(url);
}
</script>

<template>
    <div
        ref="root"
        :aria-busy="bodyLoading || undefined"
        :data-slot="props.widget ? 'table-widget' : undefined"
        :class="props.widget ? 'bg-card text-card-foreground ring-foreground/10 rounded-xl px-4 py-4 ring-1' : undefined"
        v-bind="props.extraAttributes"
    >
        <div class="sr-only" role="status" aria-live="assertive" data-slot="table-reorder-live">{{ announcement }}</div>

        <!-- The confirmation the address opens: its trigger is not drawn, its dialog portals out. -->
        <div v-if="addressedConfirmation !== undefined" hidden data-slot="table-addressed-confirmation">
            <OrielAction :node="addressedConfirmation" opened @confirmation-closed="addressed.confirmationClosed" />
        </div>

        <!--
          The loading announcement, as in v5: present from first paint and only written into,
          the condition for a live region to be observed.
        -->
        <div class="sr-only" role="status" aria-live="polite" data-slot="table-loading-live">{{ isWithheld ? tr('loading', 'Loading...') : '' }}</div>

        <!--
          The record reorder's own live region, separate from the column one above: both reorders
          can be announced in one session, and a single node would need clearing between them to
          repeat the same text. Both exist from first paint and are only written into.
        -->
        <div class="sr-only" role="status" aria-live="assertive" data-slot="table-record-reorder-live">{{ recordReorder.announcement.value }}</div>

        <!-- The list tabs first, above the table's own header, as v5 draws them before the table. -->
        <OrielTableTabs
            v-if="props.tabs !== undefined && props.tabs.length > 0"
            :tabs="props.tabs"
            :tab-badges-url="props.tabBadgesUrl"
            :label="tr('tabsLabel', 'Filter records')"
            :href="tabHref"
            :select="selectTab"
        >
            <template v-if="$slots['tabs-start']" #start><slot name="tabs-start" /></template>
            <template v-if="$slots['tabs-end']" #end><slot name="tabs-end" /></template>
        </OrielTableTabs>

        <!--
          First, above the toolbar and outside every branch below, so the region survives
          columns-layout mode and an empty table: it is chrome, not the row model.
        -->
<div v-if="$slots['header-before']" class="flex flex-wrap items-center gap-2 pb-4" data-slot="table-region" data-region="header-before"><slot name="header-before" /></div>

        <OrielTableHeader
            v-if="heading !== undefined || description !== undefined || headerActions.length > 0"
            :heading="heading"
            :heading-tag="`h${headingLevel}`"
            :description="description"
            :actions="headerActions"
            :actions-position="headerActionsPosition"
            :selection-payload="selection.payload"
            :selection-count="selection.count.value"
            :clear-selection="selection.clear"
        />
        <div v-if="$slots['header-after']" class="flex flex-wrap items-center gap-2 pb-4" data-slot="table-region" data-region="header-after"><slot name="header-after" /></div>

        <!--
          above-content and above-content-collapsible, between the header region and the toolbar.
          The collapsible variant renders its own inline toggle (v5's choice; the toolbar renders
          no trigger for this family), which is its whole accessible name, so the block passes no
          heading; the plain variant has no toggle, so it names itself with one.
        -->
        <div
            v-if="panelFilters.length > 0 && (filtersLayout === 'above-content' || filtersLayout === 'above-content-collapsible')"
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

<div v-if="$slots['toolbar-before']" class="flex flex-wrap items-center gap-2 pb-4" data-slot="table-region" data-region="toolbar-before"><slot name="toolbar-before" /></div>

        <OrielTableToolbar
            v-if="search?.enabled || filters.length > 0 || toolbarActions.length > 0 || isManageable || props.reorder !== undefined || (groupOptions?.length ?? 0) > 0 || props.savedViews !== undefined || $slots['toolbar-start'] || $slots['toolbar-end'] || $slots['reorder-before'] || $slots['reorder-after'] || $slots['grouping-before'] || $slots['grouping-after']"
            :search="search"
            :filters="panelFilters"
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
            :filters-form-max-height="filtersFormMaxHeight"
            :set-search="setSearch"
            :commit-search="commitSearch"
            :tr="tr"
            :toolbar-actions="toolbarActions"
            :selection-count="selection.count.value"
            :selection-payload="selection.payload"
            :clear-selection="selection.clear"
            :reorderable="props.reorder !== undefined"
            :reorder-active="isReordering"
            :on-toggle-reorder="toggleReordering"
            :reorder-icon="reorder?.icon"
            :filters-trigger-icon="props.filtersTriggerIcon"
            :filters-reset-position="props.filtersResetPosition"
            :reorder-active-icon="reorder?.activeIcon"
            :column-manager-active="isManageable"
            :column-manager-columns="toggleableColumns"
            :column-manager-groups="managerGroups"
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
            :extra-attributes="props.extraToolbarAttributes"
        >
            <template v-if="$slots['toolbar-start'] || placedFilters('toolbar-start').length > 0" #start>
                <OrielTableFilters v-if="placedFilters('toolbar-start').length > 0" v-bind="placedFiltersProps('toolbar-start')" />
                <slot name="toolbar-start" />
            </template>
            <template v-if="$slots['toolbar-end'] || placedFilters('toolbar-end').length > 0" #end>
                <OrielTableFilters v-if="placedFilters('toolbar-end').length > 0" v-bind="placedFiltersProps('toolbar-end')" />
                <slot name="toolbar-end" />
            </template>
            <template v-if="$slots['search-before']" #search-before><slot name="search-before" /></template>
            <template v-if="$slots['search-after']" #search-after><slot name="search-after" /></template>
            <template v-if="$slots['reorder-before']" #reorder-before><slot name="reorder-before" /></template>
            <template v-if="$slots['reorder-after']" #reorder-after><slot name="reorder-after" /></template>
            <template v-if="$slots['grouping-before']" #grouping-before><slot name="grouping-before" /></template>
            <template v-if="$slots['grouping-after']" #grouping-after><slot name="grouping-after" /></template>
            <template v-if="$slots['column-manager-before']" #column-manager-before><slot name="column-manager-before" /></template>
            <template v-if="$slots['column-manager-after']" #column-manager-after><slot name="column-manager-after" /></template>
        </OrielTableToolbar>
        <div v-if="$slots['toolbar-after']" class="flex flex-wrap items-center gap-2 pb-4" data-slot="table-region" data-region="toolbar-after"><slot name="toolbar-after" /></div>

        <!--
          hiddenFilterIndicators() suppresses the chip row only; the trigger's active count stays.
          Narrower than v5's flag, which hides three indicator sources where Oriel has only this
          one.
        -->
        <OrielTableFilterChips
            v-if="!props.hiddenFilterIndicators"
            :filters="filters"
            :set-filter="setFilter"
            :clear-filters="clearFilters"
            :tr="tr"
        />

        <OrielTableSelectionBanner
            v-if="hasSelection && !isWithheld && selection.count.value > 0 && selection.cap.value !== 1"
            :count="selection.count.value"
            :total="selection.total.value"
            :mode="selection.mode.value"
            :all-selected="selection.allSelected.value"
            :can-select-all="selection.canSelectAll.value && props.selectGroupsOnly !== true && tableSelect === null"
            :select-all-matching="selection.selectAllMatching"
            :clear-selection="selection.clear"
            :tr="tr"
        >
            <template v-if="$slots['selection-actions-before']" #selection-actions-before><slot name="selection-actions-before" /></template>
            <template v-if="$slots['selection-actions-after']" #selection-actions-after><slot name="selection-actions-after" /></template>
        </OrielTableSelectionBanner>

        <!--
          The host's regions are named slots: above-content is v5's CONTENT_BEFORE, after the
          toolbar, chips and selection banner; below-content its CONTENT_AFTER, between the records
          and the pagination; footer is last of all.
        -->
        <!--
          The views as a bar of links above the content, the active one marked current. Hidden
          while reordering, as the picker is.
        -->
        <nav
            v-if="shortcutViews.length > 0 && !isReordering"
            :aria-label="tr('savedViewShortcuts', 'View shortcuts')"
            class="mb-4 flex flex-wrap items-center gap-1"
            data-slot="table-saved-view-shortcuts"
        >
            <a
                v-for="view in shortcutViews"
                :key="view.key"
                :href="shortcutsMounted ? viewHref(view.key) : undefined"
                :aria-current="props.savedViews?.active === view.key ? 'true' : undefined"
                class="rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-[current=true]:bg-muted aria-[current=true]:text-foreground aria-[current=true]:ring-1 aria-[current=true]:ring-border"
                data-slot="table-saved-view-shortcut"
                @click="onShortcutClick($event, view.key)"
            >
                {{ view.label }}
            </a>
        </nav>

        <div v-if="$slots['above-content'] || placedFilters('above-content').length > 0" class="mb-4 flex flex-wrap items-center gap-2" data-slot="table-region" data-region="above-content">
            <OrielTableFilters v-if="placedFilters('above-content').length > 0" v-bind="placedFiltersProps('above-content')" />
            <slot name="above-content" />
        </div>

        <!--
          before-content and before-content-collapsible: a width-bounded block before the table
          body, a sibling of the table container. Both share the toolbar's trigger; the
          collapsible one toggles this block, the plain one renders it always beside a trigger
          that only names the affordance, as v5's hasFiltersTrigger does not distinguish them.
        -->
        <div
            v-if="panelFilters.length > 0 && (filtersLayout === 'before-content' || filtersLayout === 'before-content-collapsible') && filtersVisible"
            data-slot="table-filters-block"
            data-placement="before-content"
            :class="[panelClasses(), filtersBlockWidth, 'mb-4']"
        >
            <OrielTableFilters v-bind="filtersFormProps" />
        </div>

        <div v-if="offScreenSearches.length > 0" class="flex flex-wrap items-center gap-3 pb-4" data-slot="table-offscreen-column-searches">
            <div v-for="column in offScreenSearches" :key="column.key" class="flex items-center gap-2">
                <span class="text-sm text-muted-foreground" aria-hidden="true">{{ tr("search", "Search") }} {{ column.label ?? column.key }}</span>
                <div class="w-48">
                    <OrielTableColumnSearch
                        :column-key="column.key"
                        :column-label="column.label ?? column.key"
                        :term="columnSearches?.[column.key] ?? ''"
                        :tr="tr"
                        :set-column-search="setColumnSearch"
                    />
                </div>
            </div>
        </div>

        <!--
          Columns-layout mode: no <table>, <thead> or cells. v5 leaves the table element entirely
          in this mode and renders a list of records, since a card list is not tabular data.
          Everything above (toolbar, search, filter trigger and chips, selection banner) and below
          (pagination) is shared with headed mode; only the body differs.
        -->
        <template v-if="isLayoutMode">
            <!--
              The sort control is the whole sort affordance here, since the header that normally
              carries it does not exist, as in v5.
            -->
            <OrielTableContentHeader
                v-if="hasSelection || sortableColumns.length > 0"
                :has-page-checkbox="hasPageCheckbox"
                :has-selection="hasSelection"
                :header-state="headerState"
                :page-label="pageSelectLabel"
                :page-refused-title="selection.canToggle(pageKeys) ? undefined : capReachedLabel"
                :sortable-columns="sortableColumns"
                :sort="sort"
                :set-sort="setSort"
                :tr="tr"
                :on-toggle-page="() => selection.togglePage(pageKeys)"
            />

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
            <div v-else role="list" data-slot="table-layout-list" :class="contentGridClasses">
                <OrielTableLayoutRow
                    v-for="row in displayRows"
                    :key="row._key"
                    :nodes="drawnNodes"
                    :card="props.contentGrid !== undefined"
                    :row="row"
                    :record-link-key="recordLinkColumnKey(visibleColumns, row)"
                    :identity-key="identityKey"
                    :open-in-new-tab="recordUrlOpensInNewTab"
                    :has-selection="hasSelection && row._selectable !== false"
                    :is-selected="selection.isSelected(row._key)"
                    :select-refused-title="selection.canToggle([row._key]) ? undefined : capReachedLabel"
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

        <template v-else>
        <!--
          Below sm the header row is gone, so its two controls move into a block above the table:
          the page checkbox and the sort choice, as v5's stacked header row holds them. The block
          is out of the table because a <td> in a display:block table is a cell of nothing.
        -->
        <OrielTableContentHeader
            v-if="isStacked && !isReordering && (hasSelection || stackedSortableColumns.length > 0)"
            :has-page-checkbox="hasPageCheckbox"
            :has-selection="hasSelection"
            :header-state="headerState"
            :page-label="pageSelectLabel"
            :page-refused-title="selection.canToggle(pageKeys) ? undefined : capReachedLabel"
            :sortable-columns="stackedSortableColumns"
            :sort="sort"
            :set-sort="setSort"
            :tr="tr"
            :on-toggle-page="() => selection.togglePage(pageKeys)"
        />
        <Table :class="isStacked ? 'block' : undefined">
            <!--
              The column groups the group row's colgroup scope applies to, per the HTML table model:
              one for the leading cells, then one per cell of that row.
            -->
            <template v-if="hasGroupHeaderRow">
                <colgroup v-if="leadingCellCount > 0" :span="leadingCellCount" />
                <colgroup v-for="cell in groupHeaderCells" :key="`colgroup-${cell.key}`" :span="cell.span" />
            </template>
            <TableHeader :class="isStacked ? 'block' : undefined">
                <!--
                  v5's groups row. The cells over ungrouped columns and the selection and actions
                  columns are data cells rather than v5's empty <th>: they head nothing, so an empty
                  header would have no name and no cells to be the header of.
                -->
                <TableRow v-if="hasGroupHeaderRow" ref="groupRowRef" data-slot="table-header-groups-row">
                    <TableCell v-for="n in leadingCellCount" :key="`lead-${n}`" />
                    <template v-for="cell in groupHeaderCells" :key="cell.key">
                        <TableHead
                            v-if="cell.group"
                            scope="colgroup"
                            :colspan="cell.span"
                            class="border-x border-border last:border-e-0"
                            :class="headerClass(cell.group)"
                            data-slot="table-header-group"
                            v-bind="cell.group.extraHeaderAttributes"
                            :data-oriel-top-id="isReorderableGroup(cell.groupIndex) ? `group:${cell.groupIndex}` : undefined"
                        >
                            <span class="inline-flex items-center gap-1">
                                <button
                                    v-if="isReorderableGroup(cell.groupIndex)"
                                    type="button"
                                    class="-ms-1 inline-flex cursor-grab items-center rounded-md p-1 text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                                    data-oriel-group-reorder-handle
                                    :aria-label="reorderAriaFor(cell.group.label)"
                                    :aria-pressed="grabbedGroup === cell.groupIndex"
                                    @keydown="handleGroupReorderKeydown($event, cell.groupIndex)"
                                >
                                    <GripVertical class="size-4" />
                                </button>
                                {{ cell.group.label }}
                            </span>
                        </TableHead>
                        <TableCell v-else :data-oriel-top-id="isReorderableColumn(cell.key) ? `column:${cell.key}` : undefined" />
                    </template>
                    <TableCell v-if="actionsAfterColumns" />
                </TableRow>
                <TableRow v-if="!isStacked" ref="headerRowRef">
                    <!--
                      The reorder handle displaces the checkbox, so the leading cell is one cell
                      either way. The header cell is empty rather than a labelled <th>: the column
                      holds a per-row control whose own name names the row, so a heading would be
                      read before each and say nothing.
                    -->
                    <!--
                      The actions cell sits in one of three slots, written out three times rather
                      than moved by a class: <td> order is document order, and CSS reordering
                      would leave the accessibility tree and tab order reading the old one.
                    -->
                    <TableHead v-if="actionsBeforeCells" class="w-0 whitespace-nowrap" data-oriel-actions-header>
                        <span class="sr-only">{{ tr('actions', 'Actions') }}</span>
                    </TableHead>
                    <TableHead v-if="isReordering" class="w-10" data-slot="table-reorder-header" />
                    <TableHead v-else-if="hasSelection" class="w-10 [&:has([role=checkbox])]:pe-2">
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
                        scope="col"
                        :aria-sort="column.sortable ? ariaSort(column.key) : undefined"
                        :class="headerClass(column)"
                        :style="column.width ? { width: column.width } : undefined"
                        :title="column.headerTooltip"
                        v-bind="column.extraHeaderAttributes"
                        data-oriel-col
                        :data-oriel-col-key="column.key"
                        :data-oriel-sticky="column.key === stickyKey ? '' : undefined"
                        :data-oriel-reorderable="isReorderableColumn(column.key) ? '' : undefined"
                    >
                        <div class="items-center gap-1" :class="headerContentClass(column)">
                            <button
                                v-if="isReorderableColumn(column.key)"
                                type="button"
                                class="-ms-1 inline-flex cursor-grab items-center rounded-md p-1 text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                                data-oriel-reorder-handle
                                :aria-label="reorderAria(column)"
                                :aria-pressed="grabbedKey === column.key"
                                @keydown="handleReorderKeydown($event, column.key)"
                            >
                                <GripVertical class="size-4" />
                            </button>
                            <!--
                              The sort control is suppressed while reorder mode is on: the server
                              has forced the order to the sequence column and dropped the reader's
                              sort, so a sortable header would offer something the next render
                              ignores. v5 gates it the same way. The heading stays as plain text.
                            -->
                            <!--
                              Suppressed in a groupsOnly() report too: there is no record to
                              order, and v5 ignores the sort in that mode while still drawing the
                              control.
                            -->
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
                    <TableHead v-if="actionsAfterColumns" class="text-end" data-oriel-actions-header>
                        <span class="sr-only">{{ tr('actions', 'Actions') }}</span>
                    </TableHead>
                </TableRow>
                <!--
                  Stacked, the header row's controls sit above the body and each cell draws its
                  column's label, so the header row is drawn for assistive technology only: one
                  <th> over each cell of the row, controls left out, so every data cell keeps its
                  header (axe td-has-header) without a focusable control nobody sees.
                -->
                <TableRow v-else class="sr-only" data-slot="table-stacked-header-row">
                    <TableHead v-if="actionsBeforeCells" scope="col">{{ tr('actions', 'Actions') }}</TableHead>
                    <TableHead v-if="isReordering" />
                    <TableHead v-else-if="hasSelection" scope="col">{{ pageSelectLabel }}</TableHead>
                    <TableHead v-if="actionsBeforeColumns" scope="col">{{ tr('actions', 'Actions') }}</TableHead>
                    <TableHead v-for="column in visibleColumns" :key="column.key" scope="col">{{ column.label ?? column.key }}</TableHead>
                    <TableHead v-if="actionsAfterColumns" scope="col">{{ tr('actions', 'Actions') }}</TableHead>
                </TableRow>
                <!--
                  The per-column search row, one cell per rendered column, rendered even with zero
                  rows so a search matching nothing keeps its inputs.

                  A deliberate divergence: v5 puts this row first in <tbody>, making a row of
                  chrome indistinguishable from a record: every `tbody tr:first-child` selector
                  points at the inputs, and anything counting rows (assistive tech's "row 1 of N"
                  included) counts one with no data. It lives in <thead> here, where a per-column
                  filter row conventionally sits. The cells stay <th>-free: ordinary cells in a
                  header row, with no column scope.

                  The leading selection cell and trailing actions cell mirror the data row's
                  counts, so the row stays aligned. Stacked, they and the cells of columns with no
                  search are drawn visually hidden, so each cell stays under its column's header
                  in the hidden header row (axe th-has-data-cells). Columns-layout mode never
                  reaches this template.
                -->
                <TableRow v-if="hasColumnSearch" data-slot="table-column-search-row" :class="isStacked ? 'block px-4 py-2' : undefined">
                    <TableCell v-if="actionsBeforeCells" :class="isStacked ? 'sr-only' : 'w-0'" />
                    <TableCell v-if="hasLeadingCell" :class="isStacked ? 'sr-only' : 'w-10'" />
                    <TableCell v-if="actionsBeforeColumns" :class="isStacked ? 'sr-only' : 'w-0'" />
                    <TableCell
                        v-for="column in visibleColumns"
                        :key="`search-${column.key}`"
                        :data-oriel-sticky="column.key === stickyKey ? '' : undefined"
                        :class="isStacked ? (column.individuallySearchable ? 'block p-0 pb-2' : 'sr-only') : undefined"
                    >
                        <div v-if="isStacked && column.individuallySearchable" class="pb-1 text-sm font-semibold text-muted-foreground" data-slot="table-cell-label">
                            {{ column.label ?? column.key }}
                        </div>
                        <OrielTableColumnSearch
                            v-if="column.individuallySearchable"
                            :column-key="column.key"
                            :column-label="column.label ?? column.key"
                            :term="columnSearches?.[column.key] ?? ''"
                            :tr="tr"
                            :set-column-search="setColumnSearch"
                        />
                    </TableCell>
                    <TableCell v-if="actionsAfterColumns" :class="isStacked ? 'sr-only' : undefined" />
                </TableRow>
            </TableHeader>
            <TableBody ref="bodyRef" :class="isStacked ? 'block whitespace-normal' : undefined">
                <template v-if="bodyLoading">
                    <!--
                      Stacked, the selection and actions cells are drawn visually hidden, so each
                      header of the hidden header row keeps a cell in its column (axe th-has-data-cells).
                    -->
                    <TableRow v-for="n in skeletonRowCount" :key="`skeleton-${n}`" :class="isStacked ? 'block py-2' : undefined">
                        <TableCell v-if="actionsBeforeCells" :class="isStacked ? 'sr-only' : 'w-0'">
                            <Skeleton class="h-4 w-10" />
                        </TableCell>
                        <TableCell v-if="hasLeadingCell" :class="isStacked ? 'sr-only' : undefined">
                            <Skeleton class="h-4 w-4" />
                        </TableCell>
                        <TableCell v-if="actionsBeforeColumns" :class="isStacked ? 'sr-only' : 'w-0'">
                            <Skeleton class="h-4 w-10" />
                        </TableCell>
                        <TableCell
                            v-for="column in visibleColumns"
                            :key="column.key"
                            :class="isStacked ? 'block px-4 py-1' : undefined"
                            :data-oriel-sticky="column.key === stickyKey ? '' : undefined"
                        >
                            <Skeleton class="h-4 w-full" />
                        </TableCell>
                        <TableCell v-if="actionsAfterColumns" :class="isStacked ? 'sr-only' : undefined">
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
                <!--
                  A groupsOnly() report: one summary row per group, headed by the group's title as
                  the row header, and nothing else in the body.
                -->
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
                    <!--
                      The group header is a real row between the runs it separates, emitted
                      wherever the server's descriptors say a run opens; the client decides
                      nothing about where.
                    -->
                    <OrielTableGroupHeader
                        v-if="isGrouped && groupedRows.headerAt.get(rowIndex) !== undefined"
                        :descriptor="groupedRows.headerAt.get(rowIndex)!"
                        :heading-tag="`h${heading === undefined ? headingLevel : headingLevel + 1}`"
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
                    <!--
                      v5's fi-selected: a fill plus a start edge. The fill is the stripe's weight,
                      not the vendored bg-muted, which takes muted-foreground text to 4.31:1 in
                      light mode.
                    -->
                    <TableRow
                        v-if="!isRowCollapsed(rowIndex)"
                        :data-oriel-row-key="row._key"
                        :data-oriel-reorderable-row="isReordering ? '' : undefined"
                        :data-oriel-row-grabbed="recordReorder.grabbedKey.value === row._key ? '' : undefined"
                        :data-state="hasSelection && selection.isSelected(row._key) ? 'selected' : undefined"
                        :class="[isStacked ? STACKED_ROW_CLASS : DESKTOP_ROW_CLASS, rowClass(row, rowIndex)]"
                        @click="onRowClick($event, row)"
                    >
                        <!--
                          The reorder cell, replacing the checkbox while the mode is on. Three
                          controls, one move: the grip is the pointer drag handle and the keyboard
                          lift, and the two arrows are the single-pointer, no-drag path WCAG 2.2
                          SC 2.5.7 asks for. All three end at the same step(). Every accessible
                          name interpolates the row's identity, since identical "Reorder" buttons
                          are unusable to a screen reader.
                        -->
                        <OrielTableRowActionsCell
                            v-if="actionsBeforeCells"
                            :align="recordActionsAlignment"
                            leading
                            :actions="recordActions"
                            :row-key="row._key"
                            :hidden-actions="row._hiddenActions"
                            :action-urls="row._actionUrls"
                            :action-props="row._actionProps"
                        />
                        <TableCell v-if="isReordering" :class="isStacked ? 'block px-4' : 'w-10'" @click.stop>
                            <!--
                              A row, not a stack, with 24px targets: WCAG 2.2 SC 2.5.8 (Level AA)
                              asks for 24 by 24 CSS pixels, and a vertical stack measured 20 by 12
                              with the two buttons touching. A row keeps the row height unchanged
                              where stacking two 24px targets would grow it.
                            -->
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
                        <TableCell
                            v-else-if="hasSelection"
                            :class="isStacked ? 'absolute end-4 top-2 z-10 w-auto p-0' : 'w-10'"
                            @click.stop
                        >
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
                            :action-urls="row._actionUrls"
                            :action-props="row._actionProps"
                        />
                        <!--
                          One wrapper per cell, chosen by wrapperFor(), the only place the
                          renderer decides this. The branches are exclusive and eligibility
                          already excluded linked and acting columns from the row anchor, so no
                          wire shape can nest an <a> or <button> inside another.
                        -->
                        <component
                            :is="column.rowHeader ? TableHead : TableCell"
                            v-for="column in visibleColumns"
                            :key="column.key"
                            :scope="column.rowHeader ? 'row' : undefined"
                            data-slot="table-cell"
                            :class="cellClass(column, isStacked)"
                            v-bind="cellBag(row[column.key], 'extraCellAttributes', column.extraCellAttributes)"
                            :data-oriel-editable-cell="isEditableCell(column) ? '' : undefined"
                            :data-oriel-sticky="column.key === stickyKey ? '' : undefined"
                        >
                            <div v-if="isStacked" class="text-sm font-semibold text-muted-foreground" data-slot="table-cell-label">
                                {{ column.label ?? column.key }}
                            </div>
                            <OrielTableCellContent
                                :column="column"
                                :row="row"
                                :record-link-key="recordLinkColumnKey(visibleColumns, row)"
                                :identity-key="identityKey"
                                :open-in-new-tab="recordUrlOpensInNewTab"
                                :tr="tr"
                                :on-record-link-click="onRecordLinkClick"
                            />
                        </component>
                        <OrielTableRowActionsCell
                            v-if="actionsAfterColumns"
                            :align="recordActionsAlignment"
                            :actions="recordActions"
                            :row-key="row._key"
                            :hidden-actions="row._hiddenActions"
                            :action-urls="row._actionUrls"
                            :action-props="row._actionProps"
                        />
                    </TableRow>
                    <!--
                      A group's summary row, after its last row and outside the collapse gate
                      above, so a folded group still shows its total, as v5's does. Suppressed
                      while loading, as the footer is.
                    -->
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
                :columns="footerColumns"
                :has-selection="hasLeadingCell"
                :has-record-actions="hasRecordActions"
                :actions-before-cells="actionsBeforeCells"
                :actions-before-columns="actionsBeforeColumns"
                :has-footer="hasColumnFooter"
                :tr="tr"
            />
        </Table>
        </template>

        <div v-if="$slots['below-content'] || placedFilters('below-content').length > 0" class="mt-4 flex flex-wrap items-center gap-2" data-slot="table-region" data-region="below-content">
            <OrielTableFilters v-if="placedFilters('below-content').length > 0" v-bind="placedFiltersProps('below-content')" />
            <slot name="below-content" />
        </div>

        <OrielTablePagination
            v-if="pagination && (pagination.total ?? props.rows?.length ?? 0) > 0"
            :pagination="pagination"
            :on-page="onPage"
            :on-per-page="onPerPage"
            :tr="tr"
            :extra-attributes="props.extraPaginationAttributes"
        />

        <!--
          below-content: inside the table container, after the pagination bar. v5 renders no
          trigger for this layout, so it carries its own heading.
        -->
        <div
            v-if="panelFilters.length > 0 && filtersLayout === 'below-content'"
            data-slot="table-filters-block"
            data-placement="below-content"
            :class="[panelClasses(), 'mt-4']"
        >
            <OrielTableFilters v-bind="filtersFormProps" :heading="tr('filters', 'Filters')" />
        </div>

        <!--
          after-content and after-content-collapsible: a width-bounded block after everything,
          which is what distinguishes it from below-content. v5 renders below-content inside the
          content container after the pagination bar and after-content outside that container, so
          after-content is last in DOM order with the pagination bar above it. Oriel paints one
          flat container, so the ordering is the distinction.
        -->
        <div
            v-if="panelFilters.length > 0 && (filtersLayout === 'after-content' || filtersLayout === 'after-content-collapsible') && filtersVisible"
            data-slot="table-filters-block"
            data-placement="after-content"
            :class="[panelClasses(), filtersBlockWidth, 'mt-4']"
        >
            <OrielTableFilters v-bind="filtersFormProps" />
        </div>

        <div v-if="$slots.footer || placedFilters('footer').length > 0" class="mt-4 flex flex-wrap items-center gap-2" data-slot="table-region" data-region="footer">
            <OrielTableFilters v-if="placedFilters('footer').length > 0" v-bind="placedFiltersProps('footer')" />
            <slot name="footer" />
        </div>
    </div>
</template>
