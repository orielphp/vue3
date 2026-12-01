import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ get: vi.fn(), visit: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get, visit: hoisted.visit } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { accessibleName, visibleText } from "./accessible-name";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

/**
 * The reserved row key `_recordAction` (ADR-0160): a click on the row fires the named row action,
 * and the cell that would hold the record link draws a real button firing it, for the keyboard.
 */
function paymentsTable(rows: Record<string, unknown>[]): OrielNode {
    return {
        type: "table",
        props: {
            id: "payments",
            columns: [
                { key: "reference", label: "Reference" },
                { key: "amount", label: "Amount" },
            ],
            recordActions: [
                {
                    type: "action-group",
                    props: {},
                    children: [{ type: "action", key: "open", props: { label: "Open", url: "/payments/{key}" } }],
                },
            ],
            rows,
        },
    };
}

beforeEach(() => {
    hoisted.visit.mockReset();
    window.history.replaceState({}, "", "/payments");
});

describe("record action", () => {
    it("fires the named action, grouped or not, from a click anywhere in the row", async () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: { node: paymentsTable([{ _key: "7", reference: "P-7", amount: "10", _recordAction: "open", _actionUrls: {} }]) },
            attachTo: document.body,
        });

        await wrapper.findAll("td").find((cell) => cell.text() === "10")!.trigger("click");

        expect(hoisted.visit).toHaveBeenCalledTimes(1);
        expect(hoisted.visit.mock.lastCall?.[0]).toBe("/payments/7");
        wrapper.unmount();
    });

    it("draws the link cell as a button named by the action and the row, and leaves a row without one plain", async () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: paymentsTable([
                    { _key: "7", reference: "P-7", amount: "10", _recordAction: "open" },
                    { _key: "8", reference: "P-8", amount: "20" },
                ]),
            },
        });

        const triggers = wrapper.findAll('[data-slot="table-record-action"] button');

        expect(triggers).toHaveLength(1);
        expect(visibleText(triggers[0]!.element)).toBe("P-7");
        // The action and the row it opens, so "Open" on every row is told apart, and the visible
        // text is in the name (WCAG 2.5.3).
        expect(accessibleName(triggers[0]!.element)).toBe("Open, P-7");

        await wrapper.findAll("td").find((cell) => cell.text() === "20")!.trigger("click");

        expect(hoisted.visit).not.toHaveBeenCalled();

        await triggers[0]!.trigger("click");

        expect(hoisted.visit.mock.lastCall?.[0]).toBe("/payments/7");
    });

    it("names a cell action by its label and the cell it shows", () => {
        const table = (label: string): OrielNode => ({
            type: "table",
            props: { id: "payments", columns: [{ key: "amount", label: "Amount", action: { type: "action", props: { label, action: "/payments/{key}/refund" } } }], rows: [{ _key: "7", amount: "10" }] },
        });

        const named = (label: string) => mount(OrielNodeRenderer, { props: { node: table(label) } }).get('[data-slot="table-cell-action"] button').element;

        expect(accessibleName(named("Refund"))).toBe("Refund, 10");
        // The name is the hidden label and the drawn content, so it holds the visible text even
        // where the label repeats it.
        expect(accessibleName(named("Refund 10"))).toBe("Refund 10, 10");
        expect(visibleText(named("Refund"))).toBe("10");
    });

    it("draws a default (primary) cell action in the cell's own text colour, not the solid button's foreground", () => {
        const button = (color?: string) =>
            mount(OrielNodeRenderer, {
                props: { node: { type: "table", props: { id: "payments", columns: [{ key: "amount", label: "Amount", action: { type: "action", props: { label: "Refund", action: "/p/{key}", ...(color === undefined ? {} : { color }) } } }], rows: [{ _key: "7", amount: "10" }] } } },
            }).get('[data-slot="table-cell-action"] button').classes();

        expect(button()).toContain("text-inherit");
        expect(button("primary")).toContain("text-inherit");
        // The positive control: a colour keeps its own text class.
        expect(button("danger")).toContain("text-destructive");
        expect(button("danger")).not.toContain("text-inherit");
    });
});

describe("record action text", () => {
    // The vendored button is whitespace-nowrap, which cut a long value in a stacked card; the button
    // takes its cell's white-space (nowrap in a table cell, normal in a stacked card or a wrap() column).
    it("takes the cell's white-space instead of the button's nowrap, and starts its lines", () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: paymentsTable([{ _key: "7", reference: "P-7", amount: "10", _recordAction: "open" }]) } });
        const classes = wrapper.get('[data-slot="table-record-action"] button').classes();

        expect(classes).toEqual(expect.arrayContaining(["[white-space:inherit]!", "text-start"]));
    });
});
