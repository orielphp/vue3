import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@inertiajs/vue3", () => ({ router: { get: vi.fn(), visit: vi.fn() } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { hashString } from "@/lib/hashString";

const BASE = {
    id: "members",
    columns: [
        { key: "name", label: "Name" },
        { key: "role", label: "Role", toggleable: true },
    ],
    rows: [{ _key: "1", name: "Ada Lovelace", role: "Admin" }],
    pagination: { page: 1, perPage: 10, total: 1, lastPage: 1, pageOptions: [10, 25, 50] },
};

const STORED = JSON.stringify({ order: ["name", "role"], hidden: ["role"] });

async function settledHeaders(props: Record<string, unknown>): Promise<string[]> {
    const wrapper = mount(OrielNodeRenderer, { props: { node: { type: "table", props } as OrielNode } });
    await wrapper.vm.$nextTick();

    return wrapper.findAll('[data-slot="table-head"]').map((head) => head.text());
}

beforeEach(() => {
    window.localStorage.clear();
    window.history.pushState({}, "", "/projects/1");
});

afterEach(() => {
    window.localStorage.clear();
    window.history.pushState({}, "", "/");
});

describe("the stored column preference key sent by the server (D19)", () => {
    it("reads one stored preference for a manager table on two record paths", async () => {
        window.localStorage.setItem("oriel:columns:7dea476f6bf2", STORED);
        const props = { ...BASE, columnManager: { key: "7dea476f6bf2" } };

        expect(await settledHeaders(props)).toEqual(["Name"]);

        window.history.pushState({}, "", "/projects/2");

        expect(await settledHeaders(props)).toEqual(["Name"]);
    });

    it("writes under the server's key, whichever record path it is drawn on", async () => {
        // A view's columns write through to the reader's own store: the cheapest real write path.
        const views = {
            items: [{ key: "mine", label: "Mine", default: true, columns: { order: ["role", "name"], hidden: ["role"] } }],
            save: { url: "/saved-views" },
            delete: { url: "/saved-views/{key}" },
            active: "mine",
        };

        await settledHeaders({ ...BASE, savedViews: views, columnManager: { key: "7dea476f6bf2" } });

        expect(Object.keys(window.localStorage)).toEqual(["oriel:columns:7dea476f6bf2"]);
    });

    it("does not share a preference between two tables with different keys on one page", async () => {
        window.localStorage.setItem("oriel:columns:aaaaaaaaaaaa", STORED);

        expect(await settledHeaders({ ...BASE, columnManager: { key: "aaaaaaaaaaaa" } })).toEqual(["Name"]);
        expect(await settledHeaders({ ...BASE, columnManager: { key: "bbbbbbbbbbbb" } })).toEqual(["Name", "Role"]);
    });

    it("keeps today's key for a node without the member, and does not read the server's key", async () => {
        window.localStorage.setItem("oriel:columns:7dea476f6bf2", STORED);

        expect(await settledHeaders(BASE)).toEqual(["Name", "Role"]);

        window.localStorage.setItem(`oriel:columns:${hashString("/projects/1::members")}`, STORED);

        expect(await settledHeaders(BASE)).toEqual(["Name"]);
        expect(await settledHeaders({ ...BASE, columnManager: { deferred: false } })).toEqual(["Name"]);
    });
});
