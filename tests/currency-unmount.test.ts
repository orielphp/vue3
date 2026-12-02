import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ forms: [] as unknown[], page: { props: {} as Record<string, unknown> } }));

vi.mock("@inertiajs/vue3", async () => {
    const { makeStubForm } = await import("./oriel-form-stub");

    return {
        useForm: (method: string, url: string, data: Record<string, unknown>) => {
            const form = makeStubForm(method, url, data);
            hoisted.forms.push(form);

            return form;
        },
        usePage: () => hoisted.page,
    };
});

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";
import type { StubForm } from "./oriel-form-stub";

installConsoleGuard();

const AMOUNT: OrielNode = { type: "currency", props: { name: "amount", label: "Amount", currency: "NZD", locale: "en-NZ", default: "1234.50" } };
const NOTE: OrielNode = { type: "text-input", props: { name: "note", label: "Note" } };

const form = (children: OrielNode[]): OrielNode => ({ type: "form", key: "invoice", props: { action: "/invoices" }, children });

beforeEach(() => {
    hoisted.forms.length = 0;
});

// A reactive visible() takes the field away and brings it back; leaving it must write nothing.
describe("a currency field that unmounts", () => {
    it("leaves its value in the form", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: form([AMOUNT, NOTE]) }, attachTo: document.body });
        await vi.waitFor(() => expect(wrapper.find('input[inputmode="decimal"]:not([readonly])').exists()).toBe(true));
        await flushPromises();

        await wrapper.setProps({ node: form([NOTE]) });
        await flushPromises();

        expect(wrapper.find('input[inputmode="decimal"]').exists()).toBe(false);
        await wrapper.get("form").trigger("submit");

        expect((hoisted.forms[0] as StubForm).data()).toMatchObject({ amount: "1234.50" });
        wrapper.unmount();
    });
});
