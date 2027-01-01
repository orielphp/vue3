import { mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import OrielTable from "@/components/OrielTable.vue";

const ROWS = [
    { _key: "1", name: "Publish", admin: "Yes" },
    { _key: "2", name: "Archive", admin: "No" },
];

const table = (name: Record<string, unknown>, overrides: Record<string, unknown> = {}) =>
    mount(OrielTable, { props: { id: "permissions", columns: [{ key: "name", label: "Permission", ...name }, { key: "admin", label: "Admin" }], rows: ROWS, ...overrides } });

afterEach(() => vi.unstubAllGlobals());

describe("a row header column", () => {
    it("draws its body cells as the row's header, looking like the cells beside them", () => {
        const headers = table({ rowHeader: true }).findAll('tbody th[scope="row"]');

        expect(headers.map((cell) => cell.text())).toEqual(["Publish", "Archive"]);
        expect(headers[0]!.attributes("data-slot")).toBe("table-cell");
        expect(headers[0]!.classes()).toEqual(expect.arrayContaining(["h-auto", "p-2", "font-normal"]));
        expect(headers[0]!.classes()).not.toContain("font-medium");
    });

    it("leaves every cell a data cell when no column asks", () => {
        const wrapper = table({});

        expect(wrapper.findAll("tbody th")).toHaveLength(0);
        expect(wrapper.findAll("tbody td")).toHaveLength(4);
    });
});

describe("a sticky column", () => {
    const pinned = (wrapper: ReturnType<typeof table>) => wrapper.findAll("[data-oriel-sticky]").map((cell) => cell.text());

    it("pins its heading, its search cell and its body cells, and no other column's", () => {
        expect(pinned(table({ sticky: true }))).toEqual(["Permission", "Publish", "Archive"]);
        expect(table({ sticky: true, individuallySearchable: true }).findAll('[data-slot="table-column-search-row"] [data-oriel-sticky]')).toHaveLength(1);
        expect(pinned(table({}))).toEqual([]);
    });

    it("pins the first of two, which would sit on one edge", () => {
        const columns = [{ key: "name", label: "Permission", sticky: true }, { key: "admin", label: "Admin", sticky: true }];

        expect(pinned(table({}, { columns }))).toEqual(["Permission", "Publish", "Archive"]);
    });

    it("pins nothing on a stacked table, which does not scroll sideways", () => {
        vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }));

        expect(pinned(table({ sticky: true }, { stackedOnMobile: true }))).toEqual([]);
    });
});
