import { computed, type ComputedRef, ref, watch } from "vue";
import { flattenSignature } from "@/lib/filterParams";
import type { TableFilterState, TableSearchState, TableTab } from "./orielTableState";

// The reactive table props the selection reads: search and filters to know when
// to clear itself, and the pagination total to size the all-matching mode.
interface SelectionProps {
    search?: TableSearchState;
    filters?: TableFilterState[];
    // The applied per-column search terms. A column search is query state like the global term, so
    // it belongs in the signature below; v5 clears the selection on one too.
    columnSearches?: Record<string, string>;
    tabs?: TableTab[];
    pagination?: { total?: number };
    // The rendered rows, read only to count matching records on a table that carries no pagination
    // block (see `total` below).
    rows?: unknown[];
    // The table declined the cross-page offer, so the banner never offers "Select all :total".
    selectCurrentPageOnly?: boolean;
    // maxSelectableRecords(): the client half of a cap the server also enforces. Absent unless
    // declared.
    maxSelectableRecords?: number;
    // deselectAllRecordsWhenFiltered(false). Positive on the wire because Vue coerces an absent
    // boolean prop to false, so a negative flag would read as an opt-out on every table.
    keepSelectionWhenFiltered?: boolean;
    // The survivors the server computed for the selection a bulk action just submitted. Absent on
    // an ordinary render, which leaves the selection alone.
    reconciledSelection?: SelectionPayload;
}

/**
 * Whether a loaded row may be selected. A key the current page does not carry answers true: the
 * client only knows its own rows, and the server applies the same predicate when it resolves a
 * mode=all selection.
 */
type RowSelectablePredicate = (key: string) => boolean;

export type SelectionMode = "explicit" | "all";

// The mode-aware descriptor a bulk action submits: explicit sends the literal keys, all sends the
// exclude list and rides the query string.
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
    /** The declared cap, or null on a table that set none. */
    cap: ComputedRef<number | null>;
    /**
     * Whether ticking these keys would stay within the cap. Mirrors v5's `areRecordsToggleable()`,
     * including its early trues for no cap and for a cap of one (where a tick replaces the
     * selection).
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
 * The table's row selection. Explicit mode holds a set of reserved `_key` values. All mode means
 * every record matching the current search and filters across every page, tracked as the whole set
 * minus an exclude list, as Filament does.
 *
 * The selection is component-local, so preserveState navigation keeps it (with its mode and
 * exclude set) across page and sort changes and across a bulk action's redirect back. It clears on
 * a search or filter change, the Filament default, so an exclude set never outlives the query it
 * describes.
 */
export function useOrielSelection(props: SelectionProps, isRowSelectable: RowSelectablePredicate = () => true): OrielSelection {
    const mode = ref<SelectionMode>("explicit");
    const selected = ref<Set<string>>(new Set());
    const deselected = ref<Set<string>>(new Set());

    /**
     * The query-state signature this selection watches. A filter's value is a field map, and a
     * query builder's is a rule tree, so values are flattened to their leaves rather than
     * interpolated: every object stringifies to `[object Object]`, which would keep the signature
     * constant across a real change. Field order is normalised. The walk is shared with the URL
     * writer, so a new value shape is never new to only one of them.
     */
    function querySignature(): string {
        // The active list tab too: a switch changes the matching set as a filter does (ADR-0157).
        const parts = [props.search?.value ?? "", `tab:${props.tabs?.find((tab) => tab.active === true)?.key ?? ""}`];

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
            // The opt-out keeps the mode and exclude set too, as v5 does: a tracking selection
            // then means everything matching the new query minus the unticked rows, since the
            // server re-resolves the set from the query string at submit.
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

    // The number of records the current query matches. A `paginated(false)` table has no
    // pagination block, so there the row count is the matching total; `?? 0` would zero the
    // all-mode count, hide the select-all offer and paint "All 0 selected".
    const total = computed(() => props.pagination?.total ?? props.rows?.length ?? 0);

    const count = computed(() =>
        mode.value === "all" ? Math.max(0, total.value - deselected.value.size) : selected.value.size,
    );

    const keys = computed(() => [...selected.value]);
    const deselectedKeys = computed(() => [...deselected.value]);

    // Everything matching is selected: all mode with an empty exclude set. This
    // is the "All :total selected" banner state and hides the select-all offer.
    const allSelected = computed(() => mode.value === "all" && deselected.value.size === 0);

    // Null rather than Infinity, so "no cap" is a state a template can read.
    const cap = computed(() => props.maxSelectableRecords ?? null);

    function canToggle(all: string[]): boolean {
        const limit = cap.value;
        // A row that cannot be ticked costs nothing, as the header's page toggle skips it.
        const keys = all.filter((key) => isRowSelectable(key));

        if (limit === null) {
            return true;
        }

        // v5's early true for a cap of one, where a tick replaces rather than adds (v5's
        // selectRecords() slices to one, table.js:143-147).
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

    // Filament's eager offer: shown whenever a selection exists and not every matching record is
    // selected. Hidden outright once the matching set exceeds the cap, as v5 does, since a "Select
    // all 400" that selects 50 would lie.
    const canSelectAll = computed(
        () =>
            props.selectCurrentPageOnly !== true &&
            count.value > 0 &&
            count.value < total.value &&
            (cap.value === null || total.value <= cap.value),
    );

    // A row the predicate refuses never reads selected, which matters most in all mode, where the
    // default is selected unless excluded.
    function isSelected(key: string): boolean {
        if (!isRowSelectable(key)) {
            return false;
        }

        return mode.value === "all" ? !deselected.value.has(key) : selected.value.has(key);
    }

    // In all mode a click on a row toggles its exclude membership (unticking adds
    // it, re-ticking removes it); in explicit mode it toggles the selection set.
    function toggle(key: string): void {
        // The guard lives here, not only in the template, so a programmatic toggle cannot select a
        // row that renders no checkbox.
        if (!isRowSelectable(key)) {
            return;
        }

        // The cap, checked here as well as on the disabled attribute, because a programmatic
        // toggle bypasses the template.
        if (!canToggle([key])) {
            return;
        }

        if (mode.value === "all") {
            const next = new Set(deselected.value);
            next.has(key) ? next.delete(key) : next.add(key);
            deselected.value = next;

            return;
        }

        if (cap.value === 1) {
            selected.value = selected.value.has(key) ? new Set() : new Set([key]);

            return;
        }

        const next = new Set(selected.value);
        next.has(key) ? next.delete(key) : next.add(key);
        selected.value = next;
    }

    function togglePage(keys: string[]): void {
        // Header select-all skips rows it cannot tick, as v5's header checkbox never sees a
        // non-selectable row.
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
     * Replaces the selection with what the server stood behind, never merges: the survivors answer
     * which of the sent keys still count, so anything kept beside them is the phantom the
     * reconciliation drops. The mode is replaced too, so an all-mode selection comes back as all
     * mode with a pruned exclude list.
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
     * A render carrying no survivors changes nothing: the ordinary case, and the
     * deselectRecordsAfterCompletion case, whose handler does not reconcile. A payload whose mode
     * is neither known value is ignored rather than guessed, since a wrong guess would mis-report
     * the count.
     */
    watch(
        () => props.reconciledSelection,
        (reconciled) => {
            if (reconciled === undefined) {
                return;
            }

            // Checked against both known modes, so an unrecognised mode carrying `records` is not
            // applied as explicit.
            const known =
                (reconciled.mode === "all" && Array.isArray(reconciled.deselected)) ||
                (reconciled.mode === "explicit" && Array.isArray(reconciled.records));

            if (known) {
                replaceWith(reconciled);
            }
        },
        { immediate: true },
    );

    // The header checkbox reflects the current page only: checked when every rendered row is
    // selected, indeterminate when some are. isSelected() folds the mode in, so an all-mode page
    // with one unticked row reads indeterminate.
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

    // The submission descriptor: explicit carries the literal keys, all carries the exclude list
    // (search and filter state rides the URL).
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
