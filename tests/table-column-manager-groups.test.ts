import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import OrielTable from "@/components/OrielTable.vue";
import OrielColumnManager from "@/components/table/OrielColumnManager.vue";
import type { TableTr } from "@/lib/tableTranslations";

// The column manager's nested list: a group is one entry with its toggleable members beneath it,
// and its checkbox moves every one of them at once, v5's toggleGroup() with its mixed state. Both
// surfaces portal to the body, so they are mounted attached and read from the document.
const tr: TableTr = (_key, fallback) => fallback;
const attached: { unmount: () => void }[] = [];

afterEach(() => {
    attached.splice(0).forEach((wrapper) => wrapper.unmount());
});

const COLUMNS = [
    { key: "name", label: "Name" },
    { key: "status", label: "Status" },
    { key: "due", label: "Due" },
    { key: "budget", label: "Budget" },
    { key: "code", label: "Code" },
];

async function open(options: { hidden?: string[]; pinned?: number; layout?: string; deferred?: boolean } = {}) {
    const hidden = ref(new Set(options.hidden ?? []));
    const toggled: string[] = [];
    const wrapper = mount(OrielColumnManager, {
        attachTo: document.body,
        props: {
            columns: COLUMNS,
            groups: [
                { label: "Schedule", keys: ["status", "due"], pinned: 0 },
                { label: "Money", keys: ["budget", "code"], pinned: options.pinned ?? 0 },
            ],
            isHidden: (key: string) => hidden.value.has(key),
            toggle: (key: string) => {
                toggled.push(key);
                const next = new Set(hidden.value);
                next.has(key) ? next.delete(key) : next.add(key);
                hidden.value = next;
            },
            reset: () => {},
            tr,
            chrome: { ...(options.layout ? { layout: options.layout } : {}), ...(options.deferred === false ? { deferred: false } : {}) },
        },
    });

    attached.push(wrapper);

    const trigger = wrapper.find('[data-slot="table-column-manager-trigger"]');
    await trigger.trigger("pointerdown", { button: 0 });
    await trigger.trigger("click");
    await vi.waitFor(() => expect(surface().querySelector('[data-slot="table-column-toggle"]')).not.toBeNull());

    return { wrapper, toggled };
}

const surface = () => document.querySelector('[data-slot="table-column-manager"]')!;
const group = (label: string) => [...surface().querySelectorAll<HTMLElement>('[data-slot="table-column-group-toggle"]')].find((node) => node.textContent?.includes(label))!;
const control = (node: HTMLElement) => (node.matches("[aria-checked]") ? node : node.querySelector<HTMLElement>("[aria-checked]")!);
const checked = (node: HTMLElement) => control(node).getAttribute("aria-checked");
const member = (key: string) => surface().querySelector<HTMLElement>(`[data-slot="table-column-toggle"][data-column-key="${key}"]`)!;
const click = async (node: HTMLElement) => {
    control(node).click();
    await flushPromises();
};
const apply = async () => {
    surface().querySelector<HTMLElement>('[data-slot="table-column-manager-apply"]')?.click();
    await flushPromises();
};

describe.each([["dropdown", undefined], ["modal", "modal"]])("the nested list in the %s", (_name, layout) => {
    it("nests each group's members beneath its heading and leaves an ungrouped column on its own", async () => {
        await open({ layout });

        const groups = [...surface().querySelectorAll('[data-slot="table-column-group"]')];

        expect(groups.map((node) => [...node.querySelectorAll('[data-slot="table-column-toggle"]')].map((item) => item.getAttribute("data-column-key")))).toEqual([
            ["status", "due"],
            ["budget", "code"],
        ]);
        expect(member("name").closest('[data-slot="table-column-group"]')).toBeNull();
    });

    it("labels the group's region by name, with no reference to an element that is not there", async () => {
        await open({ layout });

        const region = surface().querySelector('[data-slot="table-column-group"]')!;

        expect([region.getAttribute("role"), region.getAttribute("aria-label"), region.hasAttribute("aria-labelledby")]).toEqual(["group", "Schedule", false]);
    });

    it("names the group's checkbox for the group and each member's for the member", async () => {
        await open({ layout });

        expect(control(group("Schedule")).getAttribute("aria-label")).toBe("Toggle Schedule");
        expect(control(member("due")).getAttribute("aria-label")).toBe("Toggle Due");
    });

    it("reads all, none and mixed from the members, and says mixed to assistive technology", async () => {
        await open({ layout, hidden: ["budget", "code", "due"], deferred: false });

        expect(checked(group("Money"))).toBe("false");
        expect(checked(group("Schedule"))).toBe("mixed");
        expect(group("Schedule").querySelector("svg")).not.toBeNull();

        // POSITIVE CONTROL: the same group reads true with every member on.
        attached.splice(0).forEach((wrapper) => wrapper.unmount());
        await open({ layout, hidden: [], deferred: false });

        expect(checked(group("Schedule"))).toBe("true");
    });

    it("turns an off group fully on, an on group fully off and a mixed group fully on", async () => {
        const { toggled } = await open({ layout, hidden: ["status", "due", "code"], deferred: false });

        await click(group("Schedule"));
        expect([toggled.slice().sort(), checked(group("Schedule"))]).toEqual([["due", "status"], "true"]);

        await click(group("Schedule"));
        expect(checked(group("Schedule"))).toBe("false");
        expect(checked(member("status"))).toBe("false");

        await click(group("Money"));
        expect([checked(group("Money")), checked(member("budget")), checked(member("code"))]).toEqual(["true", "true", "true"]);
    });

    it("toggles only the members that differ when a mixed group turns fully on", async () => {
        const { toggled } = await open({ layout, hidden: ["due"], deferred: false });

        await click(group("Schedule"));

        expect(toggled).toEqual(["due"]);
        expect([checked(member("status")), checked(member("due"))]).toEqual(["true", "true"]);
    });

    it("does not move a column the group does not hold", async () => {
        const { toggled } = await open({ layout, deferred: false });

        await click(group("Schedule"));

        expect(toggled.every((key) => key === "status" || key === "due")).toBe(true);
        expect(checked(member("budget"))).toBe("true");
    });

    it("reads a group whose every toggleable member is off as mixed while a member that cannot be toggled keeps it drawn", async () => {
        await open({ layout, hidden: ["budget", "code"], pinned: 1, deferred: false });

        expect(checked(group("Money"))).toBe("mixed");

        await click(group("Money"));

        expect([checked(group("Money")), checked(member("budget")), checked(member("code"))]).toEqual(["true", "true", "true"]);
    });

    it("stages the whole group behind Apply and toggles nothing before it", async () => {
        const { toggled } = await open({ layout });

        await click(group("Schedule"));

        expect(toggled).toEqual([]);
        expect([checked(group("Schedule")), checked(member("status")), checked(member("due"))]).toEqual(["false", "false", "false"]);

        await apply();

        expect(toggled.slice().sort()).toEqual(["due", "status"]);
    });
});

describe("a manager with no groups", () => {
    it("draws the flat list it always drew", async () => {
        const wrapper = mount(OrielColumnManager, {
            attachTo: document.body,
            props: { columns: COLUMNS, isHidden: () => false, toggle: () => {}, reset: () => {}, tr },
        });

        attached.push(wrapper);

        const trigger = wrapper.find('[data-slot="table-column-manager-trigger"]');
        await trigger.trigger("pointerdown", { button: 0 });
        await trigger.trigger("click");
        await vi.waitFor(() => expect(surface().querySelector('[data-slot="table-column-toggle"]')).not.toBeNull());

        expect(surface().querySelectorAll('[data-slot="table-column-toggle"]')).toHaveLength(5);
        expect(surface().querySelector('[data-slot="table-column-group"]')).toBeNull();
    });
});

describe("the manager as a table feeds it", () => {
    it("counts a member that cannot be toggled, so a group with every toggleable member off still reads mixed", async () => {
        const wrapper = mount(OrielTable, {
            attachTo: document.body,
            props: {
                id: "orders",
                columns: [
                    { key: "customer", label: "Customer" },
                    { key: "net", label: "Net", toggleable: true, toggledHiddenByDefault: true },
                    { key: "tax", label: "Tax" },
                ],
                columnGroups: [{ label: "Amounts", columns: ["net", "tax"] }],
                rows: [{ _key: "1", customer: "Ada", net: 1, tax: 2 }],
                pagination: { page: 1, perPage: 10, total: 1, lastPage: 1, pageOptions: [10] },
            },
        });

        attached.push(wrapper);

        const trigger = wrapper.find('[data-slot="table-column-manager-trigger"]');
        await trigger.trigger("pointerdown", { button: 0 });
        await trigger.trigger("click");
        await vi.waitFor(() => expect(surface().querySelector('[data-slot="table-column-toggle"]')).not.toBeNull());

        expect(checked(group("Amounts"))).toBe("mixed");
        // Only the toggleable member is listed, and it is off.
        expect([...surface().querySelectorAll('[data-slot="table-column-toggle"]')].map((node) => `${node.getAttribute("data-column-key")}:${checked(node as HTMLElement)}`)).toEqual(["net:false"]);
    });

    it("reveals a hidden-by-default column once it is picked in the drawn manager and applied", async () => {
        const wrapper = mount(OrielTable, {
            attachTo: document.body,
            props: {
                id: "users",
                columns: [
                    { key: "name", label: "Name" },
                    { key: "subscribed", label: "Subscribed", toggleable: true, toggledHiddenByDefault: true },
                ],
                rows: [{ _key: "1", name: "Ada", subscribed: true }],
                pagination: { page: 1, perPage: 10, total: 1, lastPage: 1, pageOptions: [10] },
            },
        });

        attached.push(wrapper);
        const header = () => wrapper.find('th[data-oriel-col-key="subscribed"]');

        expect(header().exists()).toBe(false);

        const trigger = wrapper.find('[data-slot="table-column-manager-trigger"]');
        await trigger.trigger("pointerdown", { button: 0 });
        await trigger.trigger("click");
        await vi.waitFor(() => expect(surface().querySelector('[data-slot="table-column-toggle"]')).not.toBeNull());
        await click(member("subscribed"));

        // Staged behind Apply, so the header has not moved yet.
        expect(header().exists()).toBe(false);

        await apply();

        expect(header().text()).toBe("Subscribed");
    });
});
