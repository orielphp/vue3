import { mount } from "@vue/test-utils";
import { expect, it, vi } from "vitest";
import { nextTick } from "vue";

const hoisted = vi.hoisted(() => ({ forms: [] as Array<{ submitted: unknown[] }> }));

vi.mock("@inertiajs/vue3", async () => {
    const { makeStubForm } = await import("./oriel-form-stub");

    return {
        router: { post: vi.fn(), reload: vi.fn(), visit: vi.fn(), on: () => () => undefined },
        useForm: (method: string, url: string, data: Record<string, unknown>) => {
            const form = makeStubForm(method, url, data);
            hoisted.forms.push(form);

            return form;
        },
        usePage: () => ({ props: {} }),
        http: { getClient: () => ({ request: () => Promise.resolve({ status: 200, data: "[]", headers: {} }) }) },
    };
});

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { orielFormKey } from "@/composables/orielForm";

const FORM: OrielNode = { type: "form", props: { action: "/profile" }, children: [{ type: "text-input", props: { name: "name", label: "Name" } }] };

/**
 * Renderer R1-04: a submit pressed while an upload is in flight waits for it. A second press then
 * parked a second wait over the first one's stop handle, so a form that went with its page still
 * posted, from the next page, once the upload settled.
 */
it("posts nothing from a form that unmounted while two presses waited on an upload", async () => {
    const wrapper = mount(OrielNodeRenderer, { props: { node: FORM } });
    const field = wrapper.findAllComponents({ name: "OrielTextInput" })[0]!;
    const context = (field.vm.$ as unknown as { provides: Record<symbol, { trackWork: () => () => void }> }).provides[orielFormKey as symbol]!;
    const form = hoisted.forms.at(-1)!;

    const release = context.trackWork();
    await wrapper.find("form").trigger("submit");
    await wrapper.find("form").trigger("submit");
    wrapper.unmount();
    release();
    await nextTick();

    expect(form.submitted).toEqual([]);
});

it("posts once the upload settles while the form is mounted", async () => {
    const wrapper = mount(OrielNodeRenderer, { props: { node: FORM } });
    const field = wrapper.findAllComponents({ name: "OrielTextInput" })[0]!;
    const context = (field.vm.$ as unknown as { provides: Record<symbol, { trackWork: () => () => void }> }).provides[orielFormKey as symbol]!;
    const form = hoisted.forms.at(-1)!;

    const release = context.trackWork();
    await wrapper.find("form").trigger("submit");
    await wrapper.find("form").trigger("submit");
    release();
    await vi.waitFor(() => expect(form.submitted).toHaveLength(1));

    wrapper.unmount();
});
