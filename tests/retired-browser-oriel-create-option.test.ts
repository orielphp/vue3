import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, reactive } from "vue";

const hoisted = vi.hoisted(() => ({ forms: [] as Array<Record<string, unknown>>, page: undefined as unknown }));

vi.mock("vue-sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

vi.mock("@inertiajs/vue3", async () => {
    const { makeStubForm } = await import("./oriel-form-stub");

    return {
        usePage: () => hoisted.page,
        router: { visit: vi.fn(), post: vi.fn(), get: vi.fn(), reload: vi.fn() },
        useForm: (method: string, url: string, data: Record<string, unknown>) => {
            const form = makeStubForm(method, url, data);
            hoisted.forms.push(form as unknown as Record<string, unknown>);

            return form;
        },
    };
});

import type { OrielNode } from "@/index";
import { OrielModalHost, useOrielModals } from "@/index";
import { CREATED_OPTION_TOKEN_KEY, resetOptionResults } from "@/lib/optionResults";
import { installConsoleGuard } from "./console-guard";
import type { StubForm } from "./oriel-form-stub";

installConsoleGuard();

const shared = reactive({ oriel: { createdOptions: [] as unknown[], updatedOptions: [] as unknown[], effects: [] as unknown[] } });
hoisted.page = { props: shared };

const modals = useOrielModals();

// The users page's Edit modal: a name, then a team select with its own create form.
function editUser(): OrielNode {
    return {
        type: "action",
        props: { label: "Edit", action: "/oriel-users/1", method: "put", modal: { heading: "Edit user" } },
        children: [
            { type: "text-input", props: { name: "name", label: "Name", default: "Carol" } },
            {
                type: "select",
                props: {
                    name: "team_id",
                    label: "Team",
                    options: [{ value: 1, label: "Platform" }],
                    searchable: true,
                    createOption: { url: "/oriel-teams", label: "Create", heading: "New team" },
                },
                slots: { "create-option": [{ type: "text-input", props: { name: "name", label: "Name" } }] },
            },
        ],
    };
}

const dialogs = () => [...document.body.querySelectorAll<HTMLElement>('[data-slot="dialog-content"]')];

beforeEach(() => {
    hoisted.forms.length = 0;
    shared.oriel.createdOptions = [];
    resetOptionResults();
    modals.closeAll();
    vi.useFakeTimers();
});

afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = "";
});

/** OrielCreateOptionTest "pops exactly one level" and "shows the NEW team selected in the parent, with the parent still dirty". */
describe("a create-option modal stacked on an edit modal", () => {
    it("closes only itself on success, and the edit modal keeps what was typed and selects the created team", async () => {
        const host = mount(OrielModalHost, { attachTo: document.body });
        modals.open(editUser());
        await nextTick();
        await nextTick();

        const edit = dialogs()[0]!;
        const name = edit.querySelector<HTMLInputElement>("input")!;
        name.value = "Carol Edited";
        name.dispatchEvent(new Event("input", { bubbles: true }));

        edit.querySelector<HTMLElement>('[data-oriel-select-create-for="team_id"]')!.click();
        await nextTick();
        await nextTick();
        expect(dialogs()).toHaveLength(2);
        expect(modals.stack.value).toHaveLength(2);

        const token = modals.stack.value[1]!.submitExtras?.[CREATED_OPTION_TOKEN_KEY];
        const createForm = hoisted.forms.at(-1) as unknown as StubForm;
        expect(createForm.url).toBe("/oriel-teams");
        dialogs()[1]!.querySelector<HTMLFormElement>("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        shared.oriel.createdOptions = [{ token, value: 7, label: "Reliability" }];
        await nextTick();
        vi.advanceTimersByTime(1000);
        await nextTick();
        await nextTick();

        expect(createForm.submitted).toHaveLength(1);
        expect(modals.stack.value).toHaveLength(1);
        expect(modals.stack.value[0]!.node.props?.label).toBe("Edit");
        expect(dialogs()).toHaveLength(1);
        expect(dialogs()[0]!.textContent).toContain("Edit user");
        expect(dialogs()[0]!.querySelector<HTMLInputElement>("input")!.value).toBe("Carol Edited");
        expect(dialogs()[0]!.querySelector<HTMLInputElement>('[data-oriel-select="team_id"] input')!.value).toBe("Reliability");
        host.unmount();
    });
});
