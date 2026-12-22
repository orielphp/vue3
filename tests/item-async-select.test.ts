import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";

/**
 * An async select inside a repeater item: its options request is a POST naming the field by its
 * item path and carrying the form state, so the server's search closure can read the row.
 */
const sent = vi.hoisted(() => ({
    requests: [] as Array<{ method: string; url: string; data: Record<string, unknown> | undefined; answer: (body: unknown) => void }>,
}));

vi.mock("vue-sonner", () => ({ toast: { error: vi.fn() } }));
vi.mock("@inertiajs/vue3", () => ({
    http: {
        getClient: () => ({
            request: ({ url, method, data }: { url: string; method: string; data?: string }) =>
                new Promise((resolve) => {
                    sent.requests.push({
                        url,
                        method,
                        data: data === undefined ? undefined : (JSON.parse(data) as Record<string, unknown>),
                        answer: (body) => resolve({ status: 200, data: JSON.stringify(body), headers: {} }),
                    });
                }),
        }),
    },
    usePage: () => ({ props: {} }),
}));

import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import type { OrielNode } from "@/protocol";
import { makeStubFormContext, withForm } from "./oriel-form-context";

const chrome = { search_prompt: "Start typing to search", loading: "Loading", no_results: "No results found", no_options: "No options", remove: "Remove :label" };

const select = (index: string, defaults: Record<string, unknown> = {}): OrielNode => ({
    type: "select",
    props: {
        name: `items.${index}.product`,
        label: "Product",
        searchable: true,
        searchDebounce: 10,
        optionsUrl: "/o/items.%2A.product",
        optionsPost: true,
        translations: chrome,
        ...defaults,
    },
});

const item = (index: string, defaults?: Record<string, unknown>): OrielNode => ({ type: "repeater-item", children: [select(index, defaults)] });

const repeater = (rows: Array<Record<string, unknown>>): OrielNode => ({
    type: "repeater",
    props: {
        name: "items",
        label: "Items",
        addActionLabel: "Add item",
        reorderable: true,
        reorderableWithButtons: true,
        translations: { remove: "Remove item :position", reorder: "Reorder item :position", move_up: "Up :position", move_down: "Down :position", add_first: "None" },
    },
    children: rows.map((row, index) => item(String(index), "product" in row ? { default: row.product } : {})),
    slots: { template: [item("*")] },
});

function mountRows(rows: Array<Record<string, unknown>>) {
    const stub = makeStubFormContext({ items: rows });
    const { context, values } = stub;

    context.searchState = () => ({ _oriel_reactive: { state: { items: values.items } } });

    const wrapper = mount(OrielNodeRenderer, { props: { node: repeater(rows) }, ...withForm(context, { attachTo: document.body }) });

    return { wrapper, values };
}

const items = (wrapper: ReturnType<typeof mountRows>["wrapper"]) => wrapper.findAll('[data-slot="oriel-repeater-item"]');

async function type(wrapper: ReturnType<typeof mountRows>["wrapper"], position: number, text: string) {
    const input = items(wrapper)[position]!.find("input");

    await input.trigger("click");
    await input.setValue(text);
    await vi.advanceTimersByTimeAsync(20);
    await flushPromises();
}


beforeEach(() => {
    sent.requests.length = 0;
    vi.useFakeTimers();
});

afterEach(() => {
    vi.useRealTimers();
});

describe("an async select inside a repeater item", () => {
    it("posts the item's path, the search and the form state", async () => {
        const { wrapper } = mountRows([{ category: "a" }, { category: "b" }]);

        await type(wrapper, 1, "desk");

        expect(sent.requests).toHaveLength(1);
        expect(sent.requests[0]!.method).toBe("post");
        expect(sent.requests[0]!.url).toBe("/o/items.%2A.product");
        expect(sent.requests[0]!.data).toEqual({
            path: "items.1.product",
            search: "desk",
            _oriel_reactive: { state: { items: [{ category: "a" }, { category: "b" }] } },
        });
    });

    it("works for a row added in the browser, before any round trip", async () => {
        const { wrapper } = mountRows([{ category: "a" }]);

        await wrapper.find('[data-slot="oriel-repeater-add"]').trigger("click");
        await nextTick();
        await type(wrapper, 1, "x");

        expect(sent.requests.at(-1)!.data).toMatchObject({ path: "items.1.product" });
        expect((sent.requests.at(-1)!.data as { _oriel_reactive: { state: { items: unknown[] } } })._oriel_reactive.state.items).toHaveLength(2);
    });

    it("never gives an item's answer to the one a reorder moved into its place", async () => {
        const { wrapper } = mountRows([{ category: "a" }, { category: "b" }]);

        await type(wrapper, 0, "desk");
        await items(wrapper)[0]!.find("[data-oriel-repeater-move=down]").trigger("click");
        await nextTick();

        sent.requests[0]!.answer([{ value: 1, label: "Desk from A" }]);
        await flushPromises();
        await nextTick();

        // The row that took position 0 asks its own, and nothing of the answer is on it.
        await type(wrapper, 0, "chair");
        expect(sent.requests.at(-1)!.data).toMatchObject({ path: "items.0.product", search: "chair" });
        expect(document.body.textContent).not.toContain("Desk from A");

        sent.requests.at(-1)!.answer([{ value: 2, label: "Chair from B" }]);
        await flushPromises();
        await nextTick();
        expect([...document.querySelectorAll("[data-oriel-select-option]")].map((node) => node.textContent?.trim())).toEqual(["Chair from B"]);
    });

    it("asks for the label of a value it does not know", async () => {
        const { wrapper } = mountRows([{ category: "a", product: "p1" }]);

        await flushPromises();
        expect(sent.requests).toHaveLength(1);
        expect(sent.requests[0]!.data).toMatchObject({ path: "items.0.product", labels: true });

        sent.requests[0]!.answer([{ value: "p1", label: "Product One" }]);
        await flushPromises();
        await nextTick();

        expect((items(wrapper)[0]!.find("input").element as HTMLInputElement).value).toBe("Product One");
    });

    it("asks again on each open, keeping no first page a changed row would make wrong", async () => {
        const stub = makeStubFormContext({ items: [{ category: "a" }] });
        stub.context.searchState = () => ({ _oriel_reactive: { state: { items: stub.values.items } } });
        const node = repeater([{ category: "a" }]);
        node.children = [{ type: "repeater-item", children: [select("0", { lazyOptions: true })] }];
        const wrapper = mount(OrielNodeRenderer, { props: { node }, ...withForm(stub.context, { attachTo: document.body }) });
        const input = () => items(wrapper)[0]!.find("input");

        for (let open = 1; open <= 2; open++) {
            await input().trigger("click");
            await flushPromises();
            expect(sent.requests).toHaveLength(open);
            sent.requests[open - 1]!.answer([{ value: open, label: `Page ${open}` }]);
            await flushPromises();
            await input().trigger("keydown", { key: "Escape" });
            await vi.advanceTimersByTimeAsync(20);
        }
    });

    // A reactive round trip redraws the list and a failed submit paints errors on it; neither may
    // leave a row's search asking the old way or about the wrong row.
    it("keeps posting its row, its value and its error through a server redraw and a failed submit", async () => {
        const stub = makeStubFormContext({ items: [{ category: "a", product: 7 }] });
        stub.context.searchState = () => ({ _oriel_reactive: { state: { items: stub.values.items } } });
        const node = repeater([{ product: 7 }]);
        node.children = [{ type: "repeater-item", children: [select("0", { selectedOptions: [{ value: 7, label: "Desk" }] })] }];
        const wrapper = mount(OrielNodeRenderer, { props: { node }, ...withForm(stub.context, { attachTo: document.body }) });
        await flushPromises();

        await wrapper.setProps({ node: { ...node, children: [{ type: "repeater-item", children: [select("0", { helperText: "Redrawn", selectedOptions: [{ value: 7, label: "Desk" }] })] }] } });
        stub.beforeSubmit.forEach((callback) => callback());
        stub.errors["items.0.product"] = "Pick another one.";
        await nextTick();
        await flushPromises();

        expect(wrapper.text()).toContain("Pick another one.");
        expect((items(wrapper)[0]!.find("input").element as HTMLInputElement).value).toBe("Desk");

        await type(wrapper, 0, "chair");

        expect(sent.requests.at(-1)!.data).toMatchObject({ path: "items.0.product", search: "chair", _oriel_reactive: { state: { items: [{ category: "a", product: 7 }] } } });
        wrapper.unmount();
    });
});
