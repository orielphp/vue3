import { readFileSync } from "node:fs";
import path from "node:path";
import { type DOMWrapper, mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import type { OrielFormContext, OrielNode } from "@/index";
import { OrielNodeRenderer, orielFormKey } from "@/index";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

function makeContext(errors: Record<string, string> = {}) {
    const values: Record<string, unknown> = {};
    const context: OrielFormContext = {
        value: (name) => values[name],
        setValue: (name, value) => {
            values[name] = value;
        },
        errorFor: (name) => errors[name],
        errorsFor: (name) =>
            Object.entries(errors)
                .filter(([key, message]) => (key === name || key.startsWith(`${name}.`)) && message)
                .map(([, message]) => message),
        setErrors: () => {},
        errorKeysFor: (name) => Object.keys(errors).filter((key) => key === name || key.startsWith(`${name}.`)),
        validate: () => {},
        blurred: () => {},
        clearErrors: () => {},
        validateOnly: () => {},
    };

    return context;
}

const group = (props: Record<string, unknown> = {}, slots?: Record<string, OrielNode[]>): OrielNode => ({
    type: "fused-group",
    props: { label: "Location", ...props },
    ...(slots ? { slots } : {}),
    children: [
        { type: "text-input", key: "city", props: { name: "city", label: "City", placeholder: "City" } },
        { type: "text-input", key: "zip", props: { name: "zip", label: "ZIP", placeholder: "ZIP" } },
    ],
});

function render(node: OrielNode, errors: Record<string, string> = {}) {
    return mount(OrielNodeRenderer, { props: { node }, global: { provide: { [orielFormKey]: makeContext(errors) } } });
}

describe("a fused group", () => {
    it("is one named group, with one visible label and each member named by a hidden one", () => {
        const wrapper = render(group());
        const region = wrapper.find('[data-slot="fused-group"]');
        const heading = wrapper.find(`[id="${region.attributes("aria-labelledby")}"]`);

        expect(region.exists()).toBe(true);
        expect(heading.text()).toBe("Location");
        expect(heading.classes()).not.toContain("sr-only");

        const names = wrapper.findAll("input").map((input) => wrapper.find(`label[for="${input.attributes("id")}"]`));

        expect(names.map((label) => label.text())).toEqual(["City", "ZIP"]);
        expect(names.every((label) => label.classes().includes("sr-only"))).toBe(true);
    });

    it("draws the members frameless: no second label row, helper or error of their own", () => {
        const wrapper = render(group(), { zip: "The zip is invalid." });

        expect(wrapper.findAll('[data-slot="field"]')).toHaveLength(1);
        expect(wrapper.findAll('[data-slot="field-error"]')).toHaveLength(1);
        expect(wrapper.findAll('[data-slot="field-label-row"]').filter((row) => !row.find(".sr-only").exists())).toHaveLength(1);
    });

    it("shows the failing member's error once, under the group, and marks the group and that member invalid", () => {
        const wrapper = render(group(), { zip: "The zip is invalid." });
        const region = wrapper.find('[data-slot="fused-group"]');
        const error = wrapper.find('[data-slot="field-error"]');
        const [city, zip] = wrapper.findAll("input") as [DOMWrapper<HTMLInputElement>, DOMWrapper<HTMLInputElement>];

        expect(error.text()).toBe("The zip is invalid.");
        expect(region.attributes("aria-invalid")).toBe("true");
        expect(region.attributes("aria-describedby")).toBe(error.attributes("id"));
        expect(zip.attributes("aria-invalid")).toBe("true");
        expect(zip.attributes("aria-describedby")).toBe(error.attributes("id"));
        expect(city.attributes("aria-invalid")).toBeUndefined();
    });

    it("points only the shown member at the shown message, never a valid sibling or an unshown failure", () => {
        const wrapper = render(group(), { zip: "The zip is invalid." });
        const [city, zip] = wrapper.findAll("input") as [DOMWrapper<HTMLInputElement>, DOMWrapper<HTMLInputElement>];

        expect(zip.attributes("aria-describedby")).toBe(wrapper.find('[data-slot="field-error"]').attributes("id"));
        expect(city.attributes("aria-describedby")).toBeUndefined();

        const both = render(group(), { city: "City is required.", zip: "The zip is invalid." });
        const [first, second] = both.findAll("input") as [DOMWrapper<HTMLInputElement>, DOMWrapper<HTMLInputElement>];

        expect(first.attributes("aria-describedby")).toBe(both.find('[data-slot="field-error"]').attributes("id"));
        expect(second.attributes("aria-describedby")).toBeUndefined();
    });

    it("keeps the group's focus indicator per control and the button rule off the select's own buttons", () => {
        const css = readFileSync(path.resolve(import.meta.dirname, "../styles/oriel.css"), "utf8");
        const rule = css.slice(css.indexOf(".oriel-fused-group"));

        expect(rule).toContain('[data-slot="button"][aria-haspopup]');
        expect(rule).not.toMatch(/\[data-slot="button"\]\s*,/);
        expect(rule).toContain(":focus-visible");
    });

    it("shows the first failing member in document order and only its first message", () => {
        const wrapper = render(group(), { city: "City is required.", zip: "The zip is invalid." });

        expect(wrapper.find('[data-slot="field-error"]').text()).toBe("City is required.");
        expect(wrapper.text()).not.toContain("The zip is invalid.");
        expect(wrapper.findAll("input").map((input) => input.attributes("aria-invalid"))).toEqual(["true", "true"]);
    });

    it("shows only the first message of the failing member, as v5 shows the first", () => {
        const wrapper = render(group(), { "zip": "The zip is invalid.", "zip.1": "The zip must be five digits." });

        expect(wrapper.find('[data-slot="field-error"]').text()).toBe("The zip is invalid.");
        expect(wrapper.text()).not.toContain("five digits");
    });

    it("is not invalid, and draws no error, while every member is valid", () => {
        const wrapper = render(group());

        expect(wrapper.find('[data-slot="fused-group"]').attributes("aria-invalid")).toBeUndefined();
        expect(wrapper.find('[data-slot="fused-group"]').attributes("aria-describedby")).toBeUndefined();
        expect(wrapper.find('[data-slot="field-error"]').exists()).toBe(false);
    });

    it("leaves a field outside a group framed, as the positive control for the frameless draw", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: { type: "text-input", props: { name: "zip", label: "ZIP" } } },
            global: { provide: { [orielFormKey]: makeContext({ zip: "The zip is invalid." }) } },
        });

        expect(wrapper.find("label").classes()).not.toContain("sr-only");
        expect(wrapper.find('[data-slot="field-error"]').text()).toBe("The zip is invalid.");
    });

    it("keeps a hidden group label as its accessible name", () => {
        const wrapper = render(group({ hiddenLabel: true }));
        const heading = wrapper.find(`[id="${wrapper.find('[data-slot="fused-group"]').attributes("aria-labelledby")}"]`);

        expect(heading.text()).toBe("Location");
        expect(heading.classes()).toContain("sr-only");
    });

    it("marks the group required through its label", () => {
        expect(render(group({ required: true })).text()).toContain("*");
        expect(render(group()).text()).not.toContain("*");
    });

    it("lays the members out on the group's grid, one column by default", () => {
        const stacked = render(group()).find('[data-slot="fused-grid"]').classes();

        expect(stacked).toContain("grid-cols-1");
        expect(stacked.filter((name) => name.includes(":grid-cols"))).toEqual([]);
        expect(render(group({ columns: { md: 2 } })).find('[data-slot="fused-grid"]').classes().join(" ")).toContain("md:grid-cols-2");
    });

    it("carries the wrapper's raw attributes and the label positions", () => {
        const text: OrielNode = { type: "text", key: "after", props: { content: "After the label" } };
        const wrapper = render(group({ extraFieldWrapperAttributes: { "data-probe": "stay" } }, { "after-label": [text] }));

        expect(wrapper.find('[data-slot="field"]').attributes("data-probe")).toBe("stay");
        expect(wrapper.find('[data-slot="field-label-row"]').text()).toContain("After the label");
    });

    it("puts the label beside the group with inlineLabel", () => {
        const wrapper = render(group({ inlineLabel: true }));

        expect(wrapper.find('[data-slot="field-label-col"]').text()).toContain("Location");
        expect(wrapper.find('[data-slot="field-content-col"]').find('[data-slot="fused-group"]').exists()).toBe(true);
    });
});
