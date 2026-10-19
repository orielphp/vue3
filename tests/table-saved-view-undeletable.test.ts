import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ get: vi.fn(), visit: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get, visit: hoisted.visit } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

const BASE = {
    id: "members",
    columns: [{ key: "name", label: "Name" }],
    rows: [{ _key: "1", name: "Ada Lovelace" }],
    pagination: { page: 1, perPage: 10, total: 1, lastPage: 1, pageOptions: [10, 25, 50] },
};

// The server marks the views the authorization closure refuses this reader, so the picker draws a
// delete control for the others and none for them.
const VIEWS = {
    items: [
        { key: "mine", label: "Mine" },
        { key: "theirs", label: "Theirs", shared: true as const, undeletable: true as const },
    ],
    delete: { url: "/saved-views/{key}" },
};

const attached: { unmount: () => void }[] = [];

async function openPicker(savedViews: Record<string, unknown>) {
    const wrapper = mount(OrielNodeRenderer, {
        attachTo: document.body,
        props: { node: { type: "table", props: { ...BASE, savedViews } } as OrielNode },
    });

    attached.push(wrapper);

    const trigger = wrapper.find('[data-slot="table-saved-views-trigger"]');
    await trigger.trigger("pointerdown", { button: 0 });
    await trigger.trigger("click");
    await new Promise((resolve) => setTimeout(resolve, 20));

    return wrapper;
}

function deleteKeys(): (string | null)[] {
    return [...document.querySelectorAll<HTMLElement>('[data-slot="table-saved-view-delete"]')].map((control) =>
        control.getAttribute("data-view-key"),
    );
}

beforeEach(() => {
    hoisted.visit.mockReset();
    window.history.replaceState({}, "", "/members");
});

afterEach(() => {
    while (attached.length > 0) {
        attached.pop()!.unmount();
    }
});

describe("saved views delete control", () => {
    it("is drawn for a view the reader may delete and omitted for one the server marked undeletable", async () => {
        await openPicker(VIEWS);

        expect(deleteKeys()).toEqual(["mine"]);

        // Both rows are still offered for applying, so the omission is the delete control only.
        const rows = [...document.querySelectorAll<HTMLElement>('[data-slot="table-saved-view"]')].map((row) => row.getAttribute("data-view-key"));

        expect(rows).toEqual(["mine", "theirs"]);
    });

    it("is drawn for every view when none is marked", async () => {
        await openPicker({ ...VIEWS, items: [{ key: "mine", label: "Mine" }, { key: "theirs", label: "Theirs", shared: true as const }] });

        expect(deleteKeys()).toEqual(["mine", "theirs"]);
    });

    it("is drawn nowhere without a delete endpoint, marked or not", async () => {
        await openPicker({ items: VIEWS.items, save: { url: "/saved-views" } });

        expect(deleteKeys()).toEqual([]);
    });
});
