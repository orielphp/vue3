import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", async (importOriginal) => {
    const actual = await importOriginal<Record<string, unknown>>();

    return { ...actual, usePage: () => ({ props: {} }) };
});

// What a consumer's build does when the optional peer is not installed: the import rejects.
vi.mock("easymde", () => {
    throw new Error('Could not resolve "easymde"');
});

import OrielMarkdownEditor from "@/components/OrielMarkdownEditor.vue";
import { orielFormKey } from "@/composables/orielForm";
import { consoleSpies } from "./console-guard";
import { makeStubForm } from "./oriel-form-context";

describe("a markdown editor without easymde", () => {
    it("is a plain textarea that shows the stored value and writes to the form", async () => {
        const form = makeStubForm({ body: "stored" });
        const wrapper = mount(OrielMarkdownEditor, {
            props: { name: "body", label: "Body" },
            global: { provide: { [orielFormKey as symbol]: form } },
        });

        await vi.waitFor(() => expect(consoleSpies.error).toHaveBeenCalledOnce());
        await flushPromises();
        consoleSpies.error.mockClear();

        const textarea = wrapper.get("textarea");

        expect(textarea.element.value).toBe("stored");
        expect(wrapper.find("[role=toolbar]").exists()).toBe(false);

        await textarea.setValue("typed");

        expect(form.state.body).toBe("typed");
    });
});
