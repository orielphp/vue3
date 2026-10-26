import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ get: vi.fn(), visit: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get, visit: hoisted.visit } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { substituteRowActionKey } from "@/lib/rowActions";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

/**
 * The reserved row key `_actionUrls`: a row action whose url() closure reads the record carries no
 * url on its node, and each row names the url its record resolved, by the action's `key`. A
 * `{key}` template beside it is still filled from the row key.
 */
function methodsTable(rows: Record<string, unknown>[]): OrielNode {
    return {
        type: "table",
        props: {
            id: "methods",
            columns: [{ key: "name", label: "Name" }],
            recordActions: [
                { type: "action", key: "edit", props: { label: "Edit" } },
                { type: "action", props: { label: "View", url: "/methods/{key}" } },
            ],
            rows,
        },
    };
}

/** The urls a row's action buttons visit, in order, read off the request each click makes. */
async function rowVisits(wrapper: ReturnType<typeof mount>, index: number): Promise<unknown[]> {
    const visits: unknown[] = [];

    for (const button of wrapper.findAll('[data-slot="table-row-actions"]')[index]!.findAll("button")) {
        hoisted.visit.mockClear();
        await button.trigger("click");
        visits.push(hoisted.visit.mock.lastCall?.[0]);
    }

    return visits;
}

beforeEach(() => {
    hoisted.visit.mockReset();
    window.history.replaceState({}, "", "/methods");
});

describe("per-row action urls", () => {
    it("visits each row's own resolved url and still fills the {key} template", async () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: methodsTable([
                    { _key: "1", name: "Card", _actionUrls: { edit: "/methods/card-x1/edit" } },
                    { _key: "2", name: "Invoice", _actionUrls: { edit: "/methods/invoice-y2/edit" } },
                ]),
            },
        });

        expect(await rowVisits(wrapper, 0)).toEqual(["/methods/card-x1/edit", "/methods/1"]);
        expect(await rowVisits(wrapper, 1)).toEqual(["/methods/invoice-y2/edit", "/methods/2"]);
    });

    it("reaches an action inside a group, and leaves an unnamed action as its template", () => {
        const group = {
            type: "action-group",
            props: {},
            children: [
                { type: "action", key: "edit", props: { label: "Edit" } },
                { type: "action", key: "view", props: { label: "View", url: "/m/{key}" } },
            ],
        };

        const substituted = substituteRowActionKey(group, "7", undefined, { edit: "/m/slug-7/edit" });

        expect(substituted.children?.map((child) => child.props.url)).toEqual(["/m/slug-7/edit", "/m/7"]);
        expect(group.children[0]!.props).not.toHaveProperty("url");
    });
});
