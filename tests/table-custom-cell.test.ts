import { mount } from "@vue/test-utils";
import { computed, defineComponent, h, type PropType } from "vue";
import { describe, expect, it, vi } from "vitest";
import OrielTable from "@/components/OrielTable.vue";
import OrielTableCell from "@/components/table/OrielTableCell.vue";
import { createDefaultRegistry, registryKey } from "@/registry";
import { consoleSpies } from "./console-guard";

/**
 * CustomColumn's cell: the column names an application component, and the cell draws it through
 * the registry the Custom node uses, with the state as `value`, the row's key as `rowKey` and the
 * per record props spread beside them.
 */

const Bar = defineComponent({
    name: "AcmeBar",
    props: {
        value: { type: Number as PropType<number | null>, default: null },
        rowKey: { type: String, default: "" },
        max: { type: Number, default: 100 },
    },
    setup: (props) => () =>
        h("progress", { "data-slot": "acme-bar", "data-row": props.rowKey, value: props.value ?? 0, max: props.max }),
});

const provideRegistry = (components: Record<string, unknown> = { "acme:bar": Bar }) => ({
    provide: { [registryKey as symbol]: computed(() => createDefaultRegistry(components as never)) },
});

const column = { key: "done", label: "Done", type: "custom", component: "acme:bar" };

describe("a custom cell", () => {
    it("draws the registered component with the state, the row key and the per row props", () => {
        const wrapper = mount(OrielTableCell, {
            props: { column, value: { value: 40, props: { max: 50 } }, rowKey: "7" },
            global: provideRegistry(),
        });
        const bar = wrapper.get('[data-slot="acme-bar"]');

        expect(bar.attributes("value")).toBe("40");
        expect(bar.attributes("max")).toBe("50");
        expect(bar.attributes("data-row")).toBe("7");
    });

    it("passes only the props the component declares", () => {
        const wrapper = mount(OrielTableCell, {
            props: { column, value: { value: 1, props: { stray: "x" } }, rowKey: "7" },
            global: provideRegistry(),
        });

        expect(wrapper.get('[data-slot="acme-bar"]').attributes("stray")).toBeUndefined();
    });

    it("draws an unregistered component as the same loud notice the Custom node does", () => {
        const wrapper = mount(OrielTableCell, { props: { column, value: { value: 40 }, rowKey: "7" } });

        expect(wrapper.get("[data-oriel-unknown-type]").attributes("data-oriel-unknown-type")).toBe("acme:bar");
        expect(consoleSpies.warn).toHaveBeenCalledWith('[oriel] Unknown component type "acme:bar".');
        consoleSpies.warn.mockClear();
    });

    it("carries the per record tooltip in a focusable trigger around the component", () => {
        const wrapper = mount(OrielTableCell, {
            props: { column, value: { value: 2, tooltip: "2 of 5" }, rowKey: "7" },
            global: provideRegistry(),
        });
        const trigger = wrapper.get('[data-slot="table-cell-tooltip"]');

        expect(trigger.attributes("tabindex")).toBe("0");
        expect(trigger.find('[data-slot="acme-bar"]').exists()).toBe(true);
    });
});

describe("a custom column in a table", () => {
    const rows = [
        { _key: "1", name: "Slate", done: { value: 40, props: { max: 100 } } },
        { _key: "2", name: "Amber", done: { value: 100 } },
    ];

    const table = (overrides: Record<string, unknown> = {}) =>
        mount(OrielTable, {
            props: {
                id: "orders",
                columns: [{ key: "name", label: "Name" }, column],
                rows,
                pagination: { page: 1, perPage: 10, total: 2, lastPage: 1, pageOptions: [10] },
                ...overrides,
            },
            global: provideRegistry(),
        });

    it("gives every row's component its own row key", () => {
        const bars = table().findAll('[data-slot="acme-bar"]');

        expect(bars.map((bar) => bar.attributes("data-row"))).toEqual(["1", "2"]);
        expect(bars.map((bar) => bar.attributes("value"))).toEqual(["40", "100"]);
    });

    it("draws it in the stacked phone layout, under its column's label", () => {
        vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));

        const wrapper = table({ stackedOnMobile: true });
        const firstRow = wrapper.findAll('tbody [data-slot="table-row"]')[0]!;

        expect(firstRow.classes()).toContain("block");
        expect(firstRow.findAll('[data-slot="table-cell-label"]').map((label) => label.text())).toEqual(["Name", "Done"]);
        expect(firstRow.get('[data-slot="acme-bar"]').attributes("data-row")).toBe("1");

        vi.unstubAllGlobals();
    });

    it("draws it in a relation manager's table, a table node with its own query string identifier", () => {
        const wrapper = table({ id: "orders-relation", queryStringIdentifier: "orders" });

        expect(wrapper.findAll('[data-slot="acme-bar"]').length).toBe(2);
    });
});
