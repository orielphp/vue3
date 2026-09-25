import { describe, expect, it } from "vitest";
import { nextTick, reactive } from "vue";
import { useOrielSelection } from "@/composables/orielSelection";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

/**
 * The selection's query-state signature. A filter's applied `value` is a field-map object, so
 * interpolating it would stringify every filter to the identical "[object Object]" and a selection
 * would survive a filter change that no longer described it. The signature flattens the field
 * map's entries (sorted, so a re-serialisation in another key order is not a change) and folds in
 * the applied per-column searches.
 *
 * These assert what a reader would notice, the selection state itself (isSelected/count), never
 * the signature string, which orielSelection.ts does not expose.
 */
describe("orielSelection query signature (ADR-0051 regression)", () => {
    it("drops the selection when a filter's field map changes", async () => {
        const props = reactive({
            pagination: { total: 3 },
            filters: [{ name: "role", label: "Role", value: { value: "admin" } }],
        });
        const selection = useOrielSelection(props);

        selection.toggle("1");
        expect(selection.isSelected("1")).toBe(true);

        props.filters[0]!.value = { value: "member" };
        await nextTick();

        expect(selection.isSelected("1")).toBe(false);
    });

    it("drops the selection when only one member of a multiple filter's values changes", async () => {
        const props = reactive({
            pagination: { total: 3 },
            filters: [{ name: "role", label: "Role", value: { values: ["admin", "member"] } }],
        });
        const selection = useOrielSelection(props);

        selection.toggle("1");
        expect(selection.isSelected("1")).toBe(true);

        // Same length, same first member — only the second member differs.
        props.filters[0]!.value = { values: ["admin", "other"] };
        await nextTick();

        expect(selection.isSelected("1")).toBe(false);
    });

    it("drops the selection when an applied columnSearches entry changes", async () => {
        const props = reactive({
            pagination: { total: 3 },
            columnSearches: { email: "ada" },
        });
        const selection = useOrielSelection(props);

        selection.toggle("1");
        expect(selection.isSelected("1")).toBe(true);

        props.columnSearches.email = "grace";
        await nextTick();

        expect(selection.isSelected("1")).toBe(false);
    });

    it("survives a non-query change, the positive control", async () => {
        const props = reactive({
            pagination: { total: 3 },
            filters: [{ name: "role", label: "Role", value: { value: "admin" } }],
        });
        const selection = useOrielSelection(props);

        selection.toggle("1");
        expect(selection.isSelected("1")).toBe(true);

        // A page or sort change reaches this composable only through pagination (it takes no sort
        // or page props), leaving the search, filter and column-search state the signature reads
        // untouched, so the selection must survive it.
        props.pagination.total = 30;
        await nextTick();

        expect(selection.isSelected("1")).toBe(true);
    });

    it("survives a filter change under the keepSelectionWhenFiltered opt-out", async () => {
        const props = reactive({
            pagination: { total: 3 },
            filters: [{ name: "role", label: "Role", value: { value: "admin" } }],
            keepSelectionWhenFiltered: true,
        });
        const selection = useOrielSelection(props);

        selection.toggle("1");
        expect(selection.isSelected("1")).toBe(true);

        props.filters[0]!.value = { value: "member" };
        await nextTick();

        expect(selection.isSelected("1")).toBe(true);
    });

    it("is not dropped when the same fields arrive in a different key order", async () => {
        const props = reactive({
            pagination: { total: 3 },
            filters: [{ name: "registered", label: "Registered", value: { from: "2026-01-01", to: "2026-01-31" } }],
        });
        const selection = useOrielSelection(props);

        selection.toggle("1");
        expect(selection.isSelected("1")).toBe(true);

        // Same two fields, same two values, reassigned in the opposite order.
        props.filters[0]!.value = { to: "2026-01-31", from: "2026-01-01" };
        await nextTick();

        expect(selection.isSelected("1")).toBe(true);
    });
});
