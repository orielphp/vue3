import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ get: vi.fn(), visit: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get, visit: hoisted.visit }, usePage: () => ({ props: {} }) }));

import OrielTable from "@/components/OrielTable.vue";
import { resetUnknownContainerWarnings } from "@/lib/layoutColumns";

/**
 * `extraRecordLinkAttributes`, the author's raw bag for the anchor that opens a record. One bag for
 * the table, reaching the anchor in a headed table and in a layout list alike, ahead of the
 * anchor's `data-slot` identity, which the row click reads to leave the anchor alone.
 */

const ROWS = [
    { _key: "1", name: "Ada", plan: "Pro", _url: "/people/1" },
    { _key: "2", name: "Grace", plan: "Free", _url: "/people/2" },
];

const PAGINATION = { page: 1, perPage: 10, total: 2, lastPage: 1, pageOptions: [10] };
const BAG = { "data-testid": "open-record", onclick: "void 0", class: "author-class", rel: "external", "data-slot": "stolen" };

function table(overrides: Record<string, unknown> = {}) {
    return mount(OrielTable, {
        attachTo: document.body,
        props: { id: "people", columns: [{ key: "name", label: "Name" }, { key: "plan", label: "Plan" }], rows: ROWS, pagination: PAGINATION, ...overrides },
    });
}

beforeEach(() => {
    hoisted.visit.mockReset();
    hoisted.get.mockReset();
    resetUnknownContainerWarnings();
});

describe("a table's record link bag", () => {
    it("reaches every row anchor as written, the class layered on the anchor's own, and no other element", () => {
        const wrapper = table({ extraRecordLinkAttributes: BAG });
        const anchors = wrapper.findAll("a[data-testid='open-record']");

        expect(anchors).toHaveLength(2);

        for (const anchor of anchors) {
            expect(anchor.attributes("onclick")).toBe("void 0");
            expect(anchor.attributes("rel")).toBe("external");
            expect(anchor.classes()).toContain("author-class");
        }

        // POSITIVE CONTROL: the rest of the row is bare.
        expect(wrapper.findAll("[data-testid='open-record']")).toHaveLength(2);
        expect(wrapper.find("tr").attributes("data-testid")).toBeUndefined();
        expect(wrapper.find("td").attributes("data-testid")).toBeUndefined();
    });

    it("keeps the anchor's data-slot identity, which the row click reads, whatever the bag names", () => {
        const wrapper = table({ extraRecordLinkAttributes: BAG });

        expect(wrapper.findAll('a[data-slot="table-row-link"]')).toHaveLength(2);
        expect(wrapper.findAll('a[data-slot="stolen"]')).toHaveLength(0);
    });

    it("lets the author's href reach the anchor while the in-app click still opens the record", async () => {
        const wrapper = table({ extraRecordLinkAttributes: { href: "https://elsewhere.test/" } });
        const anchor = wrapper.find('a[data-slot="table-row-link"]');

        expect(anchor.attributes("href")).toBe("https://elsewhere.test/");

        await anchor.trigger("click");

        // The click handler navigates by the row's own url, so the bag's href is what a new tab or
        // a copied link sees and nothing a plain click follows.
        expect(hoisted.get.mock.calls.length + hoisted.visit.mock.calls.length).toBeGreaterThan(0);
        expect(JSON.stringify([...hoisted.get.mock.calls, ...hoisted.visit.mock.calls])).toContain("/people/1");
    });

    it("draws no bag on a table that set none", () => {
        const wrapper = table();

        expect(wrapper.find('a[data-slot="table-row-link"]').attributes("data-testid")).toBeUndefined();
        expect(wrapper.find('a[data-slot="table-row-link"]').attributes("onclick")).toBeUndefined();
        expect(wrapper.find('a[data-slot="table-row-link"]').attributes("href")).toBe("/people/1");
    });

    it("reaches the anchor of a layout list too, which draws its cells through other components", () => {
        const wrapper = table({
            columnsLayout: true,
            columns: [{ type: "split", from: "md", children: [{ key: "name" }, { key: "plan" }] }],
            extraRecordLinkAttributes: { "data-testid": "open-record" },
        });

        expect(wrapper.findAll('a[data-slot="table-row-link"][data-testid="open-record"]')).toHaveLength(2);
    });
});

describe("a row's own record link bag", () => {
    const rows = ROWS.map((row) => ({ ...row, _linkAttributes: { "data-testid": `open-${row._key}`, class: "row-class", "data-slot": "stolen" } }));

    it("reaches that row's anchor alone, its own data-slot kept", () => {
        const wrapper = table({ rows });

        expect(wrapper.findAll("a[data-testid='open-1']")).toHaveLength(1);
        expect(wrapper.findAll("a[data-testid='open-2']")).toHaveLength(1);
        expect(wrapper.get("a[data-testid='open-1']").classes()).toContain("row-class");
        expect(wrapper.findAll('a[data-slot="table-row-link"]')).toHaveLength(2);
        expect(wrapper.findAll('a[data-slot="stolen"]')).toHaveLength(0);
    });

    it("leaves the table's own bag for a row that carries none, and draws nothing extra", () => {
        const wrapper = table({ rows: [rows[0], ROWS[1]], extraRecordLinkAttributes: { "data-table": "yes" } });

        expect(wrapper.get("a[data-testid='open-1']").attributes("data-table")).toBeUndefined();
        expect(wrapper.findAll("a[data-table='yes']")).toHaveLength(1);
        expect(table().find("a[data-testid]").exists()).toBe(false);
    });
});
