import { enableAutoUnmount, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ get: vi.fn(), visit: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get, visit: hoisted.visit }, usePage: () => ({ props: {} }) }));

import OrielTable from "@/components/OrielTable.vue";
import { installConsoleGuard } from "./console-guard";

/**
 * A column's own raw attribute bags: `extraHeaderAttributes` on its heading cell and
 * `extraCellAttributes` on every body cell it draws. The channel is raw by decision, so the proof
 * is that the bag's names reach the element; what the renderer keeps for itself is the identity the
 * reorder code and the row click read.
 */

enableAutoUnmount(afterEach);
installConsoleGuard();

const ROWS = [
    { _key: "1", name: "Ada", plan: "Pro" },
    { _key: "2", name: "Grace", plan: "Free" },
];

const PAGINATION = { page: 1, perPage: 10, total: 2, lastPage: 1, pageOptions: [10] };

function table(columns: Array<{ key: string } & Record<string, unknown>>, overrides: Record<string, unknown> = {}) {
    return mount(OrielTable, {
        attachTo: document.body,
        props: { id: "people", columns, rows: ROWS, pagination: PAGINATION, ...overrides },
    });
}

const head = (wrapper: ReturnType<typeof table>, key: string) => wrapper.find(`th[data-oriel-col-key="${key}"]`);
const cells = (wrapper: ReturnType<typeof table>, index: number) => wrapper.findAll("tbody tr").map((row) => row.findAll("td")[index]!);

describe("a column's header bag", () => {
    it("reaches the heading cell as written, a handler and a style included, the class concatenated", () => {
        const wrapper = table([
            { key: "name", label: "Name", extraHeaderAttributes: { "data-testid": "name-heading", onclick: "void 0", style: "outline: 1px solid red", class: "author-class" } },
            { key: "plan", label: "Plan" },
        ]);
        const name = head(wrapper, "name");

        expect(name.attributes("data-testid")).toBe("name-heading");
        expect(name.attributes("onclick")).toBe("void 0");
        expect(name.attributes("style")).toContain("outline");
        expect(name.classes()).toContain("author-class");
        expect(name.classes()).toContain("text-left");

        // POSITIVE CONTROL: a column with no bag draws none of it.
        expect(head(wrapper, "plan").attributes("data-testid")).toBeUndefined();
        expect(head(wrapper, "plan").attributes("onclick")).toBeUndefined();
    });

    it("lets the author's key beat the renderer's own, and keeps the identity the reorder code reads", () => {
        const wrapper = table([
            { key: "name", label: "Name", extraHeaderAttributes: { scope: "row", "data-oriel-col-key": "plan", "data-oriel-col": "x" } },
            { key: "plan", label: "Plan" },
        ]);
        const heads = wrapper.findAll("th[data-oriel-col]");

        expect(heads[0]!.attributes("scope")).toBe("row");
        expect(heads.map((cell) => cell.attributes("data-oriel-col-key"))).toEqual(["name", "plan"]);
        expect(heads[0]!.attributes("data-oriel-col")).toBe("");
    });

    it("writes a hostile bag as attributes and nothing else", () => {
        const wrapper = table([
            {
                key: "name",
                label: "Name",
                extraHeaderAttributes: { srcdoc: "<script>1</script>", formaction: "https://evil.test/", href: "javascript:void 0", onmouseover: "void 0" },
            },
        ]);
        const name = head(wrapper, "name");

        expect(name.attributes("srcdoc")).toBe("<script>1</script>");
        expect(name.attributes("formaction")).toBe("https://evil.test/");
        expect(name.attributes("href")).toBe("javascript:void 0");
        expect(name.attributes("onmouseover")).toBe("void 0");
        expect(name.find("script").exists()).toBe(false);
    });
});

describe("a column's cell bag", () => {
    it("reaches every body cell of the column and no other column's", () => {
        const wrapper = table([
            { key: "name", label: "Name", extraCellAttributes: { "data-testid": "name-cell", onclick: "void 0", class: "author-class" } },
            { key: "plan", label: "Plan" },
        ]);

        for (const cell of cells(wrapper, 0)) {
            expect(cell.attributes("data-testid")).toBe("name-cell");
            expect(cell.attributes("onclick")).toBe("void 0");
            expect(cell.classes()).toContain("author-class");
        }

        // POSITIVE CONTROL: the sibling column's cells carry nothing, and the header bag is not the
        // cell's.
        for (const cell of cells(wrapper, 1)) {
            expect(cell.attributes("data-testid")).toBeUndefined();
        }

        expect(head(wrapper, "name").attributes("data-testid")).toBeUndefined();
    });

    it("keeps an editable cell's marker, which the row click reads to leave the control alone", () => {
        const wrapper = table(
            [
                { key: "name", label: "Name" },
                { key: "active", label: "Active", type: "toggle", extraCellAttributes: { "data-oriel-editable-cell": "no", "data-testid": "toggle-cell" } },
            ],
            { rows: [{ _key: "1", name: "Ada", active: true }] },
        );
        const cell = wrapper.findAll("tbody tr")[0]!.findAll("td")[1]!;

        expect(cell.attributes("data-testid")).toBe("toggle-cell");
        expect(cell.attributes("data-oriel-editable-cell")).toBe("");
    });
});
