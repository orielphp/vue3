import type { VueWrapper } from "@vue/test-utils";
import { mount } from "@vue/test-utils";
import { nextTick, reactive } from "vue";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", () => ({
    http: { getClient: () => ({ request: () => Promise.resolve({ status: 200, data: "[]", headers: {} }) }) },
    usePage: () => ({ props: {} }),
}));

import type { OrielFormContext } from "@/index";
import { orielFormKey } from "@/index";
import OrielCheckboxList from "@/components/OrielCheckboxList.vue";
import OrielRadio from "@/components/OrielRadio.vue";
import OrielToggleButtons from "@/components/OrielToggleButtons.vue";
import OrielSelect from "@/components/OrielSelect.vue";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

// disableOptionWhen(): core flags a disabled option `disabled: true` on its pair. Each assertion
// pairs the disabled option with an enabled one beside it, and reads the submitted value where
// the field writes one.
function makeContext(initial: Record<string, unknown> = {}) {
    const values = reactive<Record<string, unknown>>({ ...initial });

    const context: OrielFormContext = {
        value: (name) => values[name],
        setValue: (name, value) => {
            values[name] = value;
        },
        errorFor: () => undefined,
        errorsFor: () => [],
        setErrors: () => {},
        errorKeysFor: () => [],
        validate: () => {},
        clearErrors: () => {},
        validateOnly: () => {},
    };

    return { context, values };
}

function withForm(context: OrielFormContext) {
    return { attachTo: document.body, global: { provide: { [orielFormKey]: context } } };
}

const options = [
    { value: "free", label: "Free" },
    { value: "enterprise", label: "Enterprise", disabled: true },
];

afterEach(() => {
    document.body.innerHTML = "";
});

function findButton(wrapper: VueWrapper, text: string) {
    return wrapper.findAll("button").find((candidate) => candidate.text() === text)!;
}

describe("disabled options", () => {
    it("disables the radio of a disabled option only", () => {
        const { context } = makeContext();
        const wrapper = mount(OrielRadio, { props: { name: "plan", options }, ...withForm(context) });
        const items = wrapper.findAll('[role="radio"]');

        expect(items[0]!.attributes("disabled")).toBeUndefined();
        expect(items[1]!.attributes("disabled")).toBeDefined();
    });

    it("disables the checkbox of a disabled option and leaves it out of both bulk toggles", async () => {
        const { context, values } = makeContext({ plan: ["enterprise"] });
        const wrapper = mount(OrielCheckboxList, { props: { name: "plan", options, bulkToggleable: true }, ...withForm(context) });
        const boxes = wrapper.findAll('[role="checkbox"]');

        expect(boxes[0]!.attributes("disabled")).toBeUndefined();
        expect(boxes[1]!.attributes("disabled")).toBeDefined();

        await findButton(wrapper, "Deselect all").trigger("click");
        expect(values.plan).toEqual(["enterprise"]);

        values.plan = [];
        await findButton(wrapper, "Select all").trigger("click");
        expect(values.plan).toEqual(["free"]);
    });

    it("disables the input of a disabled toggle button, and undoes a change a tooltip lets through", async () => {
        const { context, values } = makeContext({ plan: "" });
        const wrapper = mount(OrielToggleButtons, { props: { name: "plan", options }, ...withForm(context) });
        const inputs = wrapper.findAll("input");

        expect(inputs[0]!.attributes("disabled")).toBeUndefined();
        expect(inputs[1]!.attributes("disabled")).toBeDefined();
        expect(inputs[1]!.attributes("aria-disabled")).toBe("true");

        const tipped = mount(OrielToggleButtons, {
            props: { name: "plan", options, tooltips: { enterprise: "Ask sales" } },
            ...withForm(context),
        });
        const tippedInputs = tipped.findAll("input");

        expect(tippedInputs[1]!.attributes("disabled")).toBeUndefined();

        await tippedInputs[1]!.setValue(true);
        expect(values.plan).toBe("");
        expect((tippedInputs[1]!.element as HTMLInputElement).checked).toBe(false);

        // Positive control: the enabled option still writes.
        await tippedInputs[0]!.setValue(true);
        expect(values.plan).toBe("free");
    });

    it("marks a disabled option of a select disabled and does not pick it", async () => {
        const { context, values } = makeContext();
        const wrapper = mount(OrielSelect, { props: { name: "plan", options, searchable: true }, ...withForm(context) });

        await wrapper.find("input").trigger("click");
        await nextTick();

        const disabled = wrapper.find('[data-oriel-select-option="enterprise"]');
        expect(disabled.attributes("data-disabled")).toBeDefined();
        expect(wrapper.find('[data-oriel-select-option="free"]').attributes("data-disabled")).toBeUndefined();

        await disabled.trigger("click");
        expect(values.plan).toBeUndefined();

        await wrapper.find('[data-oriel-select-option="free"]').trigger("click");
        expect(values.plan).toBe("free");
    });
});
