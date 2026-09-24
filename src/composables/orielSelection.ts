import { computed, type ComputedRef, ref, watch } from "vue";
import { flattenSignature } from "@/lib/filterParams";
import type { TableFilterState, TableSearchState } from "./orielTableState";

// The reactive table props the selection reads: search and filters to know when
// to clear itself, and the pagination total to size the all-matching mode.
interface SelectionProps {
    search?: TableSearchState;
    filters?: TableFilterState[];
    // The applied per-column search terms (ADR-0051 D3). A column search is
    // query state exactly as the global term is, so it belongs in the signature
    // below; v5 clears the selection on one too
    // (`packages/tables/src/Concerns/CanSearchRecords.php:43-65`, verified at
    // v5.7.5, where updatedTableColumnSearches deselects and resets the page for
    // the same reasons updatedTableSearch does).
    columnSearches?: Record<string, string>;
    pagination?: { total?: number };
    // The rendered rows, read ONLY to answer "how many records match" on a
    // table that carries no pagination block (ADR-0071 amendment). See the
    // `total` computed below for why that is the correct answer rather than a
    // fallback.
    rows?: unknown[];
    // ADR-0040 T2: the table declined the cross-page offer, so the banner never
    // offers "Select all :total" and the selection stays what the reader sees.
    selectCurrentPageOnly?: boolean;
    // ADR-0071's maxSelectableRecords(). The CLIENT half of a cap the server
    // enforces twice as well; absent on every table that declared none.
    maxSelectableRecords?: number;
    // The ADR-0040 amendment: deselectAllRecordsWhenFiltered(false) on the core
    // side. Positive on the wire rather than a false-valued mirror of the setter,
    // because Vue coerces an ABSENT boolean defineProps prop to false, so a
    // negative flag would read as an opt-out on every table that never asked.
    keepSelectionWhenFiltered?: boolean;
    // The survivors the server computed for the selection a bulk action just
    // submitted (ADR-0026 D4). Absent on every ordinary render, which is what
    // "leave the selection alone" looks like.
    reconciledSelection?: SelectionPayload;
}

/**
 * Whether a LOADED row may be selected at all (ADR-0040 S2). A key the current
 * page does not carry answers true, which is correct rather than lax: the client
 * only knows the rows it has, and the server applies the same predicate again
 * when it resolves a mode=all selection, so the wire can never widen the set.
 */
type RowSelectablePredicate = (key: string) => boolean;

export type SelectionMode = "explicit" | "all";

// The mode-aware descriptor a bulk action submits (ADR-0022 D5): explicit sends
// the literal keys, all sends the exclude list and rides the query string.
export type SelectionPayload =
    | { mode: "explicit"; records: string[] }
    | { mode: "all"; deselected: string[] };

export interface OrielSelection {
    mode: ComputedRef<SelectionMode>;
    count: ComputedRef<number>;
    total: ComputedRef<number>;
    keys: ComputedRef<string[]>;
    deselectedKeys: ComputedRef<string[]>;
    allSelected: ComputedRef<boolean>;
    canSelectAll: ComputedRef<boolean>;
    /** ADR-0071: the declared cap, or null on a table that set none. */
    cap: ComputedRef<number | null>;
    /**
     * ADR-0071: whether ticking these keys would stay within the cap. v5's own
     * `areRecordsToggleable()` (`resources/js/components/table.js:269-289`),
     * including its two early trues: no cap, and a cap of one, which is v5's
     * radio mode where the checkbox column is suppressed outright.
     */
    canToggle: (keys: string[]) => boolean;
    isSelected: (key: string) => boolean;
    toggle: (key: string) => void;
    togglePage: (pageKeys: string[]) => void;
    selectAllMatching: () => void;
    clear: () => void;
    pageState: (pageKeys: string[]) => boolean | "indeterminate";
    payload: () => SelectionPayload;
    replaceWith: (payload: SelectionPayload) => void;
}

/**
 * The table's row selection (ADR-0019 D2, ADR-0022 D3). Explicit mode holds a set
 * of reserved `_key` values. All mode means every record matching the current
 * search and filters across every page, tracked as the whole set minus an
 * exclude list the reader builds by unticking rows, mirroring Filament's tracking
 * model: in all mode a row reads selected unless it is in the exclude set, and
 * the effective count is the grand total minus that set.
 *
 * The selection is component-local state, so the preserveState navigation the
 * table already uses keeps it (and the mode, and the exclude set) across a page
 * or sort change by construction, and a bulk action's own preserveState visit
 * keeps it across the redirect back. It clears in either mode on a search or
 * filter change, matching the verified Filament default and keeping the client
 * exclude set from surviving a query it no longer describes.
 */
export function useOrielSelection(props: SelectionProps, isRowSelectable: RowSelectablePredicate = () => true): OrielSelection {
    const mode = ref<SelectionMode>("explicit");
    const selected = ref<Set<string>>(new Set());
    const deselected = ref<Set<string>>(new Set());

    /**
     * The query-state signature this selection watches. A filter's applied value
     * is a FIELD MAP since ADR-0051 D1, so it has to be flattened rather than
     * interpolated: every object stringifies to the same `[object Object]`, which
     * would have left the signature constant and the selection alive across a
     * filter change that no longer describes it. Field order is normalised so a
     * re-serialisation that happens to emit the same fields in a different order
     * does not read as a change.
     *
     * ADR-0054 makes the flattening STRUCTURAL rather than one level deep. The
     * fix above flattened a field map whose values were scalars and lists of
     * scalars; a rule tree is a list of OBJECTS, so `[...value].join(",")` would
     * have produced "[object Object],[object Object]" and reinstated the exact
     * defect at one more level of nesting — two different queries with the same
     * rule count reading as the same query. The walk it now shares with the URL
     * writer descends to the leaves, so a value shape neither one has seen
     * before is never new to only one of them.
     */
    function querySignature(): string {
        const parts = [props.search?.value ?? ""];

        for (const filter of props.filters ?? []) {
            parts.push(`${filter.name}:${flattenSignature("", filter.value ?? {})}`);
        }

        for (const [key, term] of Object.entries(props.columnSearches ?? {}).sort()) {
            parts.push(`${key}~${term}`);
        }

        return parts.join(" ");
    }

    watch(
        querySignature,
        () => {
            // The opt-out keeps the mode too, exclude set and all, which is what
            // v5 does and what an author asking for it wants: a tracking-mode
            // selection then means "everything matching the NEW query, minus the
            // rows I unticked", because the server re-resolves the matching set
            // from the query string that rides along at submit time.
            if (props.keepSelectionWhenFiltered) {
                return;
            }

            mode.value = "explicit";
            selected.value = new Set();
            deselected.value = new Set();
        },
    );

    // Exposed as a computed so a consumer reads the mode but cannot mutate it;
    // the internal ref is the source the transitions below write.
    const modeView = computed<SelectionMode>(() => mode.value);

    // The number of records the current query MATCHES, which is not the same
    // question as how many are on screen — except on a table that does not
    // paginate, where it is exactly the same question. `paginated(false)` omits
    // the pagination block (ADR-0071 D2), so the row count IS the matching total
    // there, and reading `?? 0` instead would zero the all-mode count, hide the
    // select-all-matching offer and paint "All 0 selected". ADR-0071 D2 measured
    // this cell as unaffected, which was true of v5 and false here.
    const total = computed(() => props.pagination?.total ?? props.rows?.length ?? 0);

    const count = computed(() =>
        mode.value === "all" ? Math.max(0, total.value - deselected.value.size) : selected.value.size,
    );

    const keys = computed(() => [...selected.value]);
    const deselectedKeys = computed(() => [...deselected.value]);

    // Everything matching is selected: all mode with an empty exclude set. This
    // is the "All :total selected" banner state and hides the select-all offer.
    const allSelected = computed(() => mode.value === "all" && deselected.value.size === 0);

    // ADR-0071's cap. Null rather than Infinity, so "no cap" is a distinguishable
    // state a template can read rather than a sentinel it has to compare against.
    const cap = computed(() => props.maxSelectableRecords ?? null);

    function canToggle(keys: string[]): boolean {
        const limit = cap.value;

        if (limit === null) {
            return true;
        }

        // v5's own early true for a cap of one, and it is not a courtesy: that
        // is its radio mode, where every checkbox site is gated on
        // `$maxSelectableRecords !== 1` and no checkbox renders at all
        // (`resources/views/index.blade.php:772`, v5.7.6).
        if (limit === 1) {
            return true;
        }

        const already = keys.filter((key) => isSelected(key));

        // Untelling is always allowed: a click that only REMOVES cannot exceed
        // a maximum, and refusing it would trap a reader who overshot.
        if (already.length === keys.length) {
            return true;
        }

        return count.value + (keys.length - already.length) <= limit;
    }

    // The Filament-eager offer (ADR-0022 D3): shown whenever a selection exists
    // and not every matching record is already selected, so after a single row.
    //
    // ADR-0071 adds the cap: v5 hides the cross-page offer outright once the
    // matching set is larger than the cap rather than offering a truncated one
    // (`table.js:207-235`), which is the right call — a "Select all 400" that
    // selects 50 would be a lie in the label.
    const canSelectAll = computed(
        () =>
            props.selectCurrentPageOnly !== true &&
            count.value > 0 &&
            count.value < total.value &&
            (cap.value === null || total.value <= cap.value),
    );

    // A row the predicate refuses never reads selected, which matters most in
    // all mode, where the default answer is "selected unless excluded"
    // (ADR-0040 S2).
    function isSelected(key: string): boolean {
        if (!isRowSelectable(key)) {
            return false;
        }

        return mode.value === "all" ? !deselected.value.has(key) : selected.value.has(key);
    }

    // In all mode a click on a row toggles its exclude membership (unticking adds
    // it, re-ticking removes it); in explicit mode it toggles the selection set.
    function toggle(key: string): void {
        // The row renders no checkbox, and it cannot be selected programmatically
        // either: the guard lives here rather than only in the template, so the
        // two answers cannot drift (ADR-0040 S2).
        if (!isRowSelectable(key)) {
            return;
        }

        // The cap, checked HERE as well as on the disabled attribute, for the
        // same reason the predicate above is: the two answers cannot be allowed
        // to drift, and a programmatic toggle bypasses the template entirely.
        if (!canToggle([key])) {
            return;
        }

        if (mode.value === "all") {
            const next = new Set(deselected.value);
            next.has(key) ? next.delete(key) : next.add(key);
            deselected.value = next;

            return;
        }

        const next = new Set(selected.value);
        next.has(key) ? next.delete(key) : next.add(key);
        selected.value = next;
    }

    // Selects every row on the page when any is unselected, and clears the page's
    // rows when all are already selected, matching the header checkbox. In all
    // mode this moves the page's keys in and out of the exclude set; in explicit
    // mode it moves them in and out of the selection set. Rows on other pages are
    // untouched.
    function togglePage(keys: string[]): void {
        // Header select-all skips the rows it cannot tick, matching v5, whose
        // header checkbox scans rendered checkboxes and therefore never sees a
        // non-selectable row (ADR-0040 S2).
        const pageKeys = keys.filter((key) => isRowSelectable(key));
        const allOnPageSelected = pageKeys.length > 0 && pageKeys.every((key) => isSelected(key));

        // All or nothing at the cap, which is v5's shape: its header checkbox is
        // disabled outright when ticking the page's remainder would overshoot,
        // rather than ticking as many as fit.
        if (!canToggle(pageKeys)) {
            return;
        }

        if (mode.value === "all") {
            const next = new Set(deselected.value);

            for (const key of pageKeys) {
                allOnPageSelected ? next.add(key) : next.delete(key);
            }

            deselected.value = next;

            return;
        }

        const next = new Set(selected.value);

        for (const key of pageKeys) {
            allOnPageSelected ? next.delete(key) : next.add(key);
        }

        selected.value = next;
    }

    // Takes the "Select all :total" offer: switch to all mode with an empty
    // exclude set, so every matching record across every page is selected.
    function selectAllMatching(): void {
        // The offer is hidden past the cap, and the guard is here too because
        // this is a public method the host could call directly.
        if (cap.value !== null && total.value > cap.value) {
            return;
        }

        mode.value = "all";
        selected.value = new Set();
        deselected.value = new Set();
    }

    function clear(): void {
        mode.value = "explicit";
        selected.value = new Set();
        deselected.value = new Set();
    }

    /**
     * REPLACES the selection with what the server stood behind, never merges
     * with it (ADR-0026 D4). A merge would be the defect rather than a fix: the
     * survivors are the answer to "which of the keys you sent still count", so
     * anything the client keeps beside them is exactly the phantom the
     * reconciliation exists to drop.
     *
     * Replacing also carries the MODE, which is why this is not two setters. An
     * all-mode selection comes back as all mode with a pruned exclude list, and
     * writing only the list would leave a client in explicit mode holding an
     * exclude set it never reads.
     */
    function replaceWith(payload: SelectionPayload): void {
        if (payload.mode === "all") {
            mode.value = "all";
            selected.value = new Set();
            deselected.value = new Set(payload.deselected);

            return;
        }

        mode.value = "explicit";
        selected.value = new Set(payload.records);
        deselected.value = new Set();
    }

    /**
     * The arrival. A render carrying no survivors changes nothing, which is the
     * ordinary case and also the deselectRecordsAfterCompletion case: the
     * handler for such an action does not reconcile, so there is nothing to
     * apply, and the client's own clear on the success branch runs after this
     * watcher either way.
     *
     * Tolerant per ADR-0002: a payload whose mode is neither of the two known
     * values is ignored rather than applied as a guess, since applying it wrong
     * would silently mis-report the count.
     */
    watch(
        () => props.reconciledSelection,
        (reconciled) => {
            if (reconciled === undefined) {
                return;
            }

            // The mode is checked against BOTH known values rather than
            // branching on "all" and treating everything else as explicit: an
            // unrecognised mode carrying a `records` array would otherwise be
            // applied as an explicit selection, which is the guess this refuses.
            const known =
                (reconciled.mode === "all" && Array.isArray(reconciled.deselected)) ||
                (reconciled.mode === "explicit" && Array.isArray(reconciled.records));

            if (known) {
                replaceWith(reconciled);
            }
        },
        { immediate: true },
    );

    // The header checkbox reflects the current page only (ADR-0019 D2): checked
    // when every rendered row is selected, indeterminate when some are, unchecked
    // otherwise. isSelected() folds the mode in, so an all-mode page with one
    // unticked row reads indeterminate.
    function pageState(keys: string[]): boolean | "indeterminate" {
        const pageKeys = keys.filter((key) => isRowSelectable(key));

        if (pageKeys.length === 0) {
            return false;
        }

        const selectedOnPage = pageKeys.filter((key) => isSelected(key)).length;

        if (selectedOnPage === 0) {
            return false;
        }

        return selectedOnPage === pageKeys.length ? true : "indeterminate";
    }

    // The submission descriptor (ADR-0022 D5): explicit carries the literal keys,
    // all carries the exclude list (the search and filter state rides the URL).
    function payload(): SelectionPayload {
        return mode.value === "all"
            ? { mode: "all", deselected: [...deselected.value] }
            : { mode: "explicit", records: [...selected.value] };
    }

    return {
        mode: modeView,
        count,
        total,
        keys,
        deselectedKeys,
        allSelected,
        canSelectAll,
        cap,
        canToggle,
        replaceWith,
        isSelected,
        toggle,
        togglePage,
        selectAllMatching,
        clear,
        pageState,
        payload,
    };
}
