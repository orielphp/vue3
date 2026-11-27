import { enableAutoUnmount, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", () => ({ router: { get: vi.fn(), visit: vi.fn() }, usePage: () => ({ props: {} }) }));

import OrielTable from "@/components/OrielTable.vue";
import { accessibleName } from "./accessible-name";
import { installConsoleGuard } from "./console-guard";

// A row whose eligible cells are all blank still draws its record link on the first of them, an
// anchor with nothing in it. A resource's list sends each row's record title as `_label` (v5's
// getRecordTitle()), which names that anchor.
enableAutoUnmount(afterEach);
installConsoleGuard();

const PAGINATION = { page: 1, perPage: 10, total: 2, lastPage: 1, pageOptions: [10] };

function anchors(rows: Array<{ _key: string } & Record<string, unknown>>) {
    return mount(OrielTable, {
        attachTo: document.body,
        props: { id: "people", columns: [{ key: "name", label: "Name" }, { key: "plan", label: "Plan" }], rows, pagination: PAGINATION },
    }).findAll('a[data-slot="table-row-link"]');
}

describe("a row link over blank cells", () => {
    it("is named by the record title", () => {
        const [blank] = anchors([{ _key: "2", name: null, plan: null, _url: "/people/2", _label: "Grace Hopper" }]);

        expect(accessibleName(blank!.element)).toBe("Grace Hopper");
    });

    it("keeps its cell's text as its name when the cell has one (positive control)", () => {
        const [filled] = anchors([{ _key: "1", name: "Ada", plan: "Pro", _url: "/people/1", _label: "Ada Lovelace" }]);

        expect(filled!.attributes("aria-label")).toBeUndefined();
        expect(accessibleName(filled!.element)).toBe("Ada");
    });
});
