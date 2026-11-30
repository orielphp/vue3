import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { substituteRowActionKey } from "@/lib/rowActions";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

/**
 * The reserved row key `_actionProps` (ADR-0160): a row action whose label, icon, tooltip, color or
 * disabled closure reads the record carries none of them on its node, and each row names what its
 * record resolved, by the action's `key`, merged over the node's props.
 */
function ordersTable(rows: Record<string, unknown>[]): OrielNode {
    return {
        type: "table",
        props: {
            id: "orders",
            columns: [{ key: "number", label: "Number" }],
            recordActions: [{ type: "action", key: "cancel", props: { action: "/orders/{key}/cancel" } }],
            rows,
        },
    };
}

describe("per-row action props", () => {
    it("draws each row's own label and disables the row its record disables", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: ordersTable([
                    { _key: "1", number: "OR-1", _actionProps: { cancel: { label: "Cancel OR-1" } } },
                    { _key: "2", number: "OR-2", _actionProps: { cancel: { label: "Shipped", disabled: true } } },
                ]),
            },
        });

        const buttons = wrapper.findAll('[data-slot="table-row-actions"]').map((cell) => cell.find("button"));

        expect(buttons.map((button) => button.text())).toEqual(["Cancel OR-1", "Shipped"]);
        expect(buttons.map((button) => button.attributes("disabled") !== undefined)).toEqual([false, true]);
    });

    it("reaches an action inside a group without mutating the node", () => {
        const group = {
            type: "action-group",
            props: {},
            children: [{ type: "action", key: "ship", props: { label: "Ship", action: "/s/{key}" } }],
        };

        const substituted = substituteRowActionKey(group, "7", undefined, undefined, { ship: { color: "success", tooltip: "Ship 7" } });

        expect(substituted.children?.[0]?.props).toEqual({ label: "Ship", action: "/s/7", color: "success", tooltip: "Ship 7" });
        expect(group.children[0]!.props).toEqual({ label: "Ship", action: "/s/{key}" });
    });

    it("posts to the url a row's record resolved for url()->postToUrl(), the node carrying none", () => {
        const archive = { type: "action", key: "archive", props: { label: "Archive", modal: { confirm: true } } };

        const substituted = substituteRowActionKey(archive, "1", undefined, undefined, { archive: { action: "/things/alpha/archive" } });

        expect(substituted.props).toEqual({ label: "Archive", modal: { confirm: true }, action: "/things/alpha/archive" });
    });
});

describe("a row's modal text", () => {
    it("merges a row's modal text over the node's modal, keeping what the row does not name", async () => {
        const { substituteRowActionKey } = await import("@/lib/rowActions");
        const node = { type: "action", key: "cancel", props: { label: "Cancel", action: "/orders/{key}/cancel", modal: { heading: "Are you sure?", submitLabel: "Cancel order" } } };

        const row = substituteRowActionKey(node, "1", undefined, undefined, { cancel: { modal: { heading: "Cancel OR-1" } } });

        expect(row.props?.modal).toEqual({ heading: "Cancel OR-1", submitLabel: "Cancel order" });
        expect(substituteRowActionKey(node, "2").props?.modal).toEqual({ heading: "Are you sure?", submitLabel: "Cancel order" });
    });
});
