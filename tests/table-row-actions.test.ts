import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ get: vi.fn(), visit: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get, visit: hoisted.visit } }));

import type { OrielNode } from "../src";
import { OrielNodeRenderer } from "../src";
import { substituteRowActionKey } from "../src/lib/rowActions";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

describe("substituteRowActionKey", () => {
    it("substitutes the key placeholder in a url", () => {
        expect(substituteRowActionKey({ type: "action", props: { url: "/users/{key}" } }, "42").props.url).toBe("/users/42");
    });

    it("substitutes the key placeholder in an action", () => {
        expect(substituteRowActionKey({ type: "action", props: { action: "/users/{key}/off" } }, "42").props.action).toBe(
            "/users/42/off",
        );
    });

    it("url-encodes a key with reserved characters", () => {
        expect(substituteRowActionKey({ type: "action", props: { url: "/users/{key}" } }, "a/b c").props.url).toBe(
            "/users/a%2Fb%20c",
        );
    });

    it("leaves a url without a placeholder unchanged", () => {
        expect(substituteRowActionKey({ type: "action", props: { url: "/docs" } }, "42").props.url).toBe("/docs");
    });

    it("does not mutate the original action", () => {
        const action = { type: "action" as const, props: { url: "/users/{key}" } };
        substituteRowActionKey(action, "42");
        expect(action.props.url).toBe("/users/{key}");
    });

    it("substitutes the key placeholder through a group's children and sections, url-encoded", () => {
        const group = {
            type: "action-group",
            props: { translations: { openMenu: "Open menu" } },
            children: [
                { type: "action", props: { label: "Remind", action: "/members/{key}/remind" } },
                {
                    type: "action-group",
                    props: { label: "Danger zone" },
                    children: [{ type: "action", props: { label: "Off", action: "/members/{key}/off" } }],
                },
            ],
        };

        const result = substituteRowActionKey(group, "a/b");

        expect(result.children![0]!.props.action).toBe("/members/a%2Fb/remind");
        expect(result.children![1]!.children![0]!.props.action).toBe("/members/a%2Fb/off");
    });

    it("substitutes the key placeholder in a modal prefill url, url-encoded", () => {
        const action = {
            type: "action" as const,
            props: { action: "/users/{key}/edit", modal: { prefill: "/users/{key}/edit" } },
        };

        expect(substituteRowActionKey(action, "a/b").props.modal).toEqual({ prefill: "/users/a%2Fb/edit" });
    });

    it("leaves a modal without a prefill untouched", () => {
        const action = {
            type: "action" as const,
            props: { action: "/users/{key}/edit", modal: { heading: "Edit user" } },
        };

        expect(substituteRowActionKey(action, "42").props.modal).toEqual({ heading: "Edit user" });
    });

    it("does not mutate the original modal prefill", () => {
        const action = { type: "action" as const, props: { modal: { prefill: "/users/{key}/edit" } } };
        substituteRowActionKey(action, "42");
        expect(action.props.modal.prefill).toBe("/users/{key}/edit");
    });
});

const ACTIONS_TABLE = {
    id: "members",
    columns: [{ key: "name", label: "Name" }],
    rows: [
        { _key: "7", name: "Ada" },
        { _key: "9", name: "Bob" },
    ],
    recordActions: [{ type: "action", props: { label: "View", url: "/members/{key}" } }],
    pagination: { page: 1, perPage: 10, total: 2, lastPage: 1, perPageOptions: [10, 25, 50] },
};

function renderTable(props: Record<string, unknown>) {
    return mount(OrielNodeRenderer, { props: { node: { type: "table", props } as OrielNode } });
}

beforeEach(() => {
    hoisted.get.mockReset();
    hoisted.visit.mockReset();
    window.history.replaceState({}, "", "/members");
});

describe("OrielTable record actions", () => {
    it("renders a row-actions cell per row only when record actions are present", () => {
        expect(renderTable(ACTIONS_TABLE).findAll('[data-slot="table-row-actions"]')).toHaveLength(2);
        expect(
            renderTable({ ...ACTIONS_TABLE, recordActions: undefined }).findAll('[data-slot="table-row-actions"]'),
        ).toHaveLength(0);
    });

    it("substitutes each row's key into the action fired from that row", async () => {
        const wrapper = renderTable(ACTIONS_TABLE);
        const cells = wrapper.findAll('[data-slot="table-row-actions"]');

        await cells[0]!.get("button").trigger("click");
        expect(hoisted.visit).toHaveBeenLastCalledWith("/members/7");

        await cells[1]!.get("button").trigger("click");
        expect(hoisted.visit).toHaveBeenLastCalledWith("/members/9");
    });

    it("renders a compact action button", () => {
        const button = renderTable(ACTIONS_TABLE).find('[data-slot="table-row-actions"] button');

        expect(button.classes()).toContain("h-7");
    });

    it("defaults an uncolored row action to a ghost surface", () => {
        const button = renderTable(ACTIONS_TABLE).find('[data-slot="table-row-actions"] button');

        // The ghost utilities override the vendored default variant's solid fill.
        expect(button.classes()).toContain("bg-transparent");
        expect(button.classes()).not.toContain("bg-primary");
    });

    it("keeps an explicit color's surface instead of the ghost default", () => {
        const wrapper = renderTable({
            ...ACTIONS_TABLE,
            recordActions: [
                { type: "action", props: { label: "Deactivate", action: "/members/{key}/off", color: "danger" } },
            ],
        });
        const button = wrapper.find('[data-slot="table-row-actions"] button');

        // Danger keeps the vendored destructive variant, already a soft
        // destructive, rather than the ghost default.
        expect(button.classes()).toContain("text-destructive");
        expect(button.classes()).not.toContain("bg-transparent");
    });
});
