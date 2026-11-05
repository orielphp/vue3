import { computed, ref, watch, type ComputedRef } from "vue";
import type { TableGroupDescriptor, TableGroupState } from "@/composables/orielTableState";
import type { OrielSelection } from "@/composables/orielSelection";

/**
 * The table's row groups: the inverse index from the server's descriptors, the reader's collapse
 * toggles, the group checkbox, and the rows of a groups-only report. Called where the index stood,
 * so the watch that resets the folds keeps its place.
 */
export function useOrielTableGroups(
    props: { groups?: TableGroupDescriptor[]; group?: TableGroupState },
    state: {
        isReordering: ComputedRef<boolean>;
        orderedRows: ComputedRef<{ _key: string }[]>;
        displayRows: ComputedRef<unknown[]>;
        isRowSelectable: (key: string) => boolean;
        hasSelection: ComputedRef<boolean>;
        isGroupsOnly: ComputedRef<boolean>;
        selection: Pick<OrielSelection, "cap" | "pageState" | "togglePage" | "canToggle">;
        capReachedLabel: ComputedRef<string>;
    },
) {
    // The server hands over finished descriptors, so the client derives no title, boundary or collapse
    // key: a title can come from a getTitleFromRecordUsing() closure, which cannot travel. Computed
    // here is the inverse index the template needs, which row opens which run and which run each row
    // belongs to, from one walk of the descriptors' counts.
    const groupedRows = computed(() => {
        const headerAt = new Map<number, TableGroupDescriptor>();
        const keyAt = new Map<number, string>();
        // The row index a group's summary follows, for runs the server gave one (a group continuing
        // onto the next page has none yet).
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

    const isGrouped = computed(() => (props.groups?.length ?? 0) > 0 && !state.isReordering.value);

    // The reader's collapse toggles, stored as the delta from what the server declared, as
    // OrielSection's persisted collapse does, so a server-side change to collapsedGroupsByDefault() is
    // not overridden by a stale absolute. In memory only, with no request: v5's is a plain Alpine
    // array too, so its collapse dies on reload.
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

    // Picking a different group resets the folds, as v5 does; otherwise the toggles would survive the
    // visit (navigate() preserves component state) and an old grouping's key could collide with a new
    // one.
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

    // The group checkbox selects the whole group across every page, v5's default: the server sends the
    // group's keys, and they join the selection through togglePage(), into the explicit list or out of
    // the except-list, so the envelope needs no third mode. Without them (selectCurrentPageOnly(), or
    // a records() table) it covers the rows rendered here, the whole group on a single-page source.
    function groupSelectionKeys(groupKey: string): string[] {
        const whole = props.groups?.find((descriptor) => descriptor.key === groupKey)?.keys;

        if (whole !== undefined) {
            return whole;
        }

        const keys: string[] = [];

        state.orderedRows.value.forEach((row, index) => {
            if (groupedRows.value.keyAt.get(index) === groupKey && state.isRowSelectable(row._key)) {
                keys.push(row._key);
            }
        });

        return keys;
    }

    function groupSelectState(groupKey: string): boolean | "indeterminate" | null {
        // No group checkbox at a cap of one, where a tick replaces rather than adds: one click would
        // otherwise select a whole group the server then refuses.
        if (!state.hasSelection.value || state.selection.cap.value === 1) {
            return null;
        }

        const keys = groupSelectionKeys(groupKey);

        return keys.length === 0 ? null : state.selection.pageState(keys);
    }

    function toggleGroupSelection(groupKey: string): void {
        state.selection.togglePage(groupSelectionKeys(groupKey));
    }

    // The cap message when this group's click is the one refused, v5's disabled group checkbox.
    function groupSelectRefusedLabel(groupKey: string): string | undefined {
        return state.selection.canToggle(groupSelectionKeys(groupKey)) ? undefined : state.capReachedLabel.value;
    }

    // A groupsOnly() report's rows: every group the server summarized, each naming every summarized
    // column, empty where nothing came out.
    const groupsOnlyRows = computed(() =>
        state.isGroupsOnly.value ? (props.groups ?? []).filter((descriptor) => descriptor.summary !== undefined) : [],
    );
    const hasNoRows = computed(() => (state.isGroupsOnly.value ? groupsOnlyRows.value.length === 0 : state.displayRows.value.length === 0));

    return { groupedRows, isGrouped, isGroupCollapsed, toggleGroup, isRowCollapsed, groupSelectState, toggleGroupSelection, groupSelectRefusedLabel, groupsOnlyRows, hasNoRows };
}
