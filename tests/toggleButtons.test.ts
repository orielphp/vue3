import { mount } from "@vue/test-utils";
import { reactive } from "vue";
import { describe, expect, it } from "vitest";
import type { OrielFormContext } from "@/index";
import { orielFormKey } from "@/index";
import OrielToggleButtons from "@/components/OrielToggleButtons.vue";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

// The lightweight OrielFormContext stub the other adapter suites use, duplicated locally by
// convention. Every assertion reads the model value the field would submit rather than DOM
// checked-ness.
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
    return { global: { provide: { [orielFormKey]: context } } };
}

const options = [
    { value: "draft", label: "Draft" },
    { value: "reviewing", label: "In review" },
    { value: "published", label: "Published" },
];

describe("the control it actually renders", () => {
    // The whole reason this field is not built on shadcn-vue's toggle-group.
    // A single-select is a radiogroup over real radios; a toggle group would be
    // role="group" over aria-pressed buttons, which announces a mutually
    // exclusive choice as a row of independent toggles.
    it("is a radiogroup over native radios when single", () => {
        const { context } = makeContext();
        const wrapper = mount(OrielToggleButtons, { props: { name: "status", label: "Status", options }, ...withForm(context) });

        expect(wrapper.get('[data-slot="toggle-buttons"]').attributes("role")).toBe("radiogroup");

        const inputs = wrapper.findAll("input");
        expect(inputs).toHaveLength(3);
        expect(inputs.every((input) => input.attributes("type") === "radio")).toBe(true);
        // One shared name is what makes the browser treat them as one group.
        expect(new Set(inputs.map((input) => input.attributes("name"))).size).toBe(1);
    });

    // The positive control for the assertion above: the role and the input type
    // both move under multiple(), so "radiogroup" is the single case working
    // rather than a constant.
    it("is a plain group over native checkboxes when multiple", () => {
        const { context } = makeContext();
        const wrapper = mount(OrielToggleButtons, { props: { name: "channels", label: "Channels", options, multiple: true }, ...withForm(context) });

        expect(wrapper.get('[data-slot="toggle-buttons"]').attributes("role")).toBe("group");

        const inputs = wrapper.findAll("input");
        expect(inputs.every((input) => input.attributes("type") === "checkbox")).toBe(true);
        // Independent choices, so no shared name.
        expect(inputs.every((input) => input.attributes("name") === undefined)).toBe(true);
    });

    it("keeps the hidden input focusable rather than removing it from the tab order", () => {
        const { context } = makeContext();
        const wrapper = mount(OrielToggleButtons, { props: { name: "status", options }, ...withForm(context) });

        const input = wrapper.get("input");
        expect(input.classes()).toContain("sr-only");
        expect(input.attributes("tabindex")).toBeUndefined();
        expect(input.attributes("hidden")).toBeUndefined();
    });

    it("names the group against the frame's own visible label", () => {
        const { context } = makeContext();
        const wrapper = mount(OrielToggleButtons, { props: { name: "status", label: "Status", options }, ...withForm(context) });

        const labelledBy = wrapper.get('[data-slot="toggle-buttons"]').attributes("aria-labelledby");
        expect(labelledBy).toBeDefined();
        expect(wrapper.find(`#${labelledBy}`).text()).toContain("Status");
    });
});

describe("what it writes", () => {
    it("replaces the value on a single select", async () => {
        const { context, values } = makeContext({ status: "draft" });
        const wrapper = mount(OrielToggleButtons, { props: { name: "status", options }, ...withForm(context) });

        await wrapper.findAll("input")[2]!.setValue(true);

        expect(values.status).toBe("published");
    });

    it("appends and removes on a multiple select", async () => {
        const { context, values } = makeContext({ channels: ["draft"] });
        const wrapper = mount(OrielToggleButtons, { props: { name: "channels", options, multiple: true }, ...withForm(context) });

        await wrapper.findAll("input")[1]!.setValue(true);
        expect(values.channels).toEqual(["draft", "reviewing"]);

        await wrapper.findAll("input")[0]!.setValue(false);
        expect(values.channels).toEqual(["reviewing"]);
    });
});

describe("the per-option chrome", () => {
    // The colour is what SELECTION looks like. Painting every option in its own
    // colour would say nothing about which one is chosen, so an unselected
    // option is an outline button whatever colour it declares.
    it("paints a colour on the selected option only", () => {
        const { context } = makeContext({ status: "published" });
        const wrapper = mount(OrielToggleButtons, {
            props: { name: "status", options, colors: { reviewing: "warning", published: "success" } },
            ...withForm(context),
        });

        expect(wrapper.get('[data-oriel-toggle-button="published"]').classes()).toContain("bg-success");
        expect(wrapper.get('[data-oriel-toggle-button="reviewing"]').classes()).not.toContain("bg-warning");
    });

    it("draws an icon from the registry and leaves an option without one bare", () => {
        const { context } = makeContext();
        const wrapper = mount(OrielToggleButtons, { props: { name: "status", options, icons: { published: "circle-check" } }, ...withForm(context) });

        expect(wrapper.get('[data-oriel-toggle-button="published"]').find("svg").exists()).toBe(true);
        expect(wrapper.get('[data-oriel-toggle-button="draft"]').find("svg").exists()).toBe(false);
    });

    // hiddenButtonLabels is a visual suppression, not a removal: the word still names the button,
    // v5's own treatment.
    it("keeps the word as the accessible name when the visible label is hidden", () => {
        const { context } = makeContext();
        const wrapper = mount(OrielToggleButtons, {
            props: { name: "status", options, icons: { published: "circle-check" }, hiddenButtonLabels: true },
            ...withForm(context),
        });

        const button = wrapper.get('[data-oriel-toggle-button="published"]');
        expect(button.text()).toBe("");
        expect(button.attributes("aria-label")).toBe("Published");
    });

    // As in v5, and not cosmetic: a disabled element cannot show a tooltip, so disabling one that
    // carries an explanation would make it unreachable.
    it("leaves a disabled option's control enabled when it carries a tooltip", () => {
        const { context } = makeContext();
        const wrapper = mount(OrielToggleButtons, {
            props: { name: "status", options, disabled: true, tooltips: { reviewing: "Someone is reading it." } },
            ...withForm(context),
        });

        const inputs = wrapper.findAll("input");
        expect(inputs[1]!.attributes("disabled")).toBeUndefined();
        expect(inputs[1]!.attributes("aria-disabled")).toBe("true");
        // The positive control: an option with no tooltip IS disabled, so the
        // exemption is the tooltip doing it rather than disabled() failing.
        expect(inputs[0]!.attributes("disabled")).toBeDefined();
    });
});

describe("the layout forks", () => {
    it("lays out as a grid, an inline row, or one joined bar", () => {
        const { context } = makeContext();
        const grid = mount(OrielToggleButtons, { props: { name: "a", options, columns: 3 }, ...withForm(context) });
        const inline = mount(OrielToggleButtons, { props: { name: "b", options, inline: true }, ...withForm(context) });
        const grouped = mount(OrielToggleButtons, { props: { name: "c", options, grouped: true }, ...withForm(context) });

        // v5's default flows down each column; only "row" lays a grid across.
        expect(grid.get('[data-slot="toggle-buttons"]').attributes("style")).toContain("column-count: 3");
        expect(grid.get('[data-slot="toggle-buttons"]').classes()).toContain("block");
        expect(inline.get('[data-slot="toggle-buttons"]').classes()).toContain("flex-wrap");
        expect(inline.get('[data-slot="toggle-buttons"]').attributes("style")).toBeUndefined();
        // Joined: the inner corners square off so the row reads as one bar.
        expect(grouped.get('[data-slot="toggle-buttons"]').classes().join(" ")).toContain("rounded-none");
    });
});

describe("gridDirection, fullWidth and size", () => {
    it("lays a grid across under row, and never forks the inline row or the joined bar", () => {
        const { context } = makeContext();
        const row = mount(OrielToggleButtons, { props: { name: "a", options, columns: 3, gridDirection: "row" }, ...withForm(context) });
        const single = mount(OrielToggleButtons, { props: { name: "b", options, columns: 1 }, ...withForm(context) });
        const inline = mount(OrielToggleButtons, { props: { name: "c", options, columns: 3, inline: true }, ...withForm(context) });
        const grouped = mount(OrielToggleButtons, { props: { name: "d", options, columns: 3, grouped: true }, ...withForm(context) });

        expect(row.get('[data-slot="toggle-buttons"]').attributes("style")).toContain("repeat(3, minmax(0, 1fr))");
        expect(row.get('[data-slot="toggle-buttons"]').classes()).toContain("grid");
        // One column has nothing to flow, so it stays the plain grid.
        expect(single.get('[data-slot="toggle-buttons"]').classes()).toContain("grid");
        expect(inline.get('[data-slot="toggle-buttons"]').attributes("style")).toBeUndefined();
        expect(grouped.get('[data-slot="toggle-buttons"]').attributes("style")).toBeUndefined();
    });

    it("hugs the word in the grid and fills the track only under fullWidth", () => {
        const { context } = makeContext();
        const hugging = mount(OrielToggleButtons, { props: { name: "a", options, columns: 3 }, ...withForm(context) });
        const filling = mount(OrielToggleButtons, { props: { name: "b", options, columns: 3, fullWidth: true }, ...withForm(context) });

        expect(hugging.get('[data-oriel-toggle-button="draft"]').classes()).toContain("max-w-full");
        expect(hugging.get('[data-oriel-toggle-button="draft"]').classes()).not.toContain("w-full");
        expect(filling.get('[data-oriel-toggle-button="draft"]').classes()).toContain("w-full");
    });

    it("stretches the joined bar and the inline row under fullWidth", () => {
        const { context } = makeContext();
        const bar = mount(OrielToggleButtons, { props: { name: "a", options, grouped: true, fullWidth: true }, ...withForm(context) });
        const narrowBar = mount(OrielToggleButtons, { props: { name: "b", options, grouped: true }, ...withForm(context) });
        const row = mount(OrielToggleButtons, { props: { name: "c", options, inline: true, fullWidth: true }, ...withForm(context) });

        expect(bar.get('[data-slot="toggle-buttons"]').classes()).toContain("w-full");
        expect(narrowBar.get('[data-slot="toggle-buttons"]').classes()).toContain("w-fit");
        expect(row.get('[data-oriel-toggle-button="draft"]').element.parentElement!.classList.contains("grow")).toBe(true);
    });

    it("sizes every button from the five-step vocabulary", () => {
        const { context } = makeContext({ a: "draft" });
        const heights = Object.fromEntries(
            (["xs", "sm", "md", "lg", "xl"] as const).map((size) => {
                const wrapper = mount(OrielToggleButtons, { props: { name: "a", options, size }, ...withForm(context) });
                const classes = wrapper.findAll("[data-oriel-toggle-button]").map((button) => button.classes().find((c) => /^h-\d+$/.test(c)));

                // Selected and unselected buttons share the size.
                expect(new Set(classes).size).toBe(1);

                return [size, classes[0]];
            }),
        );

        expect(heights).toEqual({ xs: "h-6", sm: "h-7", md: "h-8", lg: "h-9", xl: "h-10" });
    });
});
