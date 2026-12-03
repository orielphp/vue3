import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ get: vi.fn(), visit: vi.fn() }));

// The client's behaviour is under test, so these assert the request rather than the DOM the server
// could produce either way. Applying a view is a router.get; saving and deleting one are
// router.visit.
vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get, visit: hoisted.visit } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";

const BASE = {
    id: "members",
    columns: [
        { key: "name", label: "Name", sortable: true, searchable: true },
        { key: "role", label: "Role", sortable: true, toggleable: true },
    ],
    rows: [{ _key: "1", name: "Ada Lovelace", role: "Admin" }],
    pagination: { page: 1, perPage: 10, total: 1, lastPage: 1, pageOptions: [10, 25, 50] },
};

const VIEWS = {
    items: [
        { key: "admins", label: "Admins first" },
        { key: "team", label: "Team wide", shared: true as const },
        { key: "mine", label: "My workspace", default: true as const, columns: { order: ["role", "name"], hidden: ["role"] } },
    ],
    save: { url: "/saved-views" },
    delete: { url: "/saved-views/{key}" },
};

function renderTable(props: Record<string, unknown>) {
    return mount(OrielNodeRenderer, { props: { node: { type: "table", props } as OrielNode } });
}

/**
 * The dropdown's content is portalled to the document body by reka, so `wrapper.find` cannot see
 * it. Mounting attached and querying the document reaches it; the pointerdown before the click is
 * what reka's trigger listens for.
 */
const attached: { unmount: () => void }[] = [];

async function openPicker(props: Record<string, unknown>) {
    const wrapper = mount(OrielNodeRenderer, {
        attachTo: document.body,
        props: { node: { type: "table", props } as OrielNode },
    });

    // Tracked so afterEach can unmount it: clearing document.body directly tears the DOM out from
    // under a live Vue app, whose next patch then dereferences a null parent.
    attached.push(wrapper);

    const trigger = wrapper.find('[data-slot="table-saved-views-trigger"]');
    await trigger.trigger("pointerdown", { button: 0 });
    await trigger.trigger("click");
    await vi.waitFor(() => expect(document.querySelector('[data-slot="table-saved-views"]')).not.toBeNull());

    return wrapper;
}

function inPortal(selector: string): HTMLElement | null {
    return document.querySelector<HTMLElement>(selector);
}

function allInPortal(selector: string): HTMLElement[] {
    return [...document.querySelectorAll<HTMLElement>(selector)];
}

function firstGetUrl(): string {
    return hoisted.get.mock.calls[0]![0] as string;
}

beforeEach(() => {
    hoisted.get.mockReset();
    hoisted.visit.mockReset();
    window.localStorage.clear();
    window.history.replaceState({}, "", "/members");
});

afterEach(() => {
    while (attached.length > 0) {
        attached.pop()!.unmount();
    }
});

describe("the saved views picker", () => {
    it("renders only for a table that declares views", () => {
        expect(renderTable({ ...BASE, savedViews: VIEWS }).find('[data-slot="table-saved-views-trigger"]').exists()).toBe(true);
        // The positive control's other half: the same table without the block.
        expect(renderTable(BASE).find('[data-slot="table-saved-views-trigger"]').exists()).toBe(false);
    });

    it("names the applied view on the trigger rather than the generic label", () => {
        const plain = renderTable({ ...BASE, savedViews: VIEWS });
        expect(plain.find('[data-slot="table-saved-views-trigger"]').text()).toContain("Views");

        const applied = renderTable({ ...BASE, savedViews: { ...VIEWS, active: "team" } });
        expect(applied.find('[data-slot="table-saved-views-trigger"]').text()).toContain("Team wide");
        expect(applied.find('[data-slot="table-saved-views-trigger"]').attributes("data-active-view")).toBe("team");
    });
});

describe("applying a view is a navigation", () => {
    it("names the view and DROPS every parameter this table owns", async () => {
        // The reader arrives with state of their own; applying a view has to mean
        // the view, not the view merged into what they had.
        window.history.replaceState({}, "", "/members?sort=name&filter[role][values][]=admin&page=3&search=ada");

        await openPicker({ ...BASE, savedViews: VIEWS });
        allInPortal('[data-slot="table-saved-view"]')[0]!.click();

        const url = firstGetUrl();
        expect(url).toContain("view=admins");
        expect(url).not.toContain("sort=");
        expect(url).not.toContain("filter");
        expect(url).not.toContain("page=");
        expect(url).not.toContain("search=");
    });

    it("leaves parameters that are not this table's alone, including another table's namespace", async () => {
        // The ride-along survives by construction: navigate() patches the live URL rather than
        // rebuilding it, so nothing unrelated is enumerated.
        window.history.replaceState({}, "", "/members?as=owner@example.com&tasks[sort]=-due_at&sort=name");

        await openPicker({ ...BASE, savedViews: VIEWS });
        allInPortal('[data-slot="table-saved-view"]')[0]!.click();

        const url = firstGetUrl();
        expect(url).toContain("as=owner%40example.com");
        expect(url).toContain("tasks%5Bsort%5D=-due_at");
        expect(url).toContain("view=admins");
        // The table's OWN sort went, the other table's did not.
        expect(url).not.toMatch(/[?&]sort=/);
    });

    // R4-10: on a table with no query string identity the owned names are bare, and a name that only starts with one is not owned.
    const NEAR_MISSES = "tableAction=edit&tableActionRecord=1&pageSize=50&sorted=1&filters_open=1&views=x&viewer=7";

    it("keeps a parameter that merely starts with an owned name, applying a view", async () => {
        window.history.replaceState({}, "", `/members?sort=name&page=3&${NEAR_MISSES}`);

        await openPicker({ ...BASE, savedViews: VIEWS });
        allInPortal('[data-slot="table-saved-view"]')[0]!.click();

        const url = firstGetUrl();
        expect(url).toContain("view=admins");
        expect(url).not.toMatch(/[?&]sort=/);
        expect(url).not.toMatch(/[?&]page=/);

        for (const kept of ["tableAction=edit", "tableActionRecord=1", "pageSize=50", "sorted=1", "filters_open=1", "views=x", "viewer=7"]) {
            expect(url).toContain(kept);
        }
    });

    it("keeps a parameter that merely starts with an owned name, clearing a view", async () => {
        window.history.replaceState({}, "", `/members?view=admins&page=2&${NEAR_MISSES}`);

        await openPicker({ ...BASE, savedViews: { ...VIEWS, active: "admins" } });
        inPortal('[data-slot="table-saved-views-clear"]')!.click();

        const url = firstGetUrl();
        expect(url).not.toMatch(/[?&]view=/);
        expect(url).not.toMatch(/[?&]page=/);

        for (const kept of ["tableAction=edit", "tableActionRecord=1", "pageSize=50", "sorted=1", "filters_open=1", "views=x", "viewer=7"]) {
            expect(url).toContain(kept);
        }
    });

    it("namespaces the view parameter under a query string identity", async () => {
        await openPicker({ ...BASE, queryStringIdentifier: "members", savedViews: VIEWS });
        allInPortal('[data-slot="table-saved-view"]')[0]!.click();

        expect(firstGetUrl()).toContain("members%5Bview%5D=admins");
    });

    it("does not navigate when the reader picks the view that is already applied", async () => {
        await openPicker({ ...BASE, savedViews: { ...VIEWS, active: "admins" } });
        allInPortal('[data-slot="table-saved-view"]')[0]!.click();

        expect(hoisted.get).not.toHaveBeenCalled();
    });

    it("clears a view by dropping the whole owned set, not just its name", async () => {
        window.history.replaceState({}, "", "/members?view=admins&page=2");

        await openPicker({ ...BASE, savedViews: { ...VIEWS, active: "admins" } });
        inPortal('[data-slot="table-saved-views-clear"]')!.click();

        const url = firstGetUrl();
        expect(url).not.toContain("view=");
        expect(url).not.toContain("page=");
    });
});

describe("saving a view", () => {
    it("posts the label with the table's live query string riding along", async () => {
        window.history.replaceState({}, "", "/members?sort=-role&filter[role][values][]=admin");

        const wrapper = await openPicker({ ...BASE, savedViews: VIEWS });
        inPortal('[data-slot="table-saved-views-save"]')!.click();
        await wrapper.vm.$nextTick();

        const input = inPortal('[data-slot="table-saved-view-label"]') as HTMLInputElement;
        input.value = "Admins only";
        input.dispatchEvent(new Event("input"));
        await wrapper.vm.$nextTick();
        inPortal('[data-slot="table-saved-view-confirm"]')!.click();

        const [url, options] = hoisted.visit.mock.calls[0]! as [string, Record<string, unknown>];

        // The ride-along lets the server capture the state the reader is looking at through its
        // own resolvers, merged by withPageQuery() as every other post site merges it.
        const sent = new URL(url, "http://localhost");
        expect(sent.pathname).toBe("/saved-views");
        expect([...sent.searchParams]).toEqual([["sort", "-role"], ["filter[role][values][]", "admin"]]);
        expect(options.method).toBe("post");
        expect(options.data).toEqual({ label: "Admins only" });
    });

    it("merges the table's query into an endpoint that already carries one, with a single question mark", async () => {
        window.history.replaceState({}, "", "/members?sort=-role");

        const wrapper = await openPicker({ ...BASE, savedViews: { ...VIEWS, save: { url: "/saved-views?scope=hr" } } });
        inPortal('[data-slot="table-saved-views-save"]')!.click();
        await wrapper.vm.$nextTick();

        const input = inPortal('[data-slot="table-saved-view-label"]') as HTMLInputElement;
        input.value = "Admins only";
        input.dispatchEvent(new Event("input"));
        await wrapper.vm.$nextTick();
        inPortal('[data-slot="table-saved-view-confirm"]')!.click();

        const [url] = hoisted.visit.mock.calls[0]! as [string];

        expect(url).toBe("/saved-views?scope=hr&sort=-role");
    });

    it("refuses to send an unnamed view", async () => {
        const wrapper = await openPicker({ ...BASE, savedViews: VIEWS });
        inPortal('[data-slot="table-saved-views-save"]')!.click();
        await wrapper.vm.$nextTick();

        expect(inPortal('[data-slot="table-saved-view-confirm"]')!.hasAttribute("disabled")).toBe(true);
    });

    it("sends the reader's column state only when they opt in", async () => {
        const wrapper = await openPicker({ ...BASE, savedViews: VIEWS });
        inPortal('[data-slot="table-saved-views-save"]')!.click();
        await wrapper.vm.$nextTick();

        const input = inPortal('[data-slot="table-saved-view-label"]') as HTMLInputElement;
        input.value = "With columns";
        input.dispatchEvent(new Event("input"));
        await wrapper.vm.$nextTick();
        inPortal('[data-slot="table-saved-view-columns"]')!.click();
        await wrapper.vm.$nextTick();
        inPortal('[data-slot="table-saved-view-confirm"]')!.click();

        const options = hoisted.visit.mock.calls[0]![1] as Record<string, unknown>;

        expect(options.data).toEqual({
            label: "With columns",
            columns: { order: ["name", "role"], hidden: [] },
        });
    });
});

describe("deleting a view", () => {
    it("substitutes the key into the endpoint and sends the declared verb", async () => {
        await openPicker({ ...BASE, savedViews: VIEWS });
        allInPortal('[data-slot="table-saved-view-delete"]')[1]!.click();

        const [url, options] = hoisted.visit.mock.calls[0]! as [string, Record<string, unknown>];

        expect(url).toBe("/saved-views/team");
        expect(options.method).toBe("delete");
    });

    it("offers no delete control when the table declared no delete endpoint", async () => {
        await openPicker({ ...BASE, savedViews: { items: VIEWS.items, save: VIEWS.save } });

        // Positive control: the same open picker DOES list the views.
        expect(allInPortal('[data-slot="table-saved-view"]')).toHaveLength(3);
        expect(allInPortal('[data-slot="table-saved-view-delete"]')).toHaveLength(0);
    });
});

describe("the drift notice", () => {
    it("names the view and the families that no longer apply", () => {
        const wrapper = renderTable({
            ...BASE,
            savedViews: { ...VIEWS, active: "admins", unresolved: ["sort", "filter"] },
        });

        const notice = wrapper.find('[data-slot="table-saved-view-notice"]');
        expect(notice.exists()).toBe(true);
        expect(notice.text()).toContain("Admins first");
        // The wire carries family KEYS; the strip renders their labels.
        expect(notice.text()).toContain("sorting");
        expect(notice.text()).toContain("filters");
        expect(notice.attributes("role")).toBe("status");
    });

    it("reports a view that no longer exists at all", () => {
        const wrapper = renderTable({ ...BASE, savedViews: { ...VIEWS, unknown: "deleted-last-week" } });

        expect(wrapper.find('[data-slot="table-saved-view-notice"]').text()).toContain("deleted-last-week");
    });

    it("stays away when the applied view resolved cleanly", () => {
        // The positive control for both assertions above.
        const wrapper = renderTable({ ...BASE, savedViews: { ...VIEWS, active: "admins" } });

        expect(wrapper.find('[data-slot="table-saved-view-notice"]').exists()).toBe(false);
    });
});

describe("a view's column state", () => {
    it("seeds the column manager and writes through to the reader's own store", async () => {
        // The precedence in one assertion: the view wins for this navigation and becomes the
        // stored layout, so afterwards there is one answer rather than two stores disagreeing.
        const wrapper = renderTable({ ...BASE, savedViews: { ...VIEWS, active: "mine" } });
        await wrapper.vm.$nextTick();

        const headers = wrapper.findAll('[data-slot="table-head"]').map((head) => head.text());
        expect(headers).toEqual(["Name"]);

        const stored = Object.keys(window.localStorage).filter((key) => key.startsWith("oriel:columns:"));
        expect(stored).toHaveLength(1);
        expect(JSON.parse(window.localStorage.getItem(stored[0]!)!)).toEqual({
            order: ["role", "name"],
            hidden: ["role"],
        });
    });

    // Applying a view is a preserveState partial: the table is patched, never mounted again.
    it("draws the column state of a view a later answer applies", async () => {
        const wrapper = renderTable({ ...BASE, savedViews: { ...VIEWS, active: "admins" } });
        await wrapper.vm.$nextTick();

        await wrapper.setProps({ node: { type: "table", props: { ...BASE, savedViews: { ...VIEWS, active: "mine" } } } as OrielNode });

        expect(wrapper.findAll('[data-slot="table-head"]').map((head) => head.text())).toEqual(["Name"]);
    });

    it("leaves the reader's own column state alone when the applied view carries none", async () => {
        const wrapper = renderTable({ ...BASE, savedViews: { ...VIEWS, active: "admins" } });
        await wrapper.vm.$nextTick();

        expect(wrapper.findAll('[data-slot="table-head"]').map((head) => head.text())).toEqual(["Name", "Role"]);
    });
});
