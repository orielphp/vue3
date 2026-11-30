import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ get: vi.fn(), visit: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get, visit: hoisted.visit } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { confirmationSlots, type RowActionNode, substituteOuterRows, substituteRowActionKey } from "@/lib/rowActions";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

/*
 * Core ADR-0170 amendment: every action of a table drawn inside a row's modal is called with the key
 * of every row on the path, outermost first, as the `{outer}` its url carries. The outer row's
 * substitution hands the table it draws that list with its own row appended, and the table fills
 * `{outer}` in each action it holds.
 */
const CALL = "/p/_oriel/call";
const outer = (keys: string[]): string => encodeURIComponent(JSON.stringify(keys));

function innerTable(extra: Record<string, unknown> = {}): OrielNode {
    return {
        type: "table",
        props: {
            id: "inner",
            columns: [{ key: "name", label: "Name" }],
            rows: [{ _key: "7", name: "Brief" }],
            recordActions: [{ type: "action", key: "row", props: { label: "Row", action: `${CALL}/row/{key}?outer={outer}` } }],
            headerActions: [{ type: "action", key: "head", props: { label: "Head", action: `${CALL}/head?outer={outer}` } }],
            emptyStateActions: [],
            pagination: { page: 1, perPage: 10, total: 1, lastPage: 1, pageOptions: [10] },
            ...extra,
        },
    };
}

async function clickVisit(wrapper: ReturnType<typeof mount>, label: string): Promise<unknown> {
    hoisted.visit.mockClear();
    await wrapper.findAll("button").find((button) => button.text() === label)!.trigger("click");

    return hoisted.visit.mock.lastCall?.[0];
}

beforeEach(() => {
    hoisted.visit.mockReset();
    window.history.replaceState({}, "", "/p");
});

afterEach(() => {
    document.body.innerHTML = "";
});

describe("the outer rows of a table inside a row modal", () => {
    const opener = (): RowActionNode => ({
        type: "action",
        key: "open",
        props: { label: "Open", action: `${CALL}/open/{key}` },
        slots: { "modal-content": [{ type: "section", props: {}, children: [innerTable() as RowActionNode] }] },
    });

    it("hands the table the outer row's key, and a deeper table the whole path", () => {
        const table = substituteRowActionKey(opener(), "3").slots!["modal-content"]![0]!.children![0]!;

        expect(table.props.outerRecords).toEqual(["3"]);
        // The table's own actions keep their placeholder for the table to fill.
        expect((table.props.headerActions as RowActionNode[])[0]!.props.action).toBe(`${CALL}/head?outer={outer}`);

        const deeper = substituteRowActionKey({ ...opener(), props: { ...opener().props, outerRecords: ["1"] } }, "3").slots!["modal-content"]![0]!.children![0]!;

        expect(deeper.props.outerRecords).toEqual(["1", "3"]);
    });

    it("fills {outer} in a row action and what its modal draws, and leaves a url without one alone", () => {
        const row: RowActionNode = {
            type: "action",
            key: "row",
            props: { label: "Row", action: `${CALL}/row/{key}?outer={outer}` },
            slots: { "modal-footer": [{ type: "action", key: "foot", props: { label: "Foot", action: `${CALL}/foot/{key}?outer={outer}` } }] },
        };
        const result = substituteRowActionKey(row, "7", undefined, undefined, undefined, ["1", "3"]);

        expect(result.props.action).toBe(`${CALL}/row/7?outer=${outer(["1", "3"])}`);
        expect(result.props.outerRecords).toEqual(["1", "3"]);
        expect(result.slots!["modal-footer"]![0]!.props.action).toBe(`${CALL}/foot/7?outer=${outer(["1", "3"])}`);
        expect(substituteRowActionKey(row, "7").props.action).toBe(`${CALL}/row/7?outer={outer}`);
        expect(substituteOuterRows({ type: "action", props: { label: "Plain", action: `${CALL}/plain` } }, ["1"]).props.action).toBe(`${CALL}/plain`);
    });

    it("fills {outer} in a confirmation's slots from its own path", () => {
        const node: RowActionNode = { type: "action", key: "row", props: { record: "7", outerRecords: ["3"] } };
        const answer: RowActionNode = { type: "action", props: {}, slots: { "modal-footer": [{ type: "action", props: { label: "Foot", action: `${CALL}/foot/{key}?outer={outer}` } }] } };

        expect(confirmationSlots(node, answer)!["modal-footer"]![0]!.props.action).toBe(`${CALL}/foot/7?outer=${outer(["3"])}`);
    });

    it("posts a header, row and toolbar action of the table with its outer rows", async () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: innerTable({
                    outerRecords: ["1", "3"],
                    toolbarActions: [{ type: "action", key: "tool", props: { label: "Tool", action: `${CALL}/tool?outer={outer}` } }],
                }),
            },
            attachTo: document.body,
        });

        expect(await clickVisit(wrapper, "Head")).toBe(`${CALL}/head?outer=${outer(["1", "3"])}`);
        expect(await clickVisit(wrapper, "Row")).toBe(`${CALL}/row/7?outer=${outer(["1", "3"])}`);
        expect(await clickVisit(wrapper, "Tool")).toBe(`${CALL}/tool?outer=${outer(["1", "3"])}`);

        wrapper.unmount();
    });
});
