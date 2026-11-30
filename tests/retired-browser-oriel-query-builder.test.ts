import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", () => ({ router: { get: vi.fn() }, usePage: () => ({ props: {} }) }));

import OrielTableFilterSchema from "@/components/table/OrielTableFilterSchema.vue";
import type { FilterFields, TableFilterState } from "@/composables/orielTableState";

// Lower home for a property the playground's OrielQueryBuilderTest browser file proved in
// Chromium: the applied tree the server echoes is drawn back into the editor. The echo itself is
// core's tests/QueryBuilderTest.php "echoes the applied tree back field-keyed".

const FILTER = {
    name: "queryBuilder",
    label: "Query builder",
    type: "query-builder",
    schema: [{
        type: "rule-builder",
        props: {
            name: "rules",
            constraints: [{
                name: "name",
                label: "Name",
                operators: [{ name: "contains", label: "Contains", inverseLabel: "Does not contain", settings: [{ type: "text-input", props: { name: "text", required: true } }] }],
            }],
        },
    }],
} as TableFilterState;

describe("the query builder's editor (OrielQueryBuilderTest)", () => {
    it("renders the applied tree back into the editor so a shared link is editable", async () => {
        const fields: FilterFields = { rules: [{ type: "name", operator: "contains", settings: { text: "api" } }] as unknown as string[] };
        const wrapper = mount(OrielTableFilterSchema, { props: { filter: FILTER, fields, setFields: vi.fn() }, attachTo: document.body });
        await flushPromises();

        expect(wrapper.text()).not.toContain("No rules yet.");
        expect((wrapper.get('[data-slot="oriel-rule-row"] input').element as HTMLInputElement).value).toBe("api");
        expect(wrapper.get('[data-slot="oriel-rule-constraint"]').text()).toContain("Name");

        wrapper.unmount();

        // The control: the same editor with nothing applied says so.
        const empty = mount(OrielTableFilterSchema, { props: { filter: FILTER, fields: {}, setFields: vi.fn() }, attachTo: document.body });
        await flushPromises();

        expect(empty.text()).toContain("No rules yet.");
        expect(empty.find('[data-slot="oriel-rule-row"]').exists()).toBe(false);

        empty.unmount();
    });
});
