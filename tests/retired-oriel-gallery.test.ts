import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import OrielFileUpload from "@/components/OrielFileUpload.vue";
import { orielFormKey, type OrielFormContext } from "@/composables/orielForm";
import { settle, stubXhr } from "./xhr-stub";

vi.mock("vue-sonner", () => ({ toast: { error: () => {} } }));

vi.mock("@inertiajs/vue3", async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    usePage: () => ({ props: {} }),
}));

/**
 * The gallery banner's client-side refusal, retired from the playground browser suite
 * (tests/Browser/OrielGalleryTest.php). The banner sends `image: true` and no accept list
 * (tests/Feature/OrielGalleryWireTest.php), so the refusal rides the image flag alone.
 */

const form: OrielFormContext = {
    value: () => undefined,
    setValue: () => {},
    errorFor: () => undefined,
    errorsFor: () => [],
    setErrors: () => {},
    errorKeysFor: () => [],
    validate: () => {},
    clearErrors: () => {},
    validateOnly: () => undefined,
};

async function pick(props: Record<string, unknown>, file: File) {
    const captured = stubXhr();
    const wrapper = mount(OrielFileUpload, {
        props: {
            name: "banner",
            label: "Banner",
            uploadUrl: "/oriel-gallery/upload",
            ...props,
        },
        global: { provide: { [orielFormKey as symbol]: form } },
    });
    const input = wrapper.get("input[type=file]");

    Object.defineProperty(input.element, "files", {
        value: [file],
        configurable: true,
    });
    await input.trigger("change");

    for (let turn = 0; turn < 5; turn++) {
        await settle();
        await nextTick();
    }

    return { captured, wrapper };
}

describe("an image field picked a file that is not an image", () => {
    it("draws one failed row, sends nothing, and keeps nothing", async () => {
        const { captured, wrapper } = await pick(
            {
                image: true,
                translations: { wrong_type: "That file type is not accepted." },
            },
            new File(["x"], "notes.txt", { type: "text/plain" }),
        );

        expect(wrapper.get("input[type=file]").attributes("accept")).toBe("image/*");
        expect(captured).toHaveLength(0);
        expect(wrapper.findAll("li[data-state=failed]")).toHaveLength(1);
        expect(wrapper.findAll("li[data-state=settled]")).toHaveLength(0);
        expect(wrapper.text()).toContain("That file type is not accepted.");
    });
});
