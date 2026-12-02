import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ httpGet: vi.fn((_url: string): Promise<unknown> => Promise.resolve([{ value: "4", label: "Spike" }])) }));

vi.mock("@inertiajs/vue3", () => ({
    router: { get: vi.fn() },
    http: {
        getClient: () => ({
            request: ({ url }: { url: string }) =>
                hoisted.httpGet(url).then((data: unknown) => ({ status: 200, data: JSON.stringify(data), headers: {} })),
        }),
    },
    usePage: () => ({ props: {} }),
}));

import OrielTableFilterSchema from "@/components/table/OrielTableFilterSchema.vue";
import type { FilterFields, TableFilterState } from "@/composables/orielTableState";

// A query builder's searchable record picker: the server sends the picker's select with
// `searchable`, the options route, and string-valued pairs for the records the applied tree names,
// since the rule draft holds every setting as a string.

function pickerFilter(): TableFilterState {
    return {
        name: "queryBuilder",
        label: "Query builder",
        type: "query-builder",
        schema: [{
            type: "rule-builder",
            props: {
                name: "rules",
                constraints: [{
                    name: "tasks",
                    label: "Tasks",
                    operators: [{
                        name: "isRelatedTo",
                        label: "Contains",
                        inverseLabel: "Does not contain",
                        settings: [{
                            type: "select",
                            props: { name: "values", required: true, multiple: true, searchable: true, optionsUrl: "/projects/options/queryBuilder.rules.tasks", options: [{ value: "4", label: "Spike" }] },
                        }],
                    }],
                }],
            },
        }],
    } as TableFilterState;
}

afterEach(() => vi.useRealTimers());

describe("the searchable record picker", () => {
    it("labels the applied record and searches the options route as the reader types", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
        const fields: FilterFields = { rules: [{ type: "tasks", operator: "isRelatedTo", settings: { values: [4] } }] as unknown as string[] };
        const wrapper = mount(OrielTableFilterSchema, { props: { filter: pickerFilter(), fields, setFields: vi.fn() }, attachTo: document.body });
        await flushPromises();

        expect(wrapper.find('[data-oriel-select-chip="4"]').text()).toContain("Spike");

        const input = wrapper.find("input");
        await input.trigger("focus");
        await input.setValue("spi");
        // The option search debounce is 1000 ms.
        await vi.advanceTimersByTimeAsync(1000);
        await flushPromises();

        expect(hoisted.httpGet).toHaveBeenCalledWith(expect.stringContaining("/projects/options/queryBuilder.rules.tasks?search=spi"));

        wrapper.unmount();
    });
});
