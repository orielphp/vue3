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
import { FORM_SCOPE_PROP, REACTIVE_KEY } from "@/protocol";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

/**
 * A page form's reactive answer reaching a repeater's rows the way a resource page draws it: the
 * answer is drawn at the form's position, and it carries the server's write and each item's action
 * answers for every row the posted state held, a row the reader added included.
 */

type Visit = { onStart?: () => void; onBeforeUpdate?: (page: { props: Record<string, unknown> }) => void; onFinish?: () => void };

function input(name: string, value = "", extra: Record<string, unknown> = {}): OrielNode {
    return { type: "text-input", props: { name, label: name, ...(value === "" ? {} : { default: value }), ...extra } };
}

function item(index: string, product: string, price: string, actions: Record<string, unknown>, recordKey?: number): OrielNode {
    return {
        type: "repeater-item",
        props: { itemActions: actions, ...(recordKey === undefined ? {} : { recordKey }) },
        children: [input(`items.${index}.product_id`, product, { live: true }), input(`items.${index}.unit_price`, price)],
    };
}

const HIDDEN = { open_product: { hidden: true } };

function form(rows: OrielNode[], writes?: string[]): OrielNode {
    return {
        type: "form",
        props: { action: "/orders", reactive: "/orders/create/_oriel/reactive", ...(writes === undefined ? {} : { reactiveWrites: writes }) },
        children: [
            {
                type: "repeater",
                props: { name: "items", label: "Items", translations: {}, addable: true, deletable: true },
                children: rows,
                slots: {
                    template: [item("*", "", "", HIDDEN)],
                    "item-actions": [{ type: "action", key: "open_product", props: { label: "Open product", urlInNewTab: true } }],
                },
            },
        ],
    };
}

function openProducts(wrapper: ReturnType<typeof mount>): boolean[] {
    return wrapper.findAll('[data-slot="oriel-repeater-item"]').map((row) => row.find('[data-slot="oriel-item-actions"] button').exists());
}

beforeEach(() => {
    hoisted.post.mockReset();
    hoisted.forms.length = 0;
    document.body.innerHTML = "";
});

describe("a page form's reactive answer for a repeater", () => {
    it.each([
        ["a create page", undefined],
        ["an edit page", 11],
    ])("writes the price into, and draws Open product on, a row the reader added on %s", async (_page, key) => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: form([item("0", "", "", HIDDEN, key)]) }, attachTo: document.body });

        await wrapper.find('[data-slot="oriel-repeater-add"]').trigger("click");
        await flushPromises();

        await wrapper.findAll('[data-slot="oriel-repeater-item"]')[1]!.findAll("input")[0]!.setValue("5");
        await flushPromises();

        expect(hoisted.post).toHaveBeenCalled();
        const [, body, options] = hoisted.post.mock.calls.at(-1)! as [string, Record<string, Record<string, unknown>>, Visit];
        expect(body[REACTIVE_KEY]!.updated).toBe("items.1.product_id");

        options.onStart?.();
        options.onBeforeUpdate?.({
            props: {
                [FORM_SCOPE_PROP]: form(
                    [item("0", "", "", HIDDEN, key), item("1", "5", "5.00", { open_product: { url: "/products/5/edit" } })],
                    ["items.1.unit_price"],
                ),
            },
        });
        options.onFinish?.();
        await flushPromises();

        expect((hoisted.forms.at(-1)!.items as Array<Record<string, unknown>>)[1]!.unit_price).toBe("5.00");
        expect((wrapper.findAll('[data-slot="oriel-repeater-item"]')[1]!.findAll("input")[1]!.element as HTMLInputElement).value).toBe("5.00");
        expect(openProducts(wrapper)).toEqual([false, true]);
    });
});

