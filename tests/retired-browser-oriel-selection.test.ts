import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { h, nextTick } from "vue";

const hoisted = vi.hoisted(() => ({
    get: vi.fn(),
    visit: vi.fn(),
    forms: [] as Record<string, unknown>[],
}));

vi.mock("vue-sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

vi.mock("@inertiajs/vue3", async () => {
    const { makeStubForm } = await import("./oriel-form-stub");

    return {
        router: { get: hoisted.get, visit: hoisted.visit },
        usePage: () => ({ props: {} }),
        useForm: (method: string, url: string, data: Record<string, unknown>) => {
            const form = makeStubForm(method, url, data);
            hoisted.forms.push(form);

            return form;
        },
    };
});

import type { OrielNode } from "@/index";
import { OrielModalHost, OrielNodeRenderer, useOrielModals } from "@/index";
import { installConsoleGuard } from "./console-guard";

// Lower homes for the selection properties the playground's OrielCustomDataTest,
// OrielTableCompletionsTest and OrielUsersTest browser files proved in Chromium: what the table
// keeps selected across a page change and a completed bulk action, the request a bulk action then
// sends, and a refused bulk form modal.

installConsoleGuard();
enableAutoUnmount(afterEach);

const modals = useOrielModals();

beforeEach(() => {
    hoisted.get.mockReset();
    hoisted.visit.mockReset();
    hoisted.forms.length = 0;
    modals.closeAll();
    document.body.innerHTML = "";
    window.history.replaceState({}, "", "/table");
});

const TRANSLATIONS = { selectedCount: ":count selected", selectRow: "Select row", selectPage: "Select all on this page", selectAllMatching: "Select all :total" };

function tableNode(props: Record<string, unknown>): OrielNode {
    return { type: "table", props: { id: "t", columns: [{ key: "name", label: "Name" }], translations: TRANSLATIONS, ...props } } as OrielNode;
}

function mountWithHost(node: OrielNode) {
    return mount(
        {
            props: { node: { type: Object, required: true } },
            setup(props: { node: OrielNode }) {
                return () => [h(OrielNodeRenderer, { node: props.node }), h(OrielModalHost)];
            },
        },
        { attachTo: document.body, props: { node } },
    );
}

async function bulkMenu(label: string): Promise<void> {
    document.body.querySelector<HTMLElement>('[data-slot="table-bulk-actions"]')!.click();
    await flushPromises();
    Array.from(document.body.querySelectorAll<HTMLElement>('[data-slot="dropdown-menu-item"]')).find((item) => item.textContent?.trim() === label)!.click();
    await flushPromises();
}

const count = () => document.body.querySelector('[data-slot="table-selection-count"]')?.textContent?.trim();

async function tick(row: number): Promise<void> {
    document.body.querySelectorAll<HTMLElement>('[data-slot="table-row"] [data-slot="table-select-row"]')[row]!.click();
    await flushPromises();
}

describe("a selection across pages (OrielCustomDataTest)", () => {
    const page = (rows: string[], current: number) =>
        tableNode({
            selectable: true,
            selectCurrentPageOnly: true,
            rows: rows.map((name, index) => ({ _key: `${current}-${index}`, name })),
            toolbarActions: [{ type: "bulk-action", props: { label: "Reserve", action: "/oriel-custom-data/reserve" } }],
            pagination: { page: current, perPage: 2, total: 4, lastPage: 2, pageOptions: [2] },
        });

    it("reserves titles ticked on two pages together, through the resolver", async () => {
        const wrapper = mountWithHost(page(["A Wizard of Earthsea", "Beloved"], 1));

        await tick(1);

        expect(count()).toBe("1 selected");
        expect(document.body.querySelector('[data-slot="table-select-all-matching"]')).toBeNull();

        await wrapper.setProps({ node: page(["Frankenstein", "Gilead"], 2) });
        await nextTick();
        await tick(1);

        expect(count()).toBe("2 selected");

        await bulkMenu("Reserve");

        // Both pages' keys travel, so the server's resolver can find the one no longer drawn.
        expect(hoisted.visit).toHaveBeenCalledTimes(1);
        expect(hoisted.visit.mock.calls[0]?.[0]).toBe("/oriel-custom-data/reserve");
        expect(hoisted.visit.mock.calls[0]?.[1]).toMatchObject({ data: { records: ["1-1", "2-1"], mode: "explicit" } });
    });
});

const USERS = [
    { _key: "1", name: "Owner", _selectable: false },
    { _key: "2", name: "Ada" },
    { _key: "3", name: "Grace" },
    { _key: "4", name: "Katherine" },
];

const changeRole = (deselect = false): OrielNode => ({
    type: "bulk-action",
    props: { label: "Change role", action: "/oriel-users/bulk/role", modal: { heading: "Change role", submitLabel: "Change role" }, ...(deselect ? { deselectRecordsAfterCompletion: true } : {}) },
    children: [{ type: "select", props: { name: "role", label: "Role", required: true, options: [{ value: "admin", label: "Admin" }, { value: "member", label: "Member" }] } }],
});

const deactivate: OrielNode = {
    type: "bulk-action",
    props: { label: "Deactivate selected", action: "/oriel-users/bulk/deactivate", color: "danger", confirm: true, modal: { heading: "Deactivate?" } },
};

const usersTable = (bulk: OrielNode[]) => tableNode({ rows: USERS, toolbarActions: bulk, pagination: { page: 1, perPage: 10, total: 4, lastPage: 1, pageOptions: [10] } });

const submitModal = async () => {
    document.body.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await flushPromises();
};

describe("a selection after a completed bulk action (OrielTableCompletionsTest)", () => {
    it("leaves a surviving selection that a SECOND bulk action can actually act on", async () => {
        mountWithHost(usersTable([changeRole(), deactivate]));

        document.body.querySelector<HTMLElement>('[data-slot="table-select-page"]')!.click();
        await flushPromises();

        expect(count()).toBe("3 selected");

        await bulkMenu("Change role");
        expect(document.body.querySelector('[data-slot="dialog-content"]')).not.toBeNull();
        hoisted.forms.at(-1)!.role = "admin";
        await submitModal();

        expect(hoisted.forms.at(-1)!.submitted).toHaveLength(1);
        await vi.waitFor(() => expect(document.body.querySelector('[data-slot="dialog-content"]')).toBeNull());
        expect(count()).toBe("3 selected");

        await bulkMenu("Deactivate selected");
        document.body.querySelector<HTMLElement>('[data-slot="alert-dialog-action"]')!.click();
        await flushPromises();

        expect(hoisted.visit).toHaveBeenCalledTimes(1);
        expect(hoisted.visit.mock.calls[0]?.[0]).toBe("/oriel-users/bulk/deactivate");
        expect(hoisted.visit.mock.calls[0]?.[1]).toMatchObject({ data: { records: ["2", "3", "4"], mode: "explicit" } });
    });
});

describe("a refused bulk form modal (OrielUsersTest)", () => {
    it("keeps a prefilled bulk modal open with its field error after a rejected submit (ADR-0050 D5)", async () => {
        mountWithHost(usersTable([changeRole()]));

        document.body.querySelector<HTMLElement>('[data-slot="table-select-page"]')!.click();
        await flushPromises();
        await bulkMenu("Change role");

        const trigger = () => document.body.querySelector('[data-slot="dialog-content"] [data-slot="select-trigger"]');
        expect(trigger()?.textContent).not.toContain("Admin");

        const form = hoisted.forms.at(-1)! as Record<string, unknown> & { errors: Record<string, string>; failNextSubmit: boolean };
        form.failNextSubmit = true;
        form.errors.role = "The role field is required.";
        await submitModal();

        // The modal stays, and the select carries the invalid verdict and its message.
        expect(document.body.querySelector('[data-slot="dialog-content"]')).not.toBeNull();
        expect(trigger()?.getAttribute("aria-invalid")).toBe("true");
        expect(document.body.querySelector('[data-slot="dialog-content"]')!.textContent).toContain("The role field is required.");

        // And it recovers: a value and a successful submit close it.
        form.failNextSubmit = false;
        form.role = "member";
        form.errors = {};
        await submitModal();

        await vi.waitFor(() => expect(document.body.querySelector('[data-slot="dialog-content"]')).toBeNull());
    });
});
