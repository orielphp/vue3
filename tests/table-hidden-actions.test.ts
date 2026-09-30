import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ get: vi.fn(), visit: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get, visit: hoisted.visit } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

/**
 * The reserved row key `_hiddenActions`. Row actions are serialized once for the whole table, so
 * an action whose visibility varies by record cannot say so on its own node; the server resolves
 * it per row and names what that row hides, by the action's `key`. Every case asserts both
 * directions, because "the button is gone" passes when the button is broken.
 */
function softDeleteTable(rows: Record<string, unknown>[]): OrielNode {
    return {
        type: "table",
        props: {
            id: "members",
            columns: [{ key: "name", label: "Name" }],
            recordActions: [
                { type: "action", key: "restore", props: { label: "Restore", action: "/members/{key}/restore", method: "put" } },
                { type: "action", key: "delete", props: { label: "Delete", action: "/members/{key}", method: "delete" } },
                { type: "action", props: { label: "View", url: "/members/{key}" } },
            ],
            rows,
        },
    };
}

function rowLabels(wrapper: ReturnType<typeof mount>, index: number): string[] {
    const rows = wrapper.findAll("tbody tr");

    return rows[index]!.findAll("button, a")
        .map((el) => el.text().trim())
        .filter((text) => text !== "");
}

describe("per-row hidden actions (ADR-0080 D1)", () => {
    beforeEach(() => {
        hoisted.visit.mockClear();
    });

    it("draws every action on a row that hides nothing and drops only the named one on a row that does", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: softDeleteTable([
                    { _key: "1", name: "Ada" },
                    { _key: "2", name: "Grace", _hiddenActions: ["restore"] },
                ]),
            },
        });

        // The positive control and the case under test in one assertion: row 0
        // carries the key nowhere and keeps all three, row 1 loses exactly the
        // one it named and keeps the other two.
        expect(rowLabels(wrapper, 0)).toEqual(["Restore", "Delete", "View"]);
        expect(rowLabels(wrapper, 1)).toEqual(["Delete", "View"]);
    });

    it("drops several named actions from one row", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: softDeleteTable([
                    { _key: "1", name: "Ada", _hiddenActions: ["restore", "delete"] },
                    { _key: "2", name: "Grace" },
                ]),
            },
        });

        expect(rowLabels(wrapper, 0)).toEqual(["View"]);
        expect(rowLabels(wrapper, 1)).toEqual(["Restore", "Delete", "View"]);
    });

    it("never hides an action that carries no key, even when the row names one", () => {
        // "View" has no key, so nothing a row says can address it. The row's
        // list is honoured for the keyed action beside it, which is the control
        // proving the list was read at all rather than ignored wholesale.
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: softDeleteTable([{ _key: "1", name: "Ada", _hiddenActions: ["restore", "View"] }]) },
        });

        expect(rowLabels(wrapper, 0)).toEqual(["Delete", "View"]);
    });

    it("ignores an empty list exactly as it ignores an absent one", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: softDeleteTable([
                    { _key: "1", name: "Ada", _hiddenActions: [] },
                    { _key: "2", name: "Grace" },
                ]),
            },
        });

        expect(rowLabels(wrapper, 0)).toEqual(rowLabels(wrapper, 1));
        expect(rowLabels(wrapper, 0)).toEqual(["Restore", "Delete", "View"]);
    });

    it("hides a whole action group the row names, drawing no trigger at all", () => {
        // The empty-dropdown case, decided on the SERVER: when every child of a
        // group is hidden for a row the server names the GROUP, so this renderer
        // never has to reason about a trigger that would open onto nothing.
        const node: OrielNode = {
            type: "table",
            props: {
                id: "members",
                columns: [{ key: "name", label: "Name" }],
                recordActions: [
                    {
                        type: "action-group",
                        key: "trash",
                        props: { label: "Trash", translations: { openMenu: "Open menu" } },
                        children: [{ type: "action", props: { label: "Restore", action: "/members/{key}/restore" } }],
                    },
                ],
                rows: [
                    { _key: "1", name: "Ada", _hiddenActions: ["trash"] },
                    { _key: "2", name: "Grace" },
                ],
            },
        };

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(rowLabels(wrapper, 0)).toEqual([]);
        expect(rowLabels(wrapper, 1)).toEqual(["Trash"]);
    });

    it("still substitutes the row key into a surviving action's url", () => {
        // What the client does with the action it kept, not only that it kept it: a filtered list
        // must not disturb the substitution.
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: softDeleteTable([{ _key: "7", name: "Ada", _hiddenActions: ["restore"] }]) },
        });

        const remaining = wrapper.findAll("tbody tr")[0]!.findAll("button");

        // Restore is gone; Delete and the keyless View survive.
        expect(remaining.map((el) => el.text().trim())).toEqual(["Delete", "View"]);

        remaining[0]!.trigger("click");

        expect(hoisted.visit).toHaveBeenCalledWith("/members/7", expect.objectContaining({ method: "delete" }));
    });
});

describe("per-row hidden group members (ADR-0120)", () => {
    afterEach(() => {
        document.body.querySelectorAll('[data-slot^="dropdown-menu"]').forEach((node) => node.remove());
    });

    function menuTable(rows: Record<string, unknown>[]): OrielNode {
        const leaf = (key: string | undefined, label: string): OrielNode => ({
            type: "action",
            ...(key === undefined ? {} : { key }),
            props: { label, url: `/tickets/{key}/${label.toLowerCase()}` },
        });

        return {
            type: "table",
            props: {
                id: "tickets",
                columns: [{ key: "name", label: "Name" }],
                recordActions: [
                    {
                        type: "action-group",
                        key: "more",
                        props: { label: "More", translations: { openMenu: "Open menu" } },
                        children: [
                            leaf("close", "Close"),
                            {
                                type: "action-group",
                                key: "inner",
                                props: { dropdown: false },
                                children: [leaf("mute", "Mute"), leaf(undefined, "Peek")],
                            },
                            leaf(undefined, "View"),
                        ],
                    },
                ],
                rows,
            },
        };
    }

    async function openedItems(wrapper: ReturnType<typeof mount>, row: number): Promise<string[]> {
        await wrapper.findAll("tbody tr")[row]!.get("button").trigger("click");
        await flushPromises();

        return Array.from(document.body.querySelectorAll('[data-slot="dropdown-menu-item"]')).map((item) => item.textContent?.trim() ?? "");
    }

    it("drops the member a row names from the menu it opens, and leaves the other rows their full menu", async () => {
        const wrapper = mount(OrielNodeRenderer, {
            attachTo: document.body,
            props: { node: menuTable([{ _key: "1", name: "Ada", _hiddenActions: ["close"] }, { _key: "2", name: "Grace" }]) },
        });

        const items = await openedItems(wrapper, 0);

        expect(items).toEqual(expect.not.arrayContaining(["Close"]));
        expect(items).toEqual(expect.arrayContaining(["View", "Mute", "Peek"]));

        wrapper.unmount();
    });

    it("keeps a member no row names", async () => {
        const wrapper = mount(OrielNodeRenderer, {
            attachTo: document.body,
            props: { node: menuTable([{ _key: "2", name: "Grace" }]) },
        });

        expect(await openedItems(wrapper, 0)).toEqual(expect.arrayContaining(["Close", "View", "Mute", "Peek"]));

        wrapper.unmount();
    });

    it("drops a member of a nested group", async () => {
        const wrapper = mount(OrielNodeRenderer, {
            attachTo: document.body,
            props: { node: menuTable([{ _key: "1", name: "Ada", _hiddenActions: ["mute"] }]) },
        });

        const items = await openedItems(wrapper, 0);

        expect(items).toEqual(expect.arrayContaining(["Close", "View", "Peek"]));
        expect(items).toEqual(expect.not.arrayContaining(["Mute"]));

        wrapper.unmount();
    });
});
