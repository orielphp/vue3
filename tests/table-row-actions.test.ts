import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ get: vi.fn(), visit: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get, visit: hoisted.visit } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { substituteRowActionKey } from "@/lib/rowActions";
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

    // A row modal's footer and content actions must not keep the placeholder, or a nested action
    // posts to a literal {key}.
    it("substitutes the key placeholder through a row modal's slots", () => {
        const action = {
            type: "action",
            props: { action: "/users/{key}/rename" },
            slots: {
                "modal-footer-actions": [{ type: "action", props: { action: "/users/{key}/audit" } }],
                "modal-content": [{ type: "action", props: { url: "/users/{key}" } }],
            },
        };

        const result = substituteRowActionKey(action, "42");

        expect(result.slots?.["modal-footer-actions"]?.[0]?.props?.action).toBe("/users/42/audit");
        expect(result.slots?.["modal-content"]?.[0]?.props?.url).toBe("/users/42");
        expect(action.slots["modal-footer-actions"][0]!.props.action).toBe("/users/{key}/audit");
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
    pagination: { page: 1, perPage: 10, total: 2, lastPage: 1, pageOptions: [10, 25, 50] },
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
        expect(hoisted.visit).toHaveBeenLastCalledWith("/members/7", expect.objectContaining({ onHttpException: expect.any(Function) }));

        await cells[1]!.get("button").trigger("click");
        expect(hoisted.visit).toHaveBeenLastCalledWith("/members/9", expect.objectContaining({ onHttpException: expect.any(Function) }));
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

describe("record actions position (ADR-0071's amendment)", () => {
    // The cell-count invariant is what a moved cell breaks, by being added on one edge and not
    // removed from the other, and it must hold on every row shape a table can draw, including the
    // two the fixtures do not combine.
    const groupedSelectableTable = (position?: string) => ({
        ...ACTIONS_TABLE,
        selectable: true,
        columns: [
            { key: "name", label: "Name" },
            { key: "role", label: "Role" },
        ],
        rows: [
            { _key: "7", name: "Ada", role: "owner" },
            { _key: "9", name: "Bob", role: "member" },
        ],
        groups: [
            { key: "owner", title: "Role: owner", at: 0 },
            { key: "member", title: "Role: member", at: 1 },
        ],
        group: { key: "role", direction: "asc" },
        ...(position === undefined ? {} : { recordActionsPosition: position }),
    });

    it.each([undefined, "before-cells", "before-columns", "after-columns"])(
        "keeps a group header's cells plus its colspan equal to a body row's cell count (%s)",
        (position) => {
            const wrapper = renderTable(groupedSelectableTable(position));

            const bodyCells = wrapper.findAll("tbody tr[data-oriel-row-key]")[0]!.findAll("td").length;
            const header = wrapper.findAll('[data-slot="table-group-header"]')[0]!;
            const headerCells = header.findAll("td");
            const span = Number(headerCells[headerCells.length - 1]!.attributes("colspan") ?? 1);

            // A group header spans the data columns and puts a real cell under
            // every leading control, so its own cells plus that span must equal
            // the row it separates. Off by one and every column below sits under
            // the wrong heading.
            expect(headerCells.length - 1 + span).toBe(bodyCells);
        },
    );

    it("puts the group header's own spacers on the same edge the row uses", () => {
        // The positive control for the arithmetic above: the counts can balance
        // while the spacers sit on the wrong side, which would line the columns
        // up against the wrong headings without changing any total.
        const leading = renderTable(groupedSelectableTable("before-cells"));
        const trailing = renderTable(groupedSelectableTable("after-columns"));

        const firstCellHasCheckbox = (wrapper: ReturnType<typeof renderTable>) =>
            wrapper
                .findAll("tbody tr[data-oriel-row-key]")[0]!
                .findAll("td")[0]!
                .find('[data-slot="table-select-row"]')
                .exists();

        expect(firstCellHasCheckbox(leading)).toBe(false);
        expect(firstCellHasCheckbox(trailing)).toBe(true);
    });
});

describe("a row action group's trigger size", () => {
    function groupTrigger(groupProps: Record<string, unknown>) {
        const wrapper = renderTable({
            ...ACTIONS_TABLE,
            recordActions: [
                {
                    type: "action-group",
                    props: { translations: { openMenu: "Open menu" }, ...groupProps },
                    children: [{ type: "action", props: { label: "Remind", action: "/members/{key}/remind" } }],
                },
            ],
        });

        return wrapper.findAll('[data-slot="table-row-actions"]')[0]!.get("button");
    }

    it("keeps the square icon size for an unlabelled group", () => {
        expect(groupTrigger({}).classes()).toEqual(expect.arrayContaining(["size-7", "px-0"]));
    });

    it("lets a labelled group's trigger grow to its label", () => {
        const trigger = groupTrigger({ label: "Manage" });

        expect(trigger.text()).toContain("Manage");
        expect(trigger.classes()).not.toContain("size-7");
        expect(trigger.classes()).not.toContain("px-0");
    });

    it("keeps the square for a labelled group drawn as an icon button", () => {
        expect(groupTrigger({ label: "Manage", variant: "iconButton" }).classes()).toContain("size-7");
    });
});

describe("a confirmation the address names (core ADR-0168)", () => {
    it("draws the row's confirmation opened, with no trigger in view, and drops it when it closes", async () => {
        window.history.replaceState(null, "", "/departments?tableAction=ping&tableActionRecord=7");
        const node: OrielNode = {
            type: "table",
            props: {
                id: "departments",
                columns: [{ key: "name", label: "Name" }],
                rows: [{ _key: "7", name: "Sales" }],
                recordActions: [{ type: "action", key: "ping", props: { label: "Ping", action: "/ping/{key}", confirm: true, modal: { heading: "Ping Sales?", submitLabel: "Yes", cancelLabel: "No" } } }],
                mountedRecordAction: { action: "ping", row: { _key: "7", name: "Sales" } },
            },
        };
        const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });
        await new Promise((resolve) => setTimeout(resolve));

        expect(wrapper.get('[data-slot="table-addressed-confirmation"]').attributes()).toHaveProperty("hidden");
        expect(document.body.textContent).toContain("Ping Sales?");

        [...document.querySelectorAll<HTMLElement>("button")].find((button) => button.textContent?.trim() === "No")!.click();
        await new Promise((resolve) => setTimeout(resolve));

        expect(wrapper.find('[data-slot="table-addressed-confirmation"]').exists()).toBe(false);
        expect(window.location.search).toBe("");
        wrapper.unmount();
        window.history.replaceState(null, "", "/");
    });
});
