import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ get: vi.fn(), visit: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get, visit: hoisted.visit }, usePage: () => ({ props: {} }) }));

import OrielTable from "@/components/OrielTable.vue";

// v5's base extraAttributes() on a column binds the element that holds the column's content,
// inside the cell. Oriel draws a column's content as a fragment (a text body, an svg, a swatch, an
// img, a control), so the element exists only while a bag does: no wrapper, no extra DOM, for a
// column with none. It sits inside the row anchor, as v5's content element does.
const PAGINATION = { page: 1, perPage: 10, total: 1, lastPage: 1, pageOptions: [10] };
const BAG = { "data-testid": "content", onfocus: "void 0", class: "author-class" };
const EDIT = { editable: { url: "/cell/{key}" } };

const COLUMNS: Array<[string, Record<string, unknown>, unknown]> = [
    ["text", { type: "text" }, "Ada"],
    ["icon", { type: "icon" }, { icon: "check", label: "Done" }],
    ["image", { type: "image" }, { value: "/a.png", alt: "Ada" }],
    ["color", { type: "color" }, "#ff0000"],
    ["checkbox", { type: "checkbox", ...EDIT }, true],
    ["toggle", { type: "toggle", ...EDIT }, true],
    ["text input", { type: "text-input", ...EDIT }, "Ada"],
    ["select", { type: "select", ...EDIT, options: [{ value: "a", label: "A" }] }, "a"],
];

function table(column: Record<string, unknown>, value: unknown, extra: Record<string, unknown> = {}) {
    return mount(OrielTable, {
        attachTo: document.body,
        props: { id: "people", columns: [{ key: "c", label: "C", ...column }], rows: [{ _key: "1", c: value }], pagination: PAGINATION, ...extra },
    });
}

describe.each(COLUMNS)("%s column", (_name, column, value) => {
    it("binds the bag on one element inside the cell, never on the cell", () => {
        const wrapper = table({ ...column, extraAttributes: BAG, extraCellAttributes: { "data-testid": "cell" } }, value);
        const landed = wrapper.findAll("[data-testid='content']");

        expect(landed).toHaveLength(1);
        expect(landed[0]!.element.tagName).toBe("DIV");
        expect(landed[0]!.attributes("onfocus")).toBe("void 0");
        expect(landed[0]!.classes()).toContain("author-class");
        expect(wrapper.get("tbody td[data-testid='cell']").find("[data-testid='content']").exists()).toBe(true);
        wrapper.unmount();
    });

    it("takes the row's own bag from the cell value, and draws no element when none is set", () => {
        const own = typeof value === "object" && value !== null ? { ...(value as object), extraAttributes: { "data-testid": "row-bag" } } : { value, extraAttributes: { "data-testid": "row-bag" } };
        const perRow = table(column, own);

        expect(perRow.findAll("[data-testid='row-bag']")).toHaveLength(1);

        const bare = table(column, value);
        const cell = bare.get("tbody td");

        expect(cell.find("div[data-testid]").exists()).toBe(false);
        // No empty stand-in element either: the bag adds exactly one div to what the cell draws.
        expect(table({ ...column, extraAttributes: BAG }, value).findAll("tbody td div")).toHaveLength(cell.findAll("div").length + 1);
    });
});

it("covers every column type the server gives the setter", () => {
    expect(COLUMNS).toHaveLength(8);
});

describe("beside the row link and in a layout", () => {
    it("sits inside the row anchor, as v5's content element does", () => {
        const wrapper = table({ type: "text", extraAttributes: BAG }, "Ada", { rows: [{ _key: "1", c: "Ada", _url: "/people/1" }] });
        const anchor = wrapper.get("a[data-slot='table-row-link']");

        expect(anchor.find("[data-testid='content']").exists()).toBe(true);
    });

    it("binds a layout column's bag on its own element, keeping its id and container identity", () => {
        const wrapper = mount(OrielTable, {
            attachTo: document.body,
            props: {
                id: "inbox",
                columnsLayout: true,
                columns: [{ type: "stack", extraAttributes: { ...BAG, id: "hijacked", "data-oriel-container": "x" }, children: [{ key: "c", extraAttributes: { "data-testid": "leaf" } }] }],
                rows: [{ _key: "1", c: "Ada" }],
                pagination: PAGINATION,
            },
        });
        const landed = wrapper.get("[data-testid='content']");

        expect(landed.attributes("data-oriel-container")).toBe("stack");
        expect(landed.attributes("id")).not.toBe("hijacked");
        expect(landed.classes()).toContain("author-class");
        expect(wrapper.get("[data-testid='leaf']").text()).toBe("Ada");
    });
});
