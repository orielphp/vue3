import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, reactive } from "vue";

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
import { OrielNodeRenderer, registerIcons } from "@/index";
import { FORM_SCOPE_PROP, REACTIVE_KEY } from "@/protocol";

/**
 * The same round trip as repeater-reactive-answer.test.ts, on the trees the playground's order form
 * really sends: its form props and its items repeater (table mode, relationship rows carrying
 * recordKey, a live distinct Select, the Open product item action with a per item url or hidden),
 * cut from GET /shop/orders/create, GET /shop/orders/{id}/edit and each page's reactive answer for
 * a picked product in a row added on the client (product 1 Boot at 80, product 2 Sock at 5).
 */

const CREATE: OrielNode = {"type":"form","props":{"action":"/shop/orders","submitLabel":"Create","createAnotherLabel":"Create & create another","cancelUrl":"/shop/orders","cancelLabel":"Cancel","reactive":"http://localhost/shop/orders/create/_oriel/reactive","translations":{"orphanErrors":"This form could not be saved, and the problem below is not shown beside any field on this page."}},"children":[{"type":"repeater","props":{"name":"items","label":"Order items","hiddenLabel":true,"required":true,"tableColumns":[{"label":"Product"},{"label":"Quantity","width":"100px"},{"label":"Unit Price","width":"110px"}],"addActionLabel":"Add item","translations":{"remove":"Remove item :position","add_first":"No items yet.","item_position":"Item :position","removed_item":"Row :position was removed after it failed validation.","reorder":"Reorder item :position","actions_column":"Actions","reorder_column":"Reorder"}},"slots":{"template":[{"type":"repeater-item","props":{"itemActions":{"open_product":{"hidden":true}}},"children":[{"type":"select","props":{"name":"items.*.product_id","label":"Product","options":[{"value":1,"label":"Boot"},{"value":2,"label":"Sock"}],"required":true,"live":true,"searchable":true,"translations":{"search_prompt":"Start typing to search…","loading":"Loading…","no_results":"No results found","no_options":"No options"}}},{"type":"text-input","props":{"name":"items.*.qty","label":"Quantity","inputType":"number","inputMode":"numeric","step":1,"default":"1","required":true}},{"type":"text-input","props":{"name":"items.*.unit_price","label":"Unit Price","disabled":true,"inputType":"number","inputMode":"decimal","step":"any","required":true}}]}],"item-actions":[{"type":"action","key":"open_product","props":{"label":"Open product","color":"gray","urlInNewTab":true,"variant":"iconButton","icon":"external-link","tooltip":"Open product"}}]},"children":[{"type":"repeater-item","props":{"itemActions":{"open_product":{"hidden":true}}},"children":[{"type":"select","props":{"name":"items.0.product_id","label":"Product","options":[{"value":1,"label":"Boot"},{"value":2,"label":"Sock"}],"required":true,"live":true,"searchable":true,"translations":{"search_prompt":"Start typing to search…","loading":"Loading…","no_results":"No results found","no_options":"No options"}}},{"type":"text-input","props":{"name":"items.0.qty","label":"Quantity","inputType":"number","inputMode":"numeric","step":1,"default":"1","required":true}},{"type":"text-input","props":{"name":"items.0.unit_price","label":"Unit Price","disabled":true,"inputType":"number","inputMode":"decimal","step":"any","required":true}}]}]}]};

const CREATE_ANSWER: OrielNode = {"type":"form","props":{"action":"/shop/orders","submitLabel":"Create","createAnotherLabel":"Create & create another","cancelUrl":"/shop/orders","cancelLabel":"Cancel","reactive":"http://localhost/shop/orders/create/_oriel/reactive","translations":{"orphanErrors":"This form could not be saved, and the problem below is not shown beside any field on this page."},"reactiveWrites":["items.1.unit_price"]},"children":[{"type":"repeater","props":{"name":"items","label":"Order items","hiddenLabel":true,"required":true,"tableColumns":[{"label":"Product"},{"label":"Quantity","width":"100px"},{"label":"Unit Price","width":"110px"}],"addActionLabel":"Add item","translations":{"remove":"Remove item :position","add_first":"No items yet.","item_position":"Item :position","removed_item":"Row :position was removed after it failed validation.","reorder":"Reorder item :position","actions_column":"Actions","reorder_column":"Reorder"}},"slots":{"template":[{"type":"repeater-item","props":{"itemActions":{"open_product":{"hidden":true}}},"children":[{"type":"select","props":{"name":"items.*.product_id","label":"Product","options":[{"value":1,"label":"Boot"},{"value":2,"label":"Sock","disabled":true}],"required":true,"live":true,"searchable":true,"translations":{"search_prompt":"Start typing to search…","loading":"Loading…","no_results":"No results found","no_options":"No options"}}},{"type":"text-input","props":{"name":"items.*.qty","label":"Quantity","inputType":"number","inputMode":"numeric","step":1,"default":"1","required":true}},{"type":"text-input","props":{"name":"items.*.unit_price","label":"Unit Price","disabled":true,"inputType":"number","inputMode":"decimal","step":"any","required":true}}]}],"item-actions":[{"type":"action","key":"open_product","props":{"label":"Open product","color":"gray","urlInNewTab":true,"variant":"iconButton","icon":"external-link","tooltip":"Open product"}}]},"children":[{"type":"repeater-item","props":{"itemActions":{"open_product":{"hidden":true}}},"children":[{"type":"select","props":{"name":"items.0.product_id","label":"Product","options":[{"value":1,"label":"Boot"},{"value":2,"label":"Sock","disabled":true}],"required":true,"live":true,"searchable":true,"translations":{"search_prompt":"Start typing to search…","loading":"Loading…","no_results":"No results found","no_options":"No options"}}},{"type":"text-input","props":{"name":"items.0.qty","label":"Quantity","inputType":"number","inputMode":"numeric","step":1,"default":"1","required":true}},{"type":"text-input","props":{"name":"items.0.unit_price","label":"Unit Price","disabled":true,"inputType":"number","inputMode":"decimal","step":"any","required":true}}]},{"type":"repeater-item","props":{"itemActions":{"open_product":{"url":"/shop/products/2/edit"}}},"children":[{"type":"select","props":{"name":"items.1.product_id","label":"Product","options":[{"value":1,"label":"Boot"},{"value":2,"label":"Sock"}],"required":true,"live":true,"searchable":true,"default":2,"translations":{"search_prompt":"Start typing to search…","loading":"Loading…","no_results":"No results found","no_options":"No options"}}},{"type":"text-input","props":{"name":"items.1.qty","label":"Quantity","inputType":"number","inputMode":"numeric","step":1,"default":"1","required":true}},{"type":"text-input","props":{"name":"items.1.unit_price","label":"Unit Price","disabled":true,"inputType":"number","inputMode":"decimal","step":"any","required":true,"default":"5.00"}}]}]}]};

const EDIT: OrielNode = {"type":"form","props":{"action":"/shop/orders/1","method":"put","submitLabel":"Save changes","cancelUrl":"/shop/orders","cancelLabel":"Cancel","reactive":"http://localhost/shop/orders/1/edit/_oriel/reactive","translations":{"orphanErrors":"This form could not be saved, and the problem below is not shown beside any field on this page."}},"children":[{"type":"repeater","props":{"name":"items","label":"Order items","hiddenLabel":true,"required":true,"tableColumns":[{"label":"Product"},{"label":"Quantity","width":"100px"},{"label":"Unit Price","width":"110px"}],"addActionLabel":"Add item","translations":{"remove":"Remove item :position","add_first":"No items yet.","item_position":"Item :position","removed_item":"Row :position was removed after it failed validation.","reorder":"Reorder item :position","actions_column":"Actions","reorder_column":"Reorder"}},"slots":{"template":[{"type":"repeater-item","props":{"itemActions":{"open_product":{"hidden":true}}},"children":[{"type":"select","props":{"name":"items.*.product_id","label":"Product","options":[{"value":1,"label":"Boot","disabled":true},{"value":2,"label":"Sock"}],"required":true,"live":true,"searchable":true,"translations":{"search_prompt":"Start typing to search…","loading":"Loading…","no_results":"No results found","no_options":"No options"}}},{"type":"text-input","props":{"name":"items.*.qty","label":"Quantity","inputType":"number","inputMode":"numeric","step":1,"default":"1","required":true}},{"type":"text-input","props":{"name":"items.*.unit_price","label":"Unit Price","disabled":true,"inputType":"number","inputMode":"decimal","step":"any","required":true}}]}],"item-actions":[{"type":"action","key":"open_product","props":{"label":"Open product","color":"gray","urlInNewTab":true,"variant":"iconButton","icon":"external-link","tooltip":"Open product"}}]},"children":[{"type":"repeater-item","props":{"itemActions":{"open_product":{"url":"/shop/products/1/edit"}},"recordKey":1},"children":[{"type":"select","props":{"name":"items.0.product_id","label":"Product","options":[{"value":1,"label":"Boot"},{"value":2,"label":"Sock"}],"required":true,"live":true,"searchable":true,"default":1,"translations":{"search_prompt":"Start typing to search…","loading":"Loading…","no_results":"No results found","no_options":"No options"}}},{"type":"text-input","props":{"name":"items.0.qty","label":"Quantity","inputType":"number","inputMode":"numeric","step":1,"default":"1","required":true}},{"type":"text-input","props":{"name":"items.0.unit_price","label":"Unit Price","disabled":true,"inputType":"number","inputMode":"decimal","step":"any","required":true,"default":"80.00"}}]}]}]};

const EDIT_ANSWER: OrielNode = {"type":"form","props":{"action":"/shop/orders/1","method":"put","submitLabel":"Save changes","cancelUrl":"/shop/orders","cancelLabel":"Cancel","reactive":"http://localhost/shop/orders/1/edit/_oriel/reactive","translations":{"orphanErrors":"This form could not be saved, and the problem below is not shown beside any field on this page."},"reactiveWrites":["items.1.unit_price"]},"children":[{"type":"repeater","props":{"name":"items","label":"Order items","hiddenLabel":true,"required":true,"tableColumns":[{"label":"Product"},{"label":"Quantity","width":"100px"},{"label":"Unit Price","width":"110px"}],"addActionLabel":"Add item","translations":{"remove":"Remove item :position","add_first":"No items yet.","item_position":"Item :position","removed_item":"Row :position was removed after it failed validation.","reorder":"Reorder item :position","actions_column":"Actions","reorder_column":"Reorder"}},"slots":{"template":[{"type":"repeater-item","props":{"itemActions":{"open_product":{"hidden":true}}},"children":[{"type":"select","props":{"name":"items.*.product_id","label":"Product","options":[{"value":1,"label":"Boot","disabled":true},{"value":2,"label":"Sock","disabled":true}],"required":true,"live":true,"searchable":true,"translations":{"search_prompt":"Start typing to search…","loading":"Loading…","no_results":"No results found","no_options":"No options"}}},{"type":"text-input","props":{"name":"items.*.qty","label":"Quantity","inputType":"number","inputMode":"numeric","step":1,"default":"1","required":true}},{"type":"text-input","props":{"name":"items.*.unit_price","label":"Unit Price","disabled":true,"inputType":"number","inputMode":"decimal","step":"any","required":true}}]}],"item-actions":[{"type":"action","key":"open_product","props":{"label":"Open product","color":"gray","urlInNewTab":true,"variant":"iconButton","icon":"external-link","tooltip":"Open product"}}]},"children":[{"type":"repeater-item","props":{"itemActions":{"open_product":{"url":"/shop/products/1/edit"}}},"children":[{"type":"select","props":{"name":"items.0.product_id","label":"Product","options":[{"value":1,"label":"Boot"},{"value":2,"label":"Sock","disabled":true}],"required":true,"live":true,"searchable":true,"default":1,"translations":{"search_prompt":"Start typing to search…","loading":"Loading…","no_results":"No results found","no_options":"No options"}}},{"type":"text-input","props":{"name":"items.0.qty","label":"Quantity","inputType":"number","inputMode":"numeric","step":1,"default":"1","required":true}},{"type":"text-input","props":{"name":"items.0.unit_price","label":"Unit Price","disabled":true,"inputType":"number","inputMode":"decimal","step":"any","required":true,"default":"80.00"}}]},{"type":"repeater-item","props":{"itemActions":{"open_product":{"url":"/shop/products/2/edit"}}},"children":[{"type":"select","props":{"name":"items.1.product_id","label":"Product","options":[{"value":1,"label":"Boot","disabled":true},{"value":2,"label":"Sock"}],"required":true,"live":true,"searchable":true,"default":2,"translations":{"search_prompt":"Start typing to search…","loading":"Loading…","no_results":"No results found","no_options":"No options"}}},{"type":"text-input","props":{"name":"items.1.qty","label":"Quantity","inputType":"number","inputMode":"numeric","step":1,"default":"1","required":true}},{"type":"text-input","props":{"name":"items.1.unit_price","label":"Unit Price","disabled":true,"inputType":"number","inputMode":"decimal","step":"any","required":true,"default":"5.00"}}]}]}]};

type Visit = { onStart?: () => void; onBeforeUpdate?: (page: { props: Record<string, unknown> }) => void; onFinish?: () => void };

beforeEach(() => {
    hoisted.post.mockReset();
    hoisted.post.mockImplementation((_url: string, _body: unknown, options: Visit) => options.onStart?.());
    hoisted.forms.length = 0;
    // The Open product item action's icon, which the playground's app registers.
    registerIcons({ "external-link": defineComponent({ render: () => h("svg") }) });
});

describe("the order form's reactive answer for a row added on the client", () => {
    it.each([
        ["the create page", CREATE, CREATE_ANSWER, [false, true]],
        ["the edit page", EDIT, EDIT_ANSWER, [true, true]],
    ])("writes the unit price into it and draws its Open product on %s", async (_page, form, answer, opens) => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: form }, attachTo: document.body });
        const rows = () => wrapper.findAll('[data-slot="oriel-repeater-item"]');

        await wrapper.find('[data-slot="oriel-repeater-add"]').trigger("click");
        await flushPromises();
        await rows()[1]!.find("input").trigger("click");
        await flushPromises();
        (document.body.querySelector('[data-oriel-select-option="2"]') as HTMLElement).click();
        await flushPromises();

        const [, body, options] = hoisted.post.mock.calls.at(-1)! as [string, Record<string, Record<string, unknown>>, Visit];
        expect(body[REACTIVE_KEY]!.updated).toBe("items.1.product_id");

        options.onBeforeUpdate?.({ props: { [FORM_SCOPE_PROP]: answer } });
        options.onFinish?.();
        await flushPromises();

        expect((hoisted.forms.find((state) => Array.isArray(state.items))!.items as Array<Record<string, unknown>>)[1]!.unit_price).toBe("5.00");
        expect(rows()[1]!.findAll("input").map((input) => (input.element as HTMLInputElement).value)).toEqual(["Sock", "1", "5.00"]);
        expect(rows().map((row) => row.find('[data-slot="oriel-item-actions"] button').exists())).toEqual(opens);
    });
});
