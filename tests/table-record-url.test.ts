import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ get: vi.fn(), visit: vi.fn(), open: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get, visit: hoisted.visit } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

const RECORD_URL_TABLE = {
    id: "members",
    columns: [{ key: "name", label: "Name" }],
    rows: [
        { _key: "1", name: "Ada Lovelace", _url: "/members/1" },
        { _key: "2", name: "Grace Hopper" },
    ],
    recordActions: [{ type: "action", props: { label: "View", url: "/members/{key}" } }],
    pagination: { page: 1, perPage: 10, total: 2, lastPage: 1, pageOptions: [10, 25, 50] },
};

// An avatar ImageColumn declared last but fixed(), so the reorderable table pins it to visible
// index 0. The row link must still ride the Name text column, not the pinned image.
const PINNED_AVATAR_TABLE = {
    id: "members",
    reorderableColumns: true,
    columns: [
        { key: "name", label: "Name" },
        { key: "email", label: "Email" },
        { key: "avatar", label: "Avatar", type: "image", fixed: true },
    ],
    rows: [{ _key: "1", name: "Ada Lovelace", email: "ada@x.com", avatar: { value: "/ada.png", alt: "Ada portrait" }, _url: "/members/1" }],
    pagination: { page: 1, perPage: 10, total: 1, lastPage: 1, pageOptions: [10, 25, 50] },
};

function renderTable(props: Record<string, unknown> = RECORD_URL_TABLE) {
    return mount(OrielNodeRenderer, { props: { node: { type: "table", props } as OrielNode } });
}

beforeEach(() => {
    hoisted.get.mockReset();
    hoisted.visit.mockReset();
    hoisted.open.mockReset();
    vi.stubGlobal("open", hoisted.open);
    window.history.replaceState({}, "", "/members");
});

describe("OrielTable record url", () => {
    it("renders the first cell of a navigable row as a real anchor to _url", () => {
        const wrapper = renderTable();
        const rows = wrapper.findAll('[data-slot="table-row"]');

        expect(rows[1]!.find("a").attributes("href")).toBe("/members/1");
    });

    it("anchors the row link on the first visible text column, not a pinned image column", () => {
        const wrapper = renderTable(PINNED_AVATAR_TABLE);
        const row = wrapper.findAll('[data-slot="table-row"]')[1]!;
        const anchor = row.get("a");

        // The single anchor wraps the Name cell (its text), never the avatar image.
        expect(anchor.attributes("href")).toBe("/members/1");
        expect(anchor.text()).toContain("Ada Lovelace");
        expect(anchor.find("img").exists()).toBe(false);
        expect(row.findAll("a").length).toBe(1);
        // The avatar image still renders, just outside any anchor.
        expect(row.find("img").exists()).toBe(true);
    });

    it("does not render an anchor for a row with no _url", () => {
        const wrapper = renderTable();
        const rows = wrapper.findAll('[data-slot="table-row"]');

        expect(rows[2]!.find("a").exists()).toBe(false);
    });

    it("navigates via the Inertia router when clicking a non-interactive cell in a navigable row", async () => {
        const wrapper = renderTable();
        const rows = wrapper.findAll('[data-slot="table-row"]');

        await rows[1]!.trigger("click");

        expect(hoisted.visit).toHaveBeenCalledWith("/members/1");
    });

    it("does not navigate when clicking a row with no _url", async () => {
        const wrapper = renderTable();
        const rows = wrapper.findAll('[data-slot="table-row"]');

        await rows[2]!.trigger("click");

        expect(hoisted.visit).not.toHaveBeenCalled();
    });

    it("navigates when clicking the anchor itself, preventing the default full navigation", async () => {
        const wrapper = renderTable();
        const anchor = wrapper.findAll('[data-slot="table-row"]')[1]!.get("a");

        await anchor.trigger("click");

        expect(hoisted.visit).toHaveBeenCalledWith("/members/1");
    });

    it("does not navigate the row when clicking the row-actions kebab or button, only fires the action", async () => {
        const wrapper = renderTable();
        const rowActionButton = wrapper.findAll('[data-slot="table-row"]')[1]!.get('[data-slot="table-row-actions"] button');

        await rowActionButton.trigger("click");

        expect(hoisted.visit).toHaveBeenCalledTimes(1);
        expect(hoisted.visit).toHaveBeenCalledWith("/members/1", expect.objectContaining({ onHttpException: expect.any(Function) }));
    });

    it("opens in a new tab via window.open instead of the router when recordUrlOpensInNewTab is set", async () => {
        const wrapper = renderTable({ ...RECORD_URL_TABLE, recordUrlOpensInNewTab: true });
        const rows = wrapper.findAll('[data-slot="table-row"]');

        await rows[1]!.trigger("click");

        expect(hoisted.open).toHaveBeenCalledWith("/members/1", "_blank", "noopener");
        expect(hoisted.visit).not.toHaveBeenCalled();
    });

    it("sets target and rel on the anchor when recordUrlOpensInNewTab is set", () => {
        const wrapper = renderTable({ ...RECORD_URL_TABLE, recordUrlOpensInNewTab: true });
        const anchor = wrapper.findAll('[data-slot="table-row"]')[1]!.get("a");

        expect(anchor.attributes("target")).toBe("_blank");
        expect(anchor.attributes("rel")).toBe("noopener noreferrer");
    });

    it("applies a clickable hover affordance only to navigable rows", () => {
        const wrapper = renderTable();
        const rows = wrapper.findAll('[data-slot="table-row"]');

        expect(rows[1]!.classes()).toContain("cursor-pointer");
        expect(rows[2]!.classes()).not.toContain("cursor-pointer");
    });
});
