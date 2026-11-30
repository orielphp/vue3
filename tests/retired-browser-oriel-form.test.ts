import { mount } from "@vue/test-utils";
import { nextTick } from "vue";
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

import type { OrielEnvelope, OrielNode } from "@/index";
import { OrielNodeRenderer, OrielRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";
import type { StubForm } from "./oriel-form-stub";

installConsoleGuard();

beforeEach(() => {
    hoisted.forms.length = 0;
});

// The playground's contact form (OrielFormPage) as it is declared: resetOnSuccess() and empty seeds.
const CONTACT: OrielNode = {
    type: "form",
    props: { action: "/oriel-form", submitLabel: "Send", resetOnSuccess: true },
    children: [
        { type: "text-input", props: { name: "name", label: "Name", placeholder: "Ada Lovelace" } },
        { type: "text-input", props: { name: "email", label: "Email", placeholder: "ada@example.com" } },
    ],
};

/** OrielFormTest "shows a success toast, resets the fields, and clears errors on a valid submit", the renderer half. */
describe("a contact form's valid submit", () => {
    it("draws its fields back at their seeds after a successful submit, where a refused one kept what was typed", async () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: CONTACT } });
        const form = hoisted.forms.at(-1) as StubForm;
        const name = () => wrapper.get('[placeholder="Ada Lovelace"]').element as HTMLInputElement;

        await wrapper.get('[placeholder="Ada Lovelace"]').setValue("Ada Lovelace");
        await wrapper.get('[placeholder="ada@example.com"]').setValue("ada@example.com");

        // The positive control: a refused submit keeps the typed values and draws the error.
        form.failNextSubmit = true;
        form.setError({ email: "The email has already been taken." });
        await wrapper.get("form").trigger("submit");
        await nextTick();
        expect(name().value).toBe("Ada Lovelace");
        expect(wrapper.find('[data-slot="field-error"]').text()).toBe("The email has already been taken.");

        // Inertia's useForm empties the bag on success before onSuccess runs; the stub does it by hand.
        form.failNextSubmit = false;
        form.clearErrors();
        await wrapper.get("form").trigger("submit");
        await nextTick();

        expect(name().value).toBe("");
        expect((wrapper.get('[placeholder="ada@example.com"]').element as HTMLInputElement).value).toBe("");
        expect(wrapper.find('[data-slot="field-error"]').exists()).toBe(false);
    });
});

/** OrielProjectTasksTest "keeps the parent form dirty state through a nested table pagination", the renderer half. */
describe("a page form under a re-serialized envelope", () => {
    function envelope(page: number): OrielEnvelope {
        return {
            protocol: 1,
            schema: {
                type: "stack",
                children: [
                    {
                        type: "form",
                        props: { action: "/oriel-projects/1", method: "put", submitLabel: "Save" },
                        children: [{ type: "text-input", props: { name: "name", label: "Name", placeholder: "Project name", default: "Apollo" } }],
                    },
                    {
                        type: "table",
                        props: {
                            id: "tasks",
                            columns: [{ key: "title", label: "Title" }],
                            rows: [{ _key: String(page), title: `Task 0${page}` }],
                            pagination: { page, perPage: 5, total: 10, lastPage: 2, pageOptions: [5] },
                        },
                    },
                ],
            },
        } as unknown as OrielEnvelope;
    }

    it("keeps what was typed when a table beside it pages and the whole envelope comes back", async () => {
        const wrapper = mount(OrielRenderer, { props: { envelope: envelope(1) } });
        const input = () => wrapper.get('[placeholder="Project name"]').element as HTMLInputElement;
        const formsBefore = hoisted.forms.length;

        await wrapper.get('[placeholder="Project name"]').setValue("Edited but not saved");
        await wrapper.setProps({ envelope: envelope(2) });
        await nextTick();

        expect(wrapper.text()).toContain("Task 02");
        expect(input().value).toBe("Edited but not saved");
        expect(hoisted.forms.length).toBe(formsBefore);
    });
});
