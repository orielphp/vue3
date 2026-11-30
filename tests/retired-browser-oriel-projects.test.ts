import { flushPromises, mount } from "@vue/test-utils";
import { User } from "@lucide/vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ get: vi.fn(), visit: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get, visit: hoisted.visit }, usePage: () => ({ props: {} }) }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer, registerIcons } from "@/index";
import { installConsoleGuard } from "./console-guard";

// Lower homes for properties the playground's OrielProjectsTest browser file proved in Chromium,
// on the project list's own columns: the name carrying the row link, the owner's per-cell url()
// and the archive column's confirming cell action.

installConsoleGuard();

const PROJECTS_TABLE = {
    id: "projects",
    columns: [
        { key: "name", label: "Name" },
        { key: "owner.name", label: "Owner", urlPerRecord: true },
        {
            key: "archived_at",
            label: "Archive",
            action: {
                type: "action",
                key: "Archive this project",
                props: {
                    label: "Archive this project",
                    action: "/oriel-projects/{key}/archive",
                    color: "danger",
                    confirm: true,
                    modal: { heading: "Archive this project?", description: "It disappears from the active list. You can restore it later." },
                },
            },
        },
    ],
    rows: [
        {
            _key: "7",
            _url: "/oriel-projects/7",
            name: "Wire protocol v2",
            "owner.name": { value: "Ada Lovelace", url: "/oriel-users?search=Ada%20Lovelace" },
            archived_at: "Archive",
        },
    ],
    pagination: { page: 1, perPage: 10, total: 1, lastPage: 1, pageOptions: [10, 25, 50] },
};

/** What a click would leave the browser to do: the anchor it follows, read after every handler ran. */
let followed: { href: string | null; prevented: boolean } | null = null;
const follow = (event: Event) => {
    const anchor = (event.target as Element).closest("a");
    followed = { href: anchor?.getAttribute("href") ?? null, prevented: event.defaultPrevented };
    event.preventDefault();
};

beforeEach(() => {
    hoisted.visit.mockReset();
    followed = null;
    window.history.replaceState({}, "", "/oriel-projects");
    document.addEventListener("click", follow);
});

afterEach(() => {
    document.removeEventListener("click", follow);
    document.body.innerHTML = "";
});

const mountTable = () => mount(OrielNodeRenderer, { props: { node: { type: "table", props: PROJECTS_TABLE } as OrielNode }, attachTo: document.body });

describe("the project list's cells (OrielProjectsTest)", () => {
    it("navigates through a cell link while the row link still works elsewhere", async () => {
        const wrapper = mountTable();

        const cellLink = wrapper.get('[data-slot="table-cell-link"]');
        await cellLink.trigger("click");

        // The cell link goes to its own destination, followed natively, and the row does not visit.
        expect(followed).toEqual({ href: "/oriel-users?search=Ada%20Lovelace", prevented: false });
        expect(hoisted.visit).not.toHaveBeenCalled();

        // The row anchor still rides the name column, and reaches the view page.
        const rowLink = wrapper.get('[data-slot="table-row-link"]');
        expect(rowLink.text()).toBe("Wire protocol v2");
        await rowLink.trigger("click");

        expect(hoisted.visit).toHaveBeenCalledTimes(1);
        expect(hoisted.visit.mock.calls[0]?.[0]).toBe("/oriel-projects/7");

        wrapper.unmount();
    });

    it("fires a cell action through its confirmation without navigating the row", async () => {
        const wrapper = mountTable();

        await wrapper.get('[data-slot="table-cell-action"] button').trigger("click");
        await flushPromises();

        expect(document.body.querySelector('[data-slot="alert-dialog-title"]')?.textContent).toContain("Archive this project?");
        expect(hoisted.visit).not.toHaveBeenCalled();

        document.body.querySelector<HTMLElement>('[data-slot="alert-dialog-action"]')!.click();
        await flushPromises();

        // One request, the action's own post for this row, and never the row's visit.
        expect(hoisted.visit).toHaveBeenCalledTimes(1);
        expect(hoisted.visit.mock.calls[0]?.[0]).toBe("/oriel-projects/7/archive");
        expect(hoisted.visit.mock.calls[0]?.[1]).toMatchObject({ method: "post" });

        wrapper.unmount();
    });
});

describe("the project view's owner entry (OrielProjectsTest)", () => {
    it("draws the owner entry's user icon, which the playground registers", async () => {
        registerIcons({ user: User });
        const node: OrielNode = { type: "text-entry", props: { label: "Owner", value: "Ada Lovelace", icon: "user", copyable: true, copyMessage: "Owner name copied" } };
        mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });
        await flushPromises();

        const classes = Array.from(document.body.querySelectorAll('[data-slot="entry-value"]'))
            .filter((el) => el.textContent?.includes("Ada Lovelace"))
            .flatMap((el) => Array.from(el.querySelectorAll("svg")).map((svg) => svg.getAttribute("class") ?? ""));

        expect(classes.join(" ")).toContain("lucide-user");
    });
});

/** OrielProjectsTest "navigates through a cell link while the row link still works elsewhere", the column manager reveal it starts with. */
describe("a cell link on a column revealed through the column manager", () => {
    it("draws the per-cell anchor again once the hidden column is turned on and applied", async () => {
        localStorage.clear();
        const table = {
            ...PROJECTS_TABLE,
            columns: PROJECTS_TABLE.columns.map((column) => (column.key === "owner.name" ? { ...column, toggleable: true, toggledHiddenByDefault: true } : column)),
        };
        const wrapper = mount(OrielNodeRenderer, { props: { node: { type: "table", props: table } as OrielNode }, attachTo: document.body });

        expect(wrapper.find('[data-slot="table-cell-link"]').exists()).toBe(false);

        const trigger = wrapper.get('[data-slot="table-column-manager-trigger"]');
        await trigger.trigger("pointerdown", { button: 0 });
        await trigger.trigger("click");
        await new Promise((resolve) => setTimeout(resolve, 20));

        const surface = document.querySelector('[data-slot="table-column-manager"]')!;
        const toggle = surface.querySelector<HTMLElement>('[data-slot="table-column-toggle"][data-column-key="owner.name"]')!;
        (toggle.matches("[aria-checked]") ? toggle : toggle.querySelector<HTMLElement>("[aria-checked]")!).click();
        await new Promise((resolve) => setTimeout(resolve, 10));
        surface.querySelector<HTMLElement>('[data-slot="table-column-manager-apply"]')?.click();
        await new Promise((resolve) => setTimeout(resolve, 10));
        await flushPromises();

        const cellLink = wrapper.get('[data-slot="table-cell-link"]');
        expect(cellLink.text()).toBe("Ada Lovelace");
        await cellLink.trigger("click");

        expect(followed).toEqual({ href: "/oriel-users?search=Ada%20Lovelace", prevented: false });
        expect(hoisted.visit).not.toHaveBeenCalled();
        wrapper.unmount();
    });
});
