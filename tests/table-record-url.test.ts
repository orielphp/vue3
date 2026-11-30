import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ get: vi.fn(), visit: vi.fn(), open: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get, visit: hoisted.visit }, usePage: () => ({ props: {} }) }));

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

    // Playground OrielUsersTest "does not navigate the row when clicking the row-actions kebab trigger".
    it("does not navigate the row when its row actions menu trigger is clicked", async () => {
        const wrapper = renderTable({
            ...RECORD_URL_TABLE,
            recordActions: [{ type: "action-group", props: { translations: { openMenu: "Open menu" } }, children: [{ type: "action", props: { label: "Send reminder", action: "/remind/{key}" } }] }],
        });
        const trigger = wrapper.findAll('[data-slot="table-row"]')[1]!.get('[aria-label="Open menu"]');

        await trigger.trigger("click");
        await flushPromises();

        // The browser test's own property: the menu opened, and the row did not navigate.
        expect(Array.from(document.body.querySelectorAll('[data-slot="dropdown-menu-item"]')).map((item) => item.textContent?.trim())).toEqual(["Send reminder"]);
        expect(hoisted.visit).not.toHaveBeenCalled();

        wrapper.unmount();
    });

    // Playground OrielProjectsTest "does not navigate the row when an editable cell is clicked".
    it("does not navigate the row when an editable text cell or toggle cell is clicked", async () => {
        const wrapper = renderTable({
            ...RECORD_URL_TABLE,
            columns: [
                { key: "name", label: "Name" },
                { key: "estimate", label: "Estimate", type: "text-input", editable: { url: "/members/{key}/cell" } },
                { key: "active", label: "Active", type: "toggle", editable: { url: "/members/cell" } },
            ],
            rows: [{ _key: "1", name: "Ada Lovelace", estimate: { value: "3" }, active: { value: true }, _url: "/members/1" }],
        });
        const row = wrapper.findAll('[data-slot="table-row"]')[1]!;

        await row.get('[data-slot="table-edit-input"]').trigger("click");
        await row.get('[data-slot="table-edit-toggle"]').trigger("click");

        expect(hoisted.visit).not.toHaveBeenCalledWith("/members/1");
        expect(hoisted.visit).not.toHaveBeenCalledWith("/members/1", expect.anything());

        // The positive control: a plain cell in the same row navigates.
        await row.findAll("td").find((cell) => cell.text().includes("Ada Lovelace"))!.trigger("click");

        expect(hoisted.visit).toHaveBeenCalledWith("/members/1");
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
