import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { reactive } from "vue";

const hoisted = vi.hoisted(() => ({ post: vi.fn(), forms: [] as Array<Record<string, unknown>> }));

vi.mock("@inertiajs/vue3", () => ({
    router: { post: hoisted.post, reload: vi.fn(), visit: vi.fn(), get: vi.fn() },
    usePage: () => ({ props: {} }),
    useForm: (_method: string, _url: string, data: Record<string, unknown>) => {
        const keys = Object.keys(data);
        const form = reactive({
            ...data,
            errors: {} as Record<string, string>,
            processing: false,
            transform: () => {},
            defaults: (fields: Record<string, unknown>) => {
                for (const [key, value] of Object.entries(fields)) {
                    if (!keys.includes(key)) {
                        keys.push(key);
                    }

                    (form as Record<string, unknown>)[key] = value;
                }
            },
            data: () => Object.fromEntries(keys.map((key) => [key, (form as Record<string, unknown>)[key]])),
            setError: () => {},
            clearErrors: () => {},
            validate: () => {},
            submit: () => {},
            reset: () => {},
            setValidationTimeout: () => {},
        });

        hoisted.forms.push(form as unknown as Record<string, unknown>);

        return form;
    },
}));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { REACTIVE_KEY } from "@/protocol";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();


/**
 * A live(onBlur: true) field on a table repeater row the reader added with no round trip: leaving
 * it sends the reactive request, as it does on a row present at load. The tree is what the core's
 * Repeater::table() with live(onBlur: true) fields serializes.
 */

function input(name: string, extra: Record<string, unknown> = {}): OrielNode {
    return { type: "text-input", props: { name, inputType: "number", ...extra } };
}

function item(index: string): OrielNode {
    return {
        type: "repeater-item",
        children: [
            input(`expenseLines.${index}.quantity`, { default: "1", required: true, live: true, liveOnBlur: true }),
            input(`expenseLines.${index}.amount`, { disabled: true }),
        ],
    };
}

const form: OrielNode = {
    type: "form",
    props: { action: "/expenses", reactive: "/expenses/create/_oriel/reactive" },
    children: [
        {
            type: "repeater",
            props: { name: "expenseLines", label: "Expense lines", addActionLabel: "Add", tableColumns: [{ label: "Quantity" }, { label: "Amount" }], translations: {} },
            slots: { template: [item("*")] },
            children: [item("0")],
        },
    ],
};

beforeEach(() => {
    hoisted.post.mockReset();
    hoisted.forms.length = 0;
    document.body.innerHTML = "";
});

describe("live(onBlur: true) on an added table repeater row", () => {
    it.each([
        ["the added row", 1],
        ["the row present at load, after an add", 0],
    ])("sends the reactive request when %s's field is left", async (_row, index) => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: form }, attachTo: document.body });

        await wrapper.find('[data-slot="oriel-repeater-add"]').trigger("click");
        await flushPromises();

        const added = wrapper.findAll('[data-slot="oriel-repeater-item"]')[index]!.find("input");
        await added.setValue("2");
        await added.trigger("blur");
        await flushPromises();

        expect(hoisted.post).toHaveBeenCalledTimes(1);
        const [, body] = hoisted.post.mock.calls[0]! as [string, Record<string, Record<string, unknown>>];
        expect(body[REACTIVE_KEY]!.updated).toBe(`expenseLines.${index}.quantity`);
    });
});
