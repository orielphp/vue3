import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", () => ({ router: { get: vi.fn(), visit: vi.fn(), reload: vi.fn() }, usePage: () => ({ props: {} }) }));

import { cellBag } from "@/lib/cellBag";
import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";

// The per-record arm of the cell, input and image bags: a closure that reads the record rides the
// row's own cell value, and the column carries no bag. The renderer must put each row's bag on that
// row's element, keep the component's own attributes, and fall back to the column's static bag.
const pagination = { page: 1, perPage: 10, total: 2, lastPage: 1, pageOptions: [10] };

function table(columns: Array<Record<string, unknown>>, rows: Array<Record<string, unknown>>) {
    const node: OrielNode = { type: "table", props: { id: "t", columns, rows, pagination } };

    return mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });
}

const bodyCells = (wrapper: ReturnType<typeof table>, index = 0) =>
    wrapper.findAll('[data-slot="table-body"] > [data-slot="table-row"]').map((row) => row.findAll(':scope > [data-slot="table-cell"]')[index]!);

describe("cellBag", () => {
    it("prefers the cell's own bag, falls back to the column's, and ignores a malformed one", () => {
        expect(cellBag({ value: "a", extraCellAttributes: { "data-x": "1" } }, "extraCellAttributes", { "data-y": "2" })).toEqual({ "data-x": "1" });
        expect(cellBag("a", "extraCellAttributes", { "data-y": "2" })).toEqual({ "data-y": "2" });
        expect(cellBag({ value: "a", extraCellAttributes: ["x"] }, "extraCellAttributes", undefined)).toBeUndefined();
        expect(cellBag(null, "extraImgAttributes")).toBeUndefined();
    });
});

describe("a per-record cell bag", () => {
    it("lands on each row's own cell and keeps the cell's own attributes", () => {
        const wrapper = table(
            [{ key: "name", label: "Name" }],
            [
                { _key: "1", name: { value: "Ada", extraCellAttributes: { "data-id": "1", class: "row-one" } } },
                { _key: "2", name: "Grace" },
            ],
        );
        const [first, second] = bodyCells(wrapper);

        expect(first!.attributes("data-id")).toBe("1");
        expect(first!.classes()).toEqual(expect.arrayContaining(["row-one"]));
        expect(first!.attributes("data-slot")).toBe("table-cell");
        expect(second!.attributes("data-id")).toBeUndefined();
        expect(first!.text()).toContain("Ada");
    });

    it("falls back to the column's static bag on a row with no bag of its own", () => {
        const wrapper = table([{ key: "name", label: "Name", extraCellAttributes: { "data-col": "yes" } }], [{ _key: "1", name: "Ada" }, { _key: "2", name: { value: "Grace", extraCellAttributes: { "data-col": "row" } } }]);
        const [first, second] = bodyCells(wrapper);

        expect(first!.attributes("data-col")).toBe("yes");
        expect(second!.attributes("data-col")).toBe("row");
    });
});

describe("a per-record image bag", () => {
    it("lands on that row's image, and the column's static bag still lands on the others", () => {
        const wrapper = table(
            [{ key: "avatar", label: "Avatar", type: "image", extraImgAttributes: { "data-img": "column" } }],
            [
                { _key: "1", avatar: { value: "/a.png", alt: "Ada", extraImgAttributes: { "data-img": "row-1" } } },
                { _key: "2", avatar: { value: "/g.png", alt: "Grace" } },
            ],
        );
        const images = wrapper.findAll("img");

        expect(images.map((image) => image.attributes("data-img"))).toEqual(["row-1", "column"]);
        expect(images[0]!.attributes("alt")).toBe("Ada");
        expect(images[0]!.attributes("src")).toBe("/a.png");
    });

    it("lands on every image of a stack", () => {
        const wrapper = table(
            [{ key: "faces", label: "Faces", type: "image", stacked: true }],
            [{ _key: "1", faces: { images: [{ value: "/a.png", alt: "A" }, { value: "/b.png", alt: "B" }], extraImgAttributes: { "data-img": "row" } } }],
        );

        expect(wrapper.findAll("img[data-img='row']")).toHaveLength(2);
    });
});

describe("a per-record input bag", () => {
    const editable = { url: "/cell" };

    it.each([
        ["text-input", { key: "estimate", label: "Estimate", type: "text-input", editable }, "3", 'input[data-slot="table-edit-input"]'],
        ["checkbox", { key: "done", label: "Done", type: "checkbox", editable }, true, 'button[data-slot="table-edit-checkbox"]'],
        ["toggle-less select", { key: "status", label: "Status", type: "select", editable, options: [{ value: "a", label: "A" }] }, "a", '[data-slot="table-edit-select"], [data-slot="table-edit-select-trigger"]'],
    ])("puts each row's bag on a %s column's control and keeps the control's identity attributes", (_name, column, value, selector) => {
        const wrapper = table(
            [column],
            [
                { _key: "1", [column.key as string]: { value, extraInputAttributes: { "data-id": "1" } } },
                { _key: "2", [column.key as string]: { value } },
            ],
        );
        const [first, second] = bodyCells(wrapper);
        const control = first!.get("[data-id='1']");

        expect(control.element.matches(selector)).toBe(true);
        expect(second!.find("[data-id]").exists()).toBe(false);
    });
});
