import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { nextTick, reactive } from "vue";
import type { OrielFormContext } from "@/index";
import { orielFormKey } from "@/index";
import OrielPhone from "@/components/OrielPhone.vue";
import { installConsoleGuard } from "./console-guard";

/**
 * The phone field's submitted value, retired from the playground browser suite
 * (tests/Browser/OrielLeafFieldsTest.php). The form value is what the submit posts, so the
 * assertions read it rather than the DOM. NZ is the default, as on the playground's contact form.
 */

installConsoleGuard();

const COUNTRIES = [
    { value: "AU", label: "Australia", dial: "+61" },
    { value: "NZ", label: "New Zealand", dial: "+64" },
    { value: "US", label: "United States", dial: "+1" },
    { value: "CA", label: "Canada", dial: "+1" },
];

function mountPhone(phone: string | null = "") {
    const values = reactive<Record<string, unknown>>({ phone });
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
    const wrapper = mount(OrielPhone, {
        props: {
            name: "phone",
            label: "Phone",
            countries: COUNTRIES,
            defaultCountry: "NZ",
        },
        global: { provide: { [orielFormKey as symbol]: context } },
    });

    return {
        values,
        picker: wrapper.get('select[data-slot="native-select"]'),
        national: wrapper.get('input[data-slot="phone-national"]'),
    };
}

describe("the phone field's posted value", () => {
    // A modal's fillForm() or a reactive $set() can write null over the seed (R2-05).
    it("draws a null state as an empty number on the default country, and composes from it", async () => {
        const { values, picker, national } = mountPhone(null);

        expect((picker.element as HTMLSelectElement).value).toBe("NZ");
        expect((national.element as HTMLInputElement).value).toBe("");

        await national.setValue("21 555 0100");

        expect(values.phone).toBe("+64215550100");
    });

    it("composes one E.164 string from the picked country and the national digits", async () => {
        const { values, picker, national } = mountPhone();

        await picker.setValue("NZ");
        await national.setValue("211234567");

        expect(values.phone).toBe("+64211234567");
    });

    it("re-dials the same national number when the country changes", async () => {
        const { values, picker, national } = mountPhone();

        await picker.setValue("NZ");
        await national.setValue("211234567");
        await picker.setValue("AU");
        await nextTick();

        expect(values.phone).toBe("+61211234567");
        expect((national.element as HTMLInputElement).value).toBe("211234567");
    });

    it("keeps a country other than the default picked while the number is still empty", async () => {
        const { values, picker, national } = mountPhone();

        await picker.setValue("AU");
        await nextTick();

        expect((picker.element as HTMLSelectElement).value).toBe("AU");

        await national.setValue("211234567");

        expect(values.phone).toBe("+61211234567");
    });

    it("keeps the picked country when the number is cleared and typed again", async () => {
        const { values, picker, national } = mountPhone();

        await picker.setValue("AU");
        await national.setValue("211234567");
        await national.setValue("");
        await nextTick();

        expect((picker.element as HTMLSelectElement).value).toBe("AU");

        await national.setValue("299998888");

        expect(values.phone).toBe("+61299998888");
    });

    it("keeps a picked country whose dial code is shared once the number is typed", async () => {
        const { values, picker, national } = mountPhone();

        await picker.setValue("CA");
        await national.setValue("4165550100");
        await nextTick();

        expect(values.phone).toBe("+14165550100");
        expect((picker.element as HTMLSelectElement).value).toBe("CA");
    });

    it("shows the country of a value set from outside, over an earlier pick", async () => {
        const { values, picker } = mountPhone();

        await picker.setValue("AU");
        values.phone = "+15550100";
        await nextTick();

        expect((picker.element as HTMLSelectElement).value).toBe("US");
    });

    it("strips the punctuation a reader types, so the value is E.164 at every moment", async () => {
        const { values, picker, national } = mountPhone();

        await picker.setValue("NZ");
        await national.setValue("21 123-4567");

        expect(values.phone).toBe("+64211234567");
    });
});
