// The node owned chrome strings, resolved on the server and carried on the wire
// (ADR-0014). Each is optional so the renderer can fall back to an English
// literal when a prop is absent, which is the tolerance the protocol grants a
// missing prop rather than a normal path.
export interface TableTranslations {
    perPage?: string;
    perPageAll?: string;
    search?: string;
    filters?: string;
    filterAny?: string;
    filtersReset?: string;
    clearFilters?: string;
    removeFilter?: string;
    // The deferred-application Apply button (ADR-0030 D5); absent on a
    // deferFilters(false) table, which applies live and renders no Apply.
    filtersApply?: string;
    // The searchable-filter combobox chrome (ADR-0031 D7), riding a
    // searchable or async filter only.
    filterSearchPrompt?: string;
    filterLoading?: string;
    filterNoResults?: string;
    filterNoOptions?: string;
    actions?: string;
    // The column manager chrome (ADR-0025): the dropdown label and reset, the
    // per-column toggle and reorder arias (interpolated with :label), and the
    // keyboard grab-and-move live-region strings (interpolated with :label and
    // :position of :total).
    columnManager?: string;
    columnManagerReset?: string;
    // Saved views (ADR-0069). The family labels name the drift contract's
    // `unresolved` entries, which travel as family KEYS so a test can assert
    // them and a translation can render them.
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
    toggleColumn?: string;
    reorderColumn?: string;
    reorderGrabbed?: string;
    // Record reordering (ADR-0055 D6). RECORD-SCOPED KEYS, deliberately distinct
    // from the ADR-0025 column reorder pair above: rows move on a different axis
    // and :label is a row identity rather than a column heading. Declaring them
    // here is what makes a typo a build failure rather than a silent fallback to
    // the English literal.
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
    // ADR-0099: announced while the records are withheld.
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
     * ADR-0071's maxSelectableRecords(). Interpolated client side with `:max`,
     * because only the client knows which control is being refused; the server
     * ships the template exactly as it ships `:count` and `:total`.
     */
    selectionCapReached?: string;
    // ADR-0033 editable cells: the composed control name (:label, :record),
    // the pending announcement, and the failure toast title (:label).
    editCell?: string;
    editSaving?: string;
    editFailed?: string;
    // The 419 message (ADR-0033 amendment): an expired session is not a
    // rejected value, so it does not reuse editFailed.
    editExpired?: string;
    // The per-row option states (ADR-0061 V1), riding a select column whose
    // options resolve per row: a lazy list is briefly absent while it is in
    // flight, and a per-row list can be legitimately empty for one row while its
    // neighbour has choices. A table-wide list reaches neither state.
    editOptionsLoading?: string;
    editOptionsEmpty?: string;
    // The searchable cell's own state (v5's `searchableOptions()`): a term that
    // matched nothing. Separate from editOptionsEmpty because "this row offers
    // nothing" and "nothing here matches what you typed" are different facts,
    // and a reader who has just typed needs to be told which they are seeing.
    editOptionsNoResults?: string;
    // ADR-0034: the footer summary region's accessible name. The two row
    // headings ("This page", "Total") are NOT here: which rows exist is a
    // server decision, so they ride the rows themselves.
    summary?: string;
    // ADR-0034 C1b: the copy trigger's accessible name (:label, the swatch's
    // own name) and the honest report for an unavailable clipboard.
    copy?: string;
    copyFailed?: string;
    // ADR-0034 L1 columns-layout mode. The sort control is the whole sort
    // affordance there, because the header that normally carries it is gone;
    // these ride a layout table with at least one sortable column, exactly as
    // v5 gates its own on count($sortableColumns).
    sortBy?: string;
    sortNone?: string;
    sortDirection?: string;
    sortAscending?: string;
    sortDescending?: string;
    // Record grouping (ADR-0058), riding a table that declares groups. The two
    // direction strings above are REUSED rather than duplicated, because a
    // direction means the same thing whichever control states it. groupCollapse,
    // groupContinued and groupSelect are interpolated client side with the
    // group's own :title: a page whose toggles all announce identically is
    // unusable, which is the reasoning the copy and reorder chrome already carry.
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
    /** ADR-0071: emitted only by a table that declared extremePaginationLinks(). */
    paginationFirst?: string;
    paginationLast?: string;
    paginationSummary?: string;
}

// Resolves a node owned string to its wire value or the English tolerance
// fallback (ADR-0014). The table owns the single implementation and threads it
// into its child regions so every chrome string resolves through one place.
export type TableTr = (key: keyof TableTranslations, fallback: string) => string;
