import { DOMWrapper, enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { nextTick } from "vue";

const hoisted = vi.hoisted(() => ({ get: vi.fn(), reload: vi.fn() }));

vi.mock("@inertiajs/vue3", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@inertiajs/vue3")>()),
    router: { get: hoisted.get, reload: hoisted.reload, on: () => () => undefined },
    usePage: () => ({ props: {} }),
}));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";
import { describeWithFixtures, loadFixture } from "./fixtures";

installConsoleGuard();
enableAutoUnmount(afterEach);

function filled(mutate: (table: Record<string, unknown>) => void = () => undefined): OrielNode {
    const node = loadFixture<OrielNode>("nodes/select-modal-table-filled.json");
    const table = (node.slots!["select-action"]![0]!.slots!["modal-content"]![0]!.props ?? {}) as Record<string, unknown>;

    mutate(table);

    return node;
}

function mountPicker(node: OrielNode) {
    return mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });
}

const modal = () => document.body.querySelector<HTMLElement>("[data-oriel-table-select-modal]");
const rowBox = (label: string) =>
    [...document.body.querySelectorAll<HTMLElement>("tbody tr")]
        .find((row) => row.textContent?.includes(label))
        ?.querySelector<HTMLElement>('[data-slot="table-select-row"]');

async function open(wrapper: ReturnType<typeof mountPicker>): Promise<void> {
    await wrapper.get("[data-oriel-table-select-trigger]").trigger("click");
    await flushPromises();
}

beforeEach(() => {
    hoisted.get.mockReset();
    hoisted.reload.mockReset();
    window.history.replaceState({}, "", "/tasks/1/edit?tab=details");
});

describeWithFixtures("the modal table select", () => {
    it("opens the action's slide-over around its table, with the value ticked", async () => {
        const wrapper = mountPicker(filled());

        expect(modal()).toBeNull();

        await open(wrapper);

        expect(modal()?.textContent).toContain("Project");
        expect(rowBox("Gemini")?.getAttribute("data-state")).toBe("checked");
        expect(rowBox("Apollo")?.getAttribute("data-state")).toBe("unchecked");
    });

    it("writes the picked row into the field with its label on Select, and keeps the value on Cancel", async () => {
        const wrapper = mountPicker(filled());

        await open(wrapper);
        rowBox("Apollo")!.click();
        await nextTick();
        document.body.querySelector<HTMLElement>("[data-oriel-table-select-submit]")!.click();
        await flushPromises();

        expect(wrapper.get("[data-oriel-table-select-value]").text()).toBe("Apollo");

        await open(wrapper);
        rowBox("Gemini")!.click();
        await nextTick();
        document.body.querySelector<HTMLElement>("[data-oriel-table-select-cancel]")!.click();
        await flushPromises();

        expect(wrapper.get("[data-oriel-table-select-value]").text()).toBe("Apollo");
    });

    it("clears the field when the ticked row is unticked and Select is pressed", async () => {
        const wrapper = mountPicker(filled());

        await open(wrapper);
        rowBox("Gemini")!.click();
        await nextTick();
        document.body.querySelector<HTMLElement>("[data-oriel-table-select-submit]")!.click();
        await flushPromises();

        expect(wrapper.find("[data-oriel-table-select-value]").exists()).toBe(false);
        expect(wrapper.get("[data-oriel-table-select-placeholder]").text()).toBe("No project");
    });

    it("visits with its own parameters, never the address bar or the history, and carries them between visits", async () => {
        const wrapper = mountPicker(filled((table) => {
            (table.columns as Array<Record<string, unknown>>)[0]!.sortable = true;
        }));

        await open(wrapper);
        document.body.querySelector<HTMLElement>('[data-slot="table-sort-column"]')!.click();
        await nextTick();

        const [firstUrl, , firstOptions] = hoisted.get.mock.calls[0]!;

        expect(firstUrl).toContain("tab=details");
        expect(decodeURIComponent(firstUrl as string)).toContain("project_id_table_select[sort]=name");
        expect(firstOptions).toMatchObject({ preserveUrl: true, replace: true });

        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

        try {
            await new DOMWrapper(document.body.querySelector<HTMLInputElement>('[data-slot="table-search"] input')!).setValue("gem");
            vi.advanceTimersByTime(400);
        } finally {
            vi.useRealTimers();
        }

        expect(hoisted.get.mock.calls).toHaveLength(2);

        const secondUrl = decodeURIComponent(hoisted.get.mock.calls[1]![0] as string);

        expect(secondUrl).toContain("project_id_table_select[sort]=name");
        expect(secondUrl).toContain("project_id_table_select[search]=gem");
        expect(window.location.search).toBe("?tab=details");
    });

    it("writes the address bar for a table outside a picker, the control for the options above", async () => {
        const table = filled().slots!["select-action"]![0]!.slots!["modal-content"]![0]!;
        (table.props!.columns as Array<Record<string, unknown>>)[0]!.sortable = true;

        const wrapper = mount(OrielNodeRenderer, { props: { node: table }, attachTo: document.body });
        await wrapper.get('[data-slot="table-sort-column"]').trigger("click");

        expect(hoisted.get.mock.calls[0]![2]).not.toHaveProperty("preserveUrl");
        expect(hoisted.get.mock.calls[0]![2]).not.toHaveProperty("replace");
    });

    it("draws no trigger while disabled, beside the enabled field that draws one", () => {
        const node = filled();
        const disabled = { ...node, props: { ...node.props, disabled: true } };

        expect(mountPicker(disabled).find("[data-oriel-table-select-trigger]").exists()).toBe(false);
        expect(mountPicker(filled()).find("[data-oriel-table-select-trigger]").exists()).toBe(true);
    });

    it("keeps its parameters across a close and reopen, as the table it redraws still shows them", async () => {
        const wrapper = mountPicker(filled((table) => {
            (table.columns as Array<Record<string, unknown>>)[0]!.sortable = true;
        }));

        await open(wrapper);
        document.body.querySelector<HTMLElement>('[data-slot="table-sort-column"]')!.click();
        await nextTick();
        document.body.querySelector<HTMLElement>("[data-oriel-table-select-cancel]")!.click();
        await flushPromises();
        await open(wrapper);

        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

        try {
            await new DOMWrapper(document.body.querySelector<HTMLInputElement>('[data-slot="table-search"] input')!).setValue("gem");
            vi.advanceTimersByTime(400);
        } finally {
            vi.useRealTimers();
        }

        const url = decodeURIComponent(hoisted.get.mock.calls.at(-1)![0] as string);

        expect(url).toContain("project_id_table_select[sort]=name");
        expect(url).toContain("project_id_table_select[search]=gem");
    });

    it("sends each of its parameters once when the address bar already carries them", async () => {
        window.history.replaceState({}, "", "/tasks/1/edit?project_id_table_select[sort]=name");
        const wrapper = mountPicker(filled((table) => {
            (table.columns as Array<Record<string, unknown>>)[0]!.sortable = true;
        }));

        await open(wrapper);

        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

        try {
            for (const term of ["g", "ge", "gem"]) {
                await new DOMWrapper(document.body.querySelector<HTMLInputElement>('[data-slot="table-search"] input')!).setValue(term);
                vi.advanceTimersByTime(400);
            }
        } finally {
            vi.useRealTimers();
        }

        expect(hoisted.get.mock.calls).toHaveLength(3);

        const url = new URL(hoisted.get.mock.calls.at(-1)![0] as string, "https://example.test");

        expect(url.searchParams.getAll("project_id_table_select[sort]")).toHaveLength(1);
    });

    it("forgets its parameters when the page redraws it for anything but its own visit, beside its own visit that keeps them", async () => {
        const node = filled((table) => {
            (table.columns as Array<Record<string, unknown>>)[0]!.sortable = true;
        });
        const wrapper = mountPicker(node);
        const search = async (term: string) => {
            vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

            try {
                await new DOMWrapper(document.body.querySelector<HTMLInputElement>('[data-slot="table-search"] input')!).setValue(term);
                vi.advanceTimersByTime(400);
            } finally {
                vi.useRealTimers();
            }

            return decodeURIComponent(hoisted.get.mock.calls.at(-1)![0] as string);
        };

        await open(wrapper);
        document.body.querySelector<HTMLElement>('[data-slot="table-sort-column"]')!.click();
        await nextTick();

        // Its own visit's response redraws it while the visit is in flight: kept.
        await wrapper.setProps({ node: JSON.parse(JSON.stringify(node)) });
        hoisted.get.mock.calls[0]![2].onFinish();
        expect(await search("a")).toContain("project_id_table_select[sort]=name");
        hoisted.get.mock.calls.at(-1)![2].onFinish();

        // Any other redraw: forgotten, as the server drew the table from the address bar.
        await wrapper.setProps({ node: JSON.parse(JSON.stringify(node)) });
        expect(await search("b")).not.toContain("project_id_table_select[sort]");
    });
});


describeWithFixtures("the multiple modal table select", () => {
    const multiple = () => loadFixture<OrielNode>("nodes/select-modal-table-multiple.json");
    const values = (wrapper: ReturnType<typeof mountPicker>) =>
        wrapper.findAll("[data-oriel-table-select-value] [data-slot=badge]").map((badge) => badge.text());

    it("draws every value as a badge, and a link trigger while filled, where a single one draws a pencil", () => {
        const wrapper = mountPicker(multiple());

        expect(values(wrapper)).toEqual(["Gemini", "Mercury"]);
        expect(wrapper.get("[data-oriel-table-select-trigger]").text()).toBe("Select");
        expect(mountPicker(filled()).get("[data-oriel-table-select-trigger]").text()).toBe("");
    });

    it("opens with every value ticked and writes the whole ticked set on Select", async () => {
        const wrapper = mountPicker(multiple());

        await open(wrapper);

        expect(rowBox("Gemini")?.getAttribute("data-state")).toBe("checked");
        expect(rowBox("Mercury")?.getAttribute("data-state")).toBe("checked");

        rowBox("Gemini")!.click();
        await nextTick();
        rowBox("Apollo")!.click();
        await nextTick();
        document.body.querySelector<HTMLElement>("[data-oriel-table-select-submit]")!.click();
        await flushPromises();

        expect(values(wrapper)).toEqual(["Mercury", "Apollo"]);
    });

    it("refuses a tick past maxItems(), as the table's own cap", async () => {
        const wrapper = mountPicker(multiple());

        await open(wrapper);
        rowBox("Apollo")!.click();
        await nextTick();
        document.body.querySelector<HTMLElement>("[data-oriel-table-select-submit]")!.click();
        await flushPromises();

        expect(values(wrapper)).toEqual(["Gemini", "Mercury"]);
    });

    it("offers no select-all-matching inside the picker, beside the same table outside it that does", async () => {
        // Uncapped, so the offer is one the table would make: two of three ticked.
        const uncapped = () => {
            const node = multiple();
            delete node.slots!["select-action"]![0]!.slots!["modal-content"]![0]!.props!.maxSelectableRecords;

            return node;
        };
        const wrapper = mountPicker(uncapped());

        await open(wrapper);

        expect(document.body.querySelector('[data-slot="table-selection-count"]')?.textContent).toContain("2");
        expect(document.body.querySelector('[data-slot="table-select-all-matching"]')).toBeNull();

        wrapper.unmount();

        const table = uncapped().slots!["select-action"]![0]!.slots!["modal-content"]![0]!;
        const outside = mount(OrielNodeRenderer, { props: { node: table }, attachTo: document.body });

        await outside.findAll('[data-slot="table-select-row"]')[1]!.trigger("click");
        await nextTick();

        expect(document.body.querySelector('[data-slot="table-select-all-matching"]')).not.toBeNull();
    });

    it("keeps the values it was given on Cancel", async () => {
        const wrapper = mountPicker(multiple());

        await open(wrapper);
        rowBox("Gemini")!.click();
        await nextTick();
        document.body.querySelector<HTMLElement>("[data-oriel-table-select-cancel]")!.click();
        await flushPromises();

        expect(values(wrapper)).toEqual(["Gemini", "Mercury"]);
    });
});
