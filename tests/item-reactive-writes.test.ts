import { mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ forms: [] as unknown[] }));

vi.mock("@inertiajs/vue3", async () => {
    const { makeStubForm } = await import("./oriel-form-stub");

    return {
        useForm: (method: string, url: string, data: Record<string, unknown>) => {
            const form = makeStubForm(method, url, data);
            hoisted.forms.push(form);

            return form;
        },
        usePage: () => ({ props: {} }),
    };
});

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";
import type { StubForm } from "./oriel-form-stub";

installConsoleGuard();

/**
 * A `$set` into a field inside an item (`items.1.unit_price`) reaches the rows the form holds. The
 * collection is one key in the form's state, so the written path is never a key of its own.
 */

function input(name: string, value?: string): OrielNode {
    return { type: "text-input", props: { name, label: name, ...(value === undefined ? {} : { default: value }) } };
}

function line(index: string, product: string, price?: string, extra: Record<string, unknown> = {}): OrielNode {
    return { type: "repeater-item", ...extra, children: [input(`items.${index}.product`, product), input(`items.${index}.unit_price`, price)] };
}

function repeater(rows: OrielNode[], props: Record<string, unknown> = {}): OrielNode {
    return { type: "repeater", props: { name: "items", label: "Items", translations: {}, ...props }, children: rows, slots: { template: [line("*", "")] } };
}

function form(field: OrielNode, writes?: string[]): OrielNode {
    return {
        type: "form",
        // No `reactive` URL: a page form holds a rebuild it did not send, and this drives the answer
        // straight in, the node a round trip's answer hands the form.
        props: { action: "/orders", ...(writes === undefined ? {} : { reactiveWrites: writes }) },
        children: [input("number", "OR-1"), field],
    };
}

function current(): StubForm {
    return hoisted.forms[hoisted.forms.length - 1] as StubForm;
}

beforeEach(() => {
    hoisted.forms.length = 0;
});

describe("a $set into an item field", () => {
    it.each([
        ["stacked", {}],
        ["table", { tableColumns: [{ name: "product", label: "Product" }, { name: "unit_price", label: "Unit price" }] }],
    ])("lands in a %s repeater row that existed at load, leaving the reader's other cells", async (_mode, props) => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: form(repeater([line("0", "p1", "1"), line("1", "p2", "")], props)) } });
        // The reader typed into row 0 while the request was in flight: not a written path, so kept.
        current().items = [{ product: "typed", unit_price: "1" }, { product: "p2", unit_price: "" }];
        await nextTick();

        await wrapper.setProps({ node: form(repeater([line("0", "p1", "1"), line("1", "p2", "42")], props), ["items.1.unit_price"]) });

        expect(current().items).toEqual([{ product: "typed", unit_price: "1" }, { product: "p2", unit_price: "42" }]);
    });

    it("lands in a row the reader added on the client", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: form(repeater([line("0", "p1", "1")])) } });
        current().items = [{ product: "p1", unit_price: "1" }, { product: "p3", unit_price: "" }];
        await nextTick();

        // The server expands the rows it was posted, so the answer describes the added row.
        await wrapper.setProps({ node: form(repeater([line("0", "p1", "1"), line("1", "p3", "7")]), ["items.1.unit_price"]) });

        expect(current().items).toEqual([{ product: "p1", unit_price: "1" }, { product: "p3", unit_price: "7" }]);
    });

    it("lands in a relationship repeater row", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: form(repeater([line("0", "p1", "1", { props: { recordKey: 7 } })])) } });

        await wrapper.setProps({ node: form(repeater([line("0", "p1", "5", { props: { recordKey: 7 } })]), ["items.0.unit_price"]) });

        expect((current().items as Array<Record<string, unknown>>)[0]!.unit_price).toBe("5");
    });

    it("lands in a builder block's data", async () => {
        const block = (text: string): OrielNode => ({
            type: "builder",
            props: { name: "content", label: "Content", translations: {} },
            children: [{ type: "builder-item", props: { blockType: "heading" }, children: [input("content.0.data.text", text)] }],
            slots: { template: [{ type: "builder-item", props: { blockType: "heading" }, children: [input("content.*.data.text")] }] },
        });
        const wrapper = mount(OrielNodeRenderer, { props: { node: form(block("old")) } });

        await wrapper.setProps({ node: form(block("new"), ["content.0.data.text"]) });

        expect(current().content).toEqual([{ type: "heading", data: { text: "new" } }]);
    });

    it("lands in a simple() row", async () => {
        const simple = (value: string): OrielNode => ({
            type: "repeater",
            props: { name: "tags", label: "Tags", simple: true, translations: {} },
            children: [{ type: "repeater-item", children: [input("tags.0", value)] }],
            slots: { template: [{ type: "repeater-item", children: [input("tags.*")] }] },
        });
        const wrapper = mount(OrielNodeRenderer, { props: { node: form(simple("a")) } });

        await wrapper.setProps({ node: form(simple("b"), ["tags.0"]) });

        expect(current().tags).toEqual(["b"]);
    });

    it("lands in a row of a repeater with a dotted name", async () => {
        const dotted = (price: string): OrielNode => ({
            type: "repeater",
            props: { name: "order.items", label: "Items", translations: {} },
            children: [{ type: "repeater-item", children: [input("order.items.0.product", "p1"), input("order.items.0.unit_price", price)] }],
            slots: { template: [{ type: "repeater-item", children: [input("order.items.*.product"), input("order.items.*.unit_price")] }] },
        });
        const wrapper = mount(OrielNodeRenderer, { props: { node: form(dotted("1")) } });

        await wrapper.setProps({ node: form(dotted("8"), ["order.items.0.unit_price"]) });

        expect((current() as unknown as Record<string, unknown>)["order.items"]).toEqual([{ product: "p1", unit_price: "8" }]);
    });

    it("leaves the rows alone when no item path was written, the positive control's pair", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: form(repeater([line("0", "p1", "1")])) } });
        current().items = [{ product: "typed", unit_price: "1" }];
        await nextTick();

        await wrapper.setProps({ node: form(repeater([line("0", "p1", "9")]), ["number"]) });

        expect(current().items).toEqual([{ product: "typed", unit_price: "1" }]);
    });
});
