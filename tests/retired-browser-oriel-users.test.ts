import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ get: vi.fn(), visit: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({
    router: { get: hoisted.get, visit: hoisted.visit },
}));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { Select, SelectItem } from "@/components/ui/select";
import { installConsoleGuard } from "./console-guard";

// Lower homes for properties the playground's OrielUsersTest browser file proved in Chromium.

installConsoleGuard();

function tableNode(props: Record<string, unknown>): OrielNode {
    return {
        type: "table",
        props: {
            id: "users",
            columns: [{ key: "name", label: "Name" }],
            rows: [{ _key: "1", name: "Ada" }],
            pagination: {
                page: 1,
                perPage: 10,
                total: 1,
                lastPage: 1,
                pageOptions: [10, 25, 100],
            },
            ...props,
        },
    } as OrielNode;
}

function mountTable(props: Record<string, unknown> = {}) {
    return mount(OrielNodeRenderer, {
        attachTo: document.body,
        props: { node: tableNode(props) },
    });
}

function lastVisitUrl(): string {
    const calls = hoisted.get.mock.calls;

    return decodeURIComponent(calls[calls.length - 1]![0] as string);
}

// The ternary's three choices, worded as the users page words them.
const VERIFIED = {
    name: "verified",
    label: "Verified",
    type: "ternary",
    placeholder: "All users",
    trueLabel: "Verified users",
    falseLabel: "Not verified users",
};

// Opens the select and picks the item the reader sees by its text, so the value the visible
// option carries is what reaches the URL.
async function pickOption(wrapper: ReturnType<typeof mountTable>, text: string): Promise<void> {
    const select = wrapper.findComponent(Select);
    select.vm.$emit("update:open", true);
    await flushPromises();
    const item = select.findAllComponents(SelectItem).find((candidate) => candidate.text() === text);
    expect(item).toBeDefined();
    select.vm.$emit("update:modelValue", item!.props("value"));
    await flushPromises();
}

function apply(): void {
    document.body.querySelector<HTMLElement>('[data-slot="table-filters-apply"]')!.click();
}

beforeEach(() => {
    hoisted.get.mockReset();
    hoisted.visit.mockReset();
    window.history.replaceState({}, "", "/oriel-users");
});

afterEach(() => {
    document.body.innerHTML = "";
});

describe("users filters", () => {
    it("applies a toggle() base filter's activation token from its switch", async () => {
        const wrapper = mountTable({
            filters: [{ name: "recent", label: "Recent signups", type: "base", toggle: true }],
        });
        await wrapper.find('[data-slot="table-filters-trigger"]').trigger("click");

        document.body.querySelector<HTMLElement>('[data-slot="table-filter-toggle"]')!.click();
        await flushPromises();
        expect(hoisted.get).not.toHaveBeenCalled();

        apply();

        expect(hoisted.get).toHaveBeenCalledTimes(1);
        expect(lastVisitUrl()).toContain("filter[recent][isActive]=1");
        expect(lastVisitUrl()).toContain("page=1");
    });

    it.each([
        ["Verified users", "filter[verified][value]=1"],
        ["Not verified users", "filter[verified][value]=0"],
    ])("writes the ternary's %s verdict on Apply", async (choice, expected) => {
        const wrapper = mountTable({ filters: [VERIFIED] });
        await wrapper.find('[data-slot="table-filters-trigger"]').trigger("click");

        await pickOption(wrapper, choice);
        apply();

        expect(lastVisitUrl()).toContain(expected);
    });

    it("drops the ternary from the URL when it returns to its any option", async () => {
        window.history.replaceState({}, "", "/oriel-users?filter%5Bverified%5D%5Bvalue%5D=0");
        const wrapper = mountTable({
            filters: [{ ...VERIFIED, value: { value: "0" } }],
        });
        await wrapper.find('[data-slot="table-filters-trigger"]').trigger("click");

        const select = wrapper.findComponent(Select);
        expect(select.props("modelValue")).toBe("0");

        await pickOption(wrapper, "All users");
        apply();

        expect(lastVisitUrl()).not.toContain("filter[verified]");
        expect(lastVisitUrl()).toContain("page=1");
    });
});

describe("users pagination", () => {
    it("lists every page size the wire offers once the rows-per-page select opens", async () => {
        const wrapper = mountTable({ translations: { perPage: "Rows per page" } });
        const trigger = wrapper.find('[aria-label="Rows per page"]');

        await trigger.trigger("pointerdown", {
            button: 0,
            ctrlKey: false,
            pointerType: "mouse",
        });
        await flushPromises();

        const options = Array.from(document.body.querySelectorAll('[role="option"]')).map((option) => option.textContent?.trim());
        expect(options).toEqual(["10", "25", "100"]);
    });
});

describe("users bulk confirmation", () => {
    it("closes the bulk confirm on cancel without firing the action", async () => {
        const wrapper = mountTable({
            rows: [
                { _key: "1", name: "Ada" },
                { _key: "2", name: "Grace" },
            ],
            toolbarActions: [
                {
                    type: "bulk-action",
                    props: {
                        label: "Deactivate selected",
                        action: "/oriel-users/bulk-deactivate",
                        confirm: true,
                        modal: {
                            heading: "Deactivate?",
                            description: "Deactivate :count users?",
                            submitLabel: "Deactivate",
                            cancelLabel: "Keep",
                        },
                    },
                },
            ],
            translations: {
                selectedCount: ":count selected",
                selectPage: "Select all on this page",
            },
        });

        await wrapper.find('[data-slot="table-select-page"]').trigger("click");
        await wrapper.find('[data-slot="table-bulk-actions"]').trigger("click");
        await flushPromises();
        Array.from(document.body.querySelectorAll<HTMLElement>('[data-slot="dropdown-menu-item"]'))
            .find((item) => item.textContent?.trim() === "Deactivate selected")!
            .click();
        await flushPromises();
        expect(document.body.querySelector('[data-slot="alert-dialog-content"]')?.textContent).toContain("Deactivate 2 users?");

        document.body.querySelector<HTMLElement>('[data-slot="alert-dialog-cancel"]')!.click();
        await flushPromises();

        expect(document.body.querySelector('[data-slot="alert-dialog-content"]')).toBeNull();
        expect(hoisted.visit).not.toHaveBeenCalled();
        expect(wrapper.find('[data-slot="table-selection-count"]').text()).toBe("2 selected");
    });
});
