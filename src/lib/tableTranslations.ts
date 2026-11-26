// The node-owned chrome strings, resolved on the server and carried on the wire. Each is optional
// so the renderer can fall back to an English literal when a prop is absent, a tolerance rather
// than a normal path.
export interface TableTranslations {
    perPage?: string;
    perPageAll?: string;
    search?: string;
    filters?: string;
    filterAny?: string;
    filtersReset?: string;
    clearFilters?: string;
    removeFilter?: string;
    // The deferred-application Apply button; absent on a deferFilters(false) table, which applies
    // live.
    filtersApply?: string;
    // The searchable-filter combobox chrome, riding a searchable or async filter only.
    filterSearchPrompt?: string;
    filterLoading?: string;
    filterNoResults?: string;
    filterNoOptions?: string;
    actions?: string;
    // The column manager chrome: the dropdown label and reset, the per-column toggle and reorder
    // arias (with :label), and the keyboard grab-and-move live-region strings (with :label and
    // :position of :total).
    columnManager?: string;
    columnManagerReset?: string;
    columnsSaveFailed?: string;
    savedViewShortcuts?: string;
    // Saved views. The family labels name the `unresolved` entries, which travel as family keys so
    // a test can assert them and a translation can render them.
    savedViews?: string;
    savedViewsClear?: string;
    savedViewsSave?: string;
    savedViewsSaveHeading?: string;
    savedViewsSaveLabel?: string;
    savedViewsSaveConfirm?: string;
    savedViewsSaveCancel?: string;
    savedViewsSaveColumns?: string;
    savedViewShared?: string;
    savedViewDefault?: string;
    savedViewModified?: string;
    savedViewDelete?: string;
    savedViewUnresolved?: string;
    savedViewUnknown?: string;
    savedViewFamilySort?: string;
    savedViewFamilyGroup?: string;
    savedViewFamilySearch?: string;
    savedViewFamilyColumnSearch?: string;
    savedViewFamilyFilter?: string;
    savedViewFamilyPerPage?: string;
    savedViewFamilyTab?: string;
    // The list tab strip's accessible name (ADR-0157).
    tabsLabel?: string;
    toggleColumn?: string;
    reorderColumn?: string;
    reorderGrabbed?: string;
    // Record reordering. Record-scoped keys, apart from the column reorder pair above: rows move
    // on another axis and :label is a row identity. Declaring them here makes a typo a build
    // failure rather than a silent English fallback.
    reorderRecords?: string;
    reorderRecordsDone?: string;
    reorderRecord?: string;
    reorderRecordUp?: string;
    reorderRecordDown?: string;
    reorderRecordGrabbed?: string;
    reorderRecordMoved?: string;
    reorderRecordDropped?: string;
    reorderRecordCancelled?: string;
    reorderRecordSaved?: string;
    reorderRecordFailed?: string;
    reorderMoved?: string;
    reorderDropped?: string;
    reorderCancelled?: string;
    filteredEmptyHeading?: string;
    // Announced while the records are withheld.
    loading?: string;
    filteredEmptyDescription?: string;
    filteredEmptyReset?: string;
    selectedCount?: string;
    clearSelection?: string;
    selectRow?: string;
    selectPage?: string;
    bulkActions?: string;
    selectAllMatching?: string;
    allSelected?: string;
    /**
     * maxSelectableRecords(). Interpolated client side with `:max`, because only the client knows
     * which control is refused; the server ships the template as it ships `:count` and `:total`.
     */
    selectionCapReached?: string;
    // Editable cells: the composed control name (:label, :record), the pending announcement, and
    // the failure toast title (:label).
    editCell?: string;
    editSaving?: string;
    editFailed?: string;
    // The 419 message: an expired session is not a rejected value, so it does not reuse
    // editFailed.
    editExpired?: string;
    // The per-row option states, riding a select column whose options resolve per row: a lazy list
    // is briefly absent in flight, and a per-row list can be empty for one row while its neighbour
    // has choices.
    editOptionsLoading?: string;
    editOptionsEmpty?: string;
    // The searchable cell's no-match state. Apart from
    // editOptionsEmpty because "this row offers nothing" and "nothing matches what you typed" are
    // different facts.
    editOptionsNoResults?: string;
    // The footer summary region's accessible name. The row headings ("This page", "Total") ride
    // the rows, since which rows exist is a server decision.
    summary?: string;
    // The copy trigger's accessible name (:label) and the report for an unavailable clipboard.
    copy?: string;
    copyFailed?: string;
    // Columns-layout mode. The sort control is the whole sort affordance there, since the header
    // is gone; these ride a layout table with a sortable column, as v5 gates its own on
    // count($sortableColumns).
    sortBy?: string;
    sortNone?: string;
    sortDirection?: string;
    sortAscending?: string;
    sortDescending?: string;
    // Record grouping, riding a table that declares groups. The two direction strings above are
    // reused. groupCollapse, groupContinued and groupSelect interpolate the group's :title client
    // side, since toggles that all announce identically are unusable.
    group?: string;
    groupBy?: string;
    groupNone?: string;
    groupCollapse?: string;
    groupContinued?: string;
    groupSelect?: string;
    // The per-row disclosure for a collapsible layout container.
    toggleRowDetails?: string;
    paginationPrevious?: string;
    paginationNext?: string;
    paginationMore?: string;
    /** Emitted only by a table that declared extremePaginationLinks(). */
    paginationFirst?: string;
    paginationLast?: string;
    paginationSummary?: string;
}

// Resolves a node-owned string to its wire value or the English fallback. The table owns the one
// implementation and threads it into its child regions.
export type TableTr = (key: keyof TableTranslations, fallback: string) => string;
