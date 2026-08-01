import { describe, expect, it } from "vitest";
import { nextTick, reactive } from "vue";
import { useOrielSelection } from "@/composables/orielSelection";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

/**
 * Pins the fix to orielSelection's query-state signature (ADR-0051). Before
 * the fix, the signature interpolated each filter's applied `value` directly
 * into a string; now that value is a field-map OBJECT (ADR-0051 D1/D4a),
 * every filter stringified to the identical "[object Object]", so the
 * signature never changed and a selection SURVIVED a filter change that no
 * longer described it. The fix flattens the field map's own entries (sorted,
 * so a re-serialisation in a different key order does not read as a change)
 * and folds in the applied per-column searches.
 *
 * Per rule 11, these assert the OBSERVED property a reader would notice — the
 * selection state itself (isSelected/count) — never the signature string,
 * which is a private implementation detail orielSelection.ts does not expose.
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

        // A page or sort change reaches this composable only through
        // pagination (it takes no sort/page props at all), and leaves the
        // search, filter, and column-search state that the signature reads
        // untouched — so the selection this composable owns must survive it.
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
