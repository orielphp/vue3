import { flushPromises, mount } from "@vue/test-utils";
import Sortable from "sortablejs";
import { describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";

vi.mock("@inertiajs/vue3", async (importOriginal) => ({ ...(await importOriginal<Record<string, unknown>>()), router: { get: vi.fn(), visit: vi.fn() } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";
import { stubXhr } from "./xhr-stub";

installConsoleGuard();

// The row chrome. Which rows carry the stripe is a rule the renderer owns entirely (the wire says
// only that striping is on), so every assertion reads the pattern off the rendered rows, and each
// suppression ships beside the control that the same table stripes.
const STRIPE_CLASS = "bg-muted/40";

function table(props: Record<string, unknown>) {
    return mount(OrielNodeRenderer, { props: { node: { type: "table", props } as OrielNode } });
}

function rowsOf(count: number): Array<Record<string, unknown>> {
    return Array.from({ length: count }, (_, index) => ({ _key: String(index + 1), name: `Row ${index + 1}` }));
}

function base(count: number, extra: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        id: "members",
        columns: [{ key: "name", label: "Name" }],
        rows: rowsOf(count),
        pagination: { page: 1, perPage: 10, total: count, lastPage: 1, pageOptions: [10, 25, 50] },
        ...extra,
    };
}

/** The stripe pattern as booleans, in row order. */
function pattern(wrapper: ReturnType<typeof table>): boolean[] {
    return wrapper
        .findAll("tbody tr[data-oriel-row-key]")
        .map((row) => row.classes().includes(STRIPE_CLASS));
}

describe("striped() (ADR-0071)", () => {
    it("stripes every SECOND row, leaving the first bare, which is v5's own alternation", () => {
        expect(pattern(table(base(5, { striped: true })))).toEqual([false, true, false, true, false]);
    });

    it("stripes nothing when the flag is absent, the control for every assertion above", () => {
        expect(pattern(table(base(5)))).toEqual([false, false, false, false, false]);
    });

    it("treats an explicitly false flag as absent, since Vue coerces an absent boolean to false either way", () => {
        expect(pattern(table(base(4, { striped: false })))).toEqual([false, false, false, false]);
    });

    it("resets the alternation at every group header, so each group starts bare", () => {
        const wrapper = table(
            base(6, {
                striped: true,
                group: { column: "name" },
                groups: [
                    { key: "a", label: "A", count: 3 },
                    { key: "b", label: "B", count: 3 },
                ],
            }),
        );

        // Without the reset this would be [f,t,f,t,f,t] and the second group
        // would open on a tinted row, reading as though it were selected.
        expect(pattern(wrapper)).toEqual([false, true, false, false, true, false]);
    });

    it("keeps the stripe while the reader is reordering, so nobody loses their place mid-drag", () => {
        const wrapper = table(base(4, { striped: true, reorder: { url: "/order", active: true } }));

        expect(pattern(wrapper)).toEqual([false, true, false, true]);
    });

    it("keeps a navigable row's own hover affordance beside the stripe rather than replacing it", () => {
        const wrapper = table({
            id: "members",
            columns: [{ key: "name", label: "Name" }],
            rows: [
                { _key: "1", name: "One", _url: "/one" },
                { _key: "2", name: "Two", _url: "/two" },
            ],
            striped: true,
            pagination: { page: 1, perPage: 10, total: 2, lastPage: 1, pageOptions: [10, 25, 50] },
        });

        const second = wrapper.findAll("tbody tr[data-oriel-row-key]")[1];

        expect(second?.classes()).toContain(STRIPE_CLASS);
        expect(second?.classes()).toContain("cursor-pointer");
    });
});

// The server resolved the union and flattened the conditional array, so the wire carries one
// string. The renderer owns where that string lands and what it composes with, which is what
// is asserted.
describe("recordClasses() (ADR-0071)", () => {
    it("puts the resolved classes on the row that carries them, and only that row", () => {
        const wrapper = table({
            id: "members",
            columns: [{ key: "name", label: "Name" }],
            rows: [
                { _key: "1", name: "One", _class: "ring-1 ring-destructive" },
                { _key: "2", name: "Two" },
            ],
            pagination: { page: 1, perPage: 10, total: 2, lastPage: 1, pageOptions: [10, 25, 50] },
        });

        const [first, second] = wrapper.findAll("tbody tr[data-oriel-row-key]");

        expect(first?.classes()).toContain("ring-1");
        expect(first?.classes()).toContain("ring-destructive");
        expect(second?.classes()).not.toContain("ring-1");
    });

    it("composes with the stripe rather than replacing it", () => {
        const wrapper = table(
            base(2, { striped: true }),
        );
        expect(pattern(wrapper)).toEqual([false, true]);

        const withClasses = table({
            id: "members",
            columns: [{ key: "name", label: "Name" }],
            rows: [
                { _key: "1", name: "One" },
                { _key: "2", name: "Two", _class: "font-bold" },
            ],
            striped: true,
            pagination: { page: 1, perPage: 10, total: 2, lastPage: 1, pageOptions: [10, 25, 50] },
        });

        const second = withClasses.findAll("tbody tr[data-oriel-row-key]")[1];

        expect(second?.classes()).toContain(STRIPE_CLASS);
        expect(second?.classes()).toContain("font-bold");
    });

    it("survives the reorder mode, where the row template takes a different branch", () => {
        const wrapper = table({
            id: "members",
            columns: [{ key: "name", label: "Name" }],
            rows: [{ _key: "1", name: "One", _class: "font-bold" }],
            reorder: { url: "/order", active: true },
            pagination: { page: 1, perPage: 10, total: 1, lastPage: 1, pageOptions: [10, 25, 50] },
        });

        expect(wrapper.get("tbody tr[data-oriel-row-key]").classes()).toContain("font-bold");
    });

    it("adds nothing when the key is absent or empty, the control for every assertion above", () => {
        const bare = table(base(2));
        const empty = table({
            id: "members",
            columns: [{ key: "name", label: "Name" }],
            rows: [{ _key: "1", name: "One", _class: "" }],
            pagination: { page: 1, perPage: 10, total: 1, lastPage: 1, pageOptions: [10, 25, 50] },
        });

        // The vendored TableRow's own classes are always there; what must not
        // appear is any extra one.
        const vendored = bare.get("tbody tr[data-oriel-row-key]").classes();
        expect(empty.get("tbody tr[data-oriel-row-key]").classes()).toEqual(vendored);
    });

    it("keeps a class carrying record-derived text inside the attribute, never as markup", () => {
        const wrapper = table({
            id: "members",
            columns: [{ key: "name", label: "Name" }],
            rows: [{ _key: "1", name: "One", _class: 'x" onmouseover="alert(1)' }],
            pagination: { page: 1, perPage: 10, total: 1, lastPage: 1, pageOptions: [10, 25, 50] },
        });

        const row = wrapper.get("tbody tr[data-oriel-row-key]").element as HTMLElement;

        // The whole thing is one attribute value; no second attribute was born
        // from the quote, which is what Vue's class binding guarantees.
        expect(row.getAttribute("onmouseover")).toBeNull();
        expect(row.getAttribute("class")).toContain('onmouseover="alert(1)');
    });
});

describe("the row drag in reorder mode", () => {
    it("reverts Sortable's own move on a pointer drop and applies the new order through state", async () => {
        const captured = stubXhr();
        const wrapper = table(base(3, { reorder: { url: "/order", active: true } }));

        await flushPromises();

        const body = wrapper.find("tbody").element as HTMLElement;
        const sortable = Sortable.get(body);

        expect(sortable).toBeTruthy();

        const options = (sortable as unknown as { options: { onStart?: (event: unknown) => void; onUpdate: (event: unknown) => void; onEnd?: (event: unknown) => void } }).options;
        const order = () => Array.from(body.querySelectorAll<HTMLElement>("[data-oriel-row-key]")).map((row) => row.dataset.orielRowKey);
        const rows = Array.from(body.children) as HTMLElement[];
        const moved = rows[2]!;

        expect(order()).toEqual(["1", "2", "3"]);

        options.onStart?.({ item: moved });
        body.insertBefore(moved, rows[0]!);
        options.onUpdate({ from: body, item: moved, oldIndex: 2, newIndex: 0 });
        options.onEnd?.({ from: body, item: moved, oldIndex: 2, newIndex: 0 });

        expect(order()).toEqual(["1", "2", "3"]);

        await nextTick();

        expect(order()).toEqual(["3", "1", "2"]);

        await flushPromises();
        captured[0]?.respond(200, {});
        await flushPromises();

        expect(order()).toEqual(["3", "1", "2"]);
        expect(JSON.parse(String(captured[0]?.body))).toEqual({ keys: ["3", "1", "2"] });
    });
});
