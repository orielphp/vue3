import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import Sortable from "sortablejs";
import { nextTick } from "vue";

vi.mock("@inertiajs/vue3", () => ({
    useForm: () => ({
        processing: false,
        errors: {},
        transform: () => ({}),
        setValidationTimeout: () => ({}),
    }),
    usePage: () => ({ props: {} }),
    router: { visit: vi.fn(), get: vi.fn() },
}));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import OrielTagsInput from "@/components/OrielTagsInput.vue";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

// The playground profile's `deadline` field, as its page declares it.
const deadline: OrielNode = {
    type: "date-picker",
    props: {
        name: "deadline",
        label: "Deadline",
        native: false,
        closeOnDateSelection: true,
        defaultFocusedDate: "2026-03-04",
        disabledDates: ["2026-03-05", "2026-03-06"],
        firstDayOfWeek: 7,
        locale: "de-DE",
    },
};

async function openDeadline() {
    const wrapper = mount(OrielNodeRenderer, {
        props: { node: deadline },
        attachTo: document.body,
    });
    await nextTick();
    await wrapper.get("button").trigger("click");
    await nextTick();

    return wrapper;
}

const calendar = () => document.body.querySelector('[data-slot="calendar"]');

afterEach(() => {
    document.body.innerHTML = "";
});

describe("the tuned calendar", () => {
    it("opens on the focused month, Sunday first in German, with only the two blocked days blocked", async () => {
        const wrapper = await openDeadline();

        expect(calendar()?.textContent).toContain("März");
        expect(
            [...calendar()!.querySelectorAll("th")]
                .map((th) => th.textContent!.trim())
                .slice(0, 7)
                .join(""),
        ).toBe("SMDMDFS");
        expect(
            [...new Set([...calendar()!.querySelectorAll("[data-disabled]")].map((el) => el.textContent!.trim()).filter((t) => /^\d+$/.test(t)))]
                .sort()
                .join(","),
        ).toBe("5,6");

        wrapper.unmount();
    });

    it("closes on a day click and writes the day through", async () => {
        const wrapper = await openDeadline();

        const ten = [...calendar()!.querySelectorAll<HTMLElement>('[data-slot="calendar-cell-trigger"]')].find((el) => el.textContent!.trim() === "10");
        ten!.click();
        await flushPromises();

        expect(calendar()).toBeNull();
        expect(wrapper.get("button").text()).toContain("10");

        wrapper.unmount();
    });
});

describe("the month and year caption", () => {
    it("reaches a far-past date through the year dropdown and one day click", async () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: {
                    type: "date-picker",
                    props: {
                        name: "reminder",
                        label: "Reminder date",
                        native: false,
                        captionLayout: "month-and-year",
                        displayFormat: "d/m/Y",
                    },
                },
            },
            attachTo: document.body,
        });
        await nextTick();
        await wrapper.get("button").trigger("click");
        await nextTick();

        const year = calendar()!.querySelectorAll<HTMLSelectElement>('[data-slot="native-select"]')[1]!;
        year.value = "1990";
        year.dispatchEvent(new Event("change", { bubbles: true }));
        await flushPromises();

        const fifteen = [...calendar()!.querySelectorAll<HTMLElement>('[data-slot="calendar-cell-trigger"]')].find((el) => el.textContent!.trim() === "15");
        fifteen!.click();
        await flushPromises();

        expect(wrapper.get("button").text()).toMatch(/^15\/\d\d\/1990$/);

        wrapper.unmount();
    });
});

describe("a tag's own remove control", () => {
    it("removes exactly that tag", async () => {
        const wrapper = mount(OrielTagsInput, {
            props: {
                name: "skills",
                default: ["PHP", "Vue"],
                translations: { remove: "Remove :label" },
            },
        });

        await wrapper.get('[aria-label="Remove PHP"]').trigger("click");

        expect(wrapper.find('[aria-label="Remove PHP"]').exists()).toBe(false);
        expect(wrapper.find('[aria-label="Remove Vue"]').exists()).toBe(true);
    });
});

/** OrielProfileTest "binds the key-value drag to the rows container, and to nothing else". */
describe("the key-value drag binding", () => {
    async function keyValue(reorderable: boolean) {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: { type: "key-value", props: { name: reorderable ? "metadata" : "limits", label: reorderable ? "Metadata" : "Limits", reorderable } } },
            attachTo: document.body,
        });
        await nextTick();
        await wrapper.get('[data-slot="key-value-add"]').trigger("click");
        await flushPromises();

        return wrapper;
    }

    it("binds Sortable to the rows container of a reorderable field once it has a row, and not to the group around it", async () => {
        const wrapper = await keyValue(true);

        expect(wrapper.findAll("[data-oriel-kv-row]")).toHaveLength(1);
        expect(Sortable.get(wrapper.get('[data-slot="key-value-rows"]').element as HTMLElement)).toBeTruthy();
        expect(Sortable.get(wrapper.get('[data-slot="key-value"]').element as HTMLElement)).toBeFalsy();
    });

    it("binds nothing on the same field drawn without reorderable()", async () => {
        const wrapper = await keyValue(false);

        expect(wrapper.findAll("[data-oriel-kv-row]")).toHaveLength(1);
        expect(Sortable.get(wrapper.get('[data-slot="key-value-rows"]').element as HTMLElement)).toBeFalsy();
    });
});
