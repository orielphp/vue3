import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { nextTick, reactive } from "vue";
import type { OrielFormContext, OrielNode } from "@/index";
import { OrielNodeRenderer, orielFormKey } from "@/index";
import { installConsoleGuard } from "./console-guard";

/**
 * The tab error behaviours and the section's open state, retired from the playground browser suite
 * (tests/Browser/OrielLayoutTest.php). The tree mirrors the profile form: Dates, Preferences,
 * Expertise, with the failing field in the third tab.
 */

installConsoleGuard();

const field = (name: string): OrielNode => ({
    type: "text-input",
    props: { name, label: name },
});

const profileTabs: OrielNode = {
    type: "tabs",
    props: { label: "Profile", translations: { hasErrors: "Contains errors" } },
    children: [
        {
            type: "tab",
            key: "dates",
            props: { label: "Dates" },
            children: [field("birthday")],
        },
        {
            type: "tab",
            key: "preferences",
            props: { label: "Preferences" },
            children: [field("theme")],
        },
        {
            type: "tab",
            key: "expertise",
            props: { label: "Expertise" },
            children: [field("skills")],
        },
    ],
};

/** A form context over a reactive error bag, as OrielForm provides one. */
function formContext(bag: Record<string, string>): OrielFormContext {
    return {
        value: () => undefined,
        setValue: () => {},
        errorFor: (name) => bag[name],
        errorsFor: (name) =>
            Object.entries(bag)
                .filter(([key]) => key === name || key.startsWith(`${name}.`))
                .map(([, message]) => message),
        setErrors: () => {},
        errorKeysFor: (name) => Object.keys(bag).filter((key) => key === name || key.startsWith(`${name}.`)),
        validate: () => {},
        clearErrors: () => {},
        validateOnly: () => {},
    };
}

function mountProfile() {
    const bag = reactive<Record<string, string>>({});
    const wrapper = mount(OrielNodeRenderer, {
        props: { node: profileTabs },
        global: { provide: { [orielFormKey as symbol]: formContext(bag) } },
    });
    const tab = (key: string) => wrapper.get(`[data-oriel-tab-trigger="${key}"]`);

    return { bag, wrapper, tab };
}

describe("a failed submit with the error in a hidden tab", () => {
    it("activates the erroring tab and marks it, with the marker stated as text", async () => {
        const { bag, wrapper, tab } = mountProfile();

        expect(tab("dates").attributes("aria-selected")).toBe("true");
        expect(wrapper.find("[data-oriel-tab-error]").exists()).toBe(false);

        bag["skills.0"] = "The skill may not be greater than 30 characters.";
        await nextTick();

        expect(tab("expertise").attributes("aria-selected")).toBe("true");
        expect(tab("expertise").find("[data-oriel-tab-error]").exists()).toBe(true);
        expect(tab("dates").find("[data-oriel-tab-error]").exists()).toBe(false);

        const describedBy = tab("expertise").attributes("aria-describedby")!;
        expect(wrapper.get(`#${CSS.escape(describedBy)}`).text()).toBe("Contains errors");
        expect(tab("dates").attributes("aria-describedby")).toBeUndefined();
    });

    it("leaves a manual switch alone afterwards, and keeps the mark", async () => {
        const { bag, tab } = mountProfile();

        bag["skills.0"] = "The skill may not be greater than 30 characters.";
        await nextTick();
        expect(tab("expertise").attributes("aria-selected")).toBe("true");

        await tab("dates").trigger("mousedown", { button: 0 });
        await nextTick();

        expect(tab("dates").attributes("aria-selected")).toBe("true");
        expect(tab("expertise").attributes("aria-selected")).toBe("false");
        expect(tab("expertise").find("[data-oriel-tab-error]").exists()).toBe(true);

        // A later change to the error bag that leaves the same tab failing, as a re-render after the
        // switch does, must not pull the reader back.
        bag.unrelated = "A key no field in these tabs draws.";
        await nextTick();

        expect(tab("dates").attributes("aria-selected")).toBe("true");
    });
});

describe("a collapsible section beside a table", () => {
    const page = (rows: Array<Record<string, unknown>>): OrielNode => ({
        type: "stack",
        children: [
            {
                type: "section",
                props: { heading: "About", collapsible: true, collapsed: true },
                children: [
                    {
                        type: "text",
                        props: { content: "all driven by the wire envelope" },
                    },
                ],
            },
            {
                type: "table",
                props: {
                    id: "users",
                    columns: [{ key: "name", label: "Name", sortable: true }],
                    rows,
                    pagination: {
                        page: 1,
                        perPage: 10,
                        total: rows.length,
                        lastPage: 1,
                        pageOptions: [10],
                    },
                },
            },
        ],
    });

    it("keeps its client-only open state when a partial reload swaps the envelope", async () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: page([
                    { _key: "1", name: "Ada" },
                    { _key: "2", name: "Bea" },
                ]),
            },
        });
        const trigger = () => wrapper.get("h2 button");
        const content = () => wrapper.get('[data-slot="card-content"]').element as HTMLElement;

        expect(trigger().attributes("aria-expanded")).toBe("false");
        await trigger().trigger("click");
        expect(trigger().attributes("aria-expanded")).toBe("true");

        // A sort answers with a new tree object holding reordered rows.
        await wrapper.setProps({
            node: page([
                { _key: "2", name: "Bea" },
                { _key: "1", name: "Ada" },
            ]),
        });

        expect(trigger().attributes("aria-expanded")).toBe("true");
        expect(content().style.display).not.toBe("none");
        expect(wrapper.text()).toContain("all driven by the wire envelope");
    });
});
