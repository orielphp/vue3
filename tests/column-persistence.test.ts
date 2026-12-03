import { flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "vue-sonner";

const hoisted = vi.hoisted(() => ({
    requests: [] as { method: string; url: string; data: unknown }[],
    respond: (): Promise<unknown> => Promise.resolve({ status: 204, data: "", headers: {} }),
}));

vi.mock("@inertiajs/vue3", () => ({
    router: { get: vi.fn() },
    http: {
        getClient: () => ({
            request: (config: { method: string; url: string; data?: string }) => {
                hoisted.requests.push({ method: config.method, url: config.url, data: config.data === undefined ? undefined : JSON.parse(config.data) });

                return hoisted.respond();
            },
        }),
    },
    usePage: () => ({ props: {} }),
}));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { type ManagerColumn, type PersistedState, useColumnManager } from "@/composables/orielColumnManager";
import { columnStateSender } from "@/lib/columnPersistence";
import type { TableTr } from "@/lib/tableTranslations";

const tr: TableTr = (_key, fallback) => fallback;
const COLUMNS: ManagerColumn[] = [{ key: "name" }, { key: "email", toggleable: true }, { key: "plan", toggleable: true }];

beforeEach(() => {
    hoisted.requests = [];
    hoisted.respond = () => Promise.resolve({ status: 204, data: "", headers: {} });
    window.localStorage.clear();
});

describe("a column manager kept by the host", () => {
    function hostManager(state?: PersistedState) {
        const saved: PersistedState[] = [];
        const manager = useColumnManager(ref(COLUMNS), tr, { tableId: "t", reorderable: true, persisted: { state, save: (next) => saved.push(next) } });

        return { manager, saved };
    }

    it("hydrates from the host's state and tells it nothing it already holds", async () => {
        const { manager, saved } = hostManager({ order: ["plan", "name", "email"], hidden: ["email"] });

        manager.hydrate();
        await flushPromises();

        expect(manager.orderedColumns.value.map((column) => column.key)).toEqual(["plan", "name", "email"]);
        expect(manager.isHidden("email")).toBe(true);
        expect(saved).toEqual([]);
    });

    it("sends one state per change, a reset's two writes included, and never touches localStorage", async () => {
        const { manager, saved } = hostManager();

        manager.hydrate();
        manager.toggle("plan");
        await flushPromises();
        manager.move("plan", "name");
        manager.reset();
        await flushPromises();

        expect(saved).toEqual([
            { order: ["name", "email", "plan"], hidden: ["plan"] },
            { order: ["name", "email", "plan"], hidden: [] },
        ]);
        expect(window.localStorage.length).toBe(0);
    });

    it("keeps using localStorage when the host keeps nothing, the positive control", async () => {
        const manager = useColumnManager(ref(COLUMNS), tr, { tableId: "t", reorderable: true });

        manager.hydrate();
        manager.toggle("plan");
        await flushPromises();

        expect(window.localStorage.getItem("oriel:columns:t")).toContain("plan");
    });
});

describe("the column state sender", () => {
    it("sends one request at a time and only the latest state waiting behind it", async () => {
        let release: () => void = () => {};

        hoisted.respond = () => new Promise((resolve) => {
            release = () => resolve({ status: 204, data: "", headers: {} });
        });

        const send = columnStateSender("/members/_oriel/columns/members", () => {});

        send({ order: ["a"], hidden: [] });
        send({ order: ["b"], hidden: [] });
        send({ order: ["c"], hidden: [] });

        expect(hoisted.requests).toHaveLength(1);

        release();
        await flushPromises();

        expect(hoisted.requests.map((request) => request.data)).toEqual([
            { columns: { order: ["a"], hidden: [] } },
            { columns: { order: ["c"], hidden: [] } },
        ]);
    });
});

describe("a table that persists its columns", () => {
    function tableNode(): OrielNode {
        return {
            type: "table",
            props: {
                id: "members",
                columns: [{ key: "name", label: "Name" }, { key: "email", label: "Email", toggleable: true }, { key: "plan", label: "Plan", toggleable: true }],
                reorderableColumns: true,
                columnManager: { persist: { url: "/members/_oriel/columns/members", state: { order: ["name", "plan", "email"], hidden: ["email"] } } },
                rows: [{ _key: "1", name: "Ada", email: "ada@example.com", plan: "Pro" }],
            },
        } as OrielNode;
    }

    it("draws the host's layout on mount without a request", async () => {
        const wrapper = mount(OrielNodeRenderer, { attachTo: document.body, props: { node: tableNode() } });
        await flushPromises();

        expect(wrapper.findAll("th[data-oriel-col]").map((cell) => cell.attributes("data-oriel-col-key"))).toEqual(["name", "plan"]);
        expect(hoisted.requests).toEqual([]);
    });

    it("posts the reader's new order to the page's columns endpoint after a keyboard move", async () => {
        const wrapper = mount(OrielNodeRenderer, { attachTo: document.body, props: { node: tableNode() } });
        await flushPromises();

        const grip = wrapper.find('th[data-oriel-col-key="plan"] [data-oriel-reorder-handle]');
        await grip.trigger("keydown", { key: " " });
        await grip.trigger("keydown", { key: "ArrowLeft" });
        await wrapper.find('th[data-oriel-col-key="plan"] [data-oriel-reorder-handle]').trigger("keydown", { key: " " });
        await flushPromises();

        expect(hoisted.requests).toEqual([
            { method: "post", url: "/members/_oriel/columns/members", data: { columns: { order: ["plan", "name", "email"], hidden: ["email"] } } },
        ]);
    });

    // What the reader is told when the save fails. Column state has its own answers: only an
    // expired session is named, every other kind (a refusal and a throttle included) says the
    // layout applies until the reader leaves, and a server toast is not delivered at all.
    it.each([
        ["validation", 422, {}, "Could not save your column layout. It applies until you leave the page."],
        ["expired", 419, {}, "Your session has expired. Reload the page and try again."],
        ["throttled", 429, {}, "Could not save your column layout. It applies until you leave the page."],
        ["forbidden", 403, {}, "Could not save your column layout. It applies until you leave the page."],
        ["forbidden with a server toast", 403, { oriel: { notifications: [{ id: "n", title: "From the server", status: "danger" }] } }, "Could not save your column layout. It applies until you leave the page."],
        ["fatal", 500, {}, "Could not save your column layout. It applies until you leave the page."],
    ])("says one thing on a failed save: %s", async (_kind, status, body, expected) => {
        const error = vi.spyOn(toast, "error").mockImplementation(() => "");

        hoisted.respond = () => Promise.reject({ response: { status, data: JSON.stringify(body), headers: {} } });

        const wrapper = mount(OrielNodeRenderer, { attachTo: document.body, props: { node: tableNode() } });
        await flushPromises();

        const grip = wrapper.find('th[data-oriel-col-key="plan"] [data-oriel-reorder-handle]');
        await grip.trigger("keydown", { key: " " });
        await grip.trigger("keydown", { key: "ArrowLeft" });
        await wrapper.find('th[data-oriel-col-key="plan"] [data-oriel-reorder-handle]').trigger("keydown", { key: " " });
        await flushPromises();

        expect(error.mock.calls).toEqual([[expected]]);
    });

    it("says the layout applies until the reader leaves when the network is gone", async () => {
        const error = vi.spyOn(toast, "error").mockImplementation(() => "");

        hoisted.respond = () => Promise.reject(new Error("Network Error"));

        const wrapper = mount(OrielNodeRenderer, { attachTo: document.body, props: { node: tableNode() } });
        await flushPromises();

        const grip = wrapper.find('th[data-oriel-col-key="plan"] [data-oriel-reorder-handle]');
        await grip.trigger("keydown", { key: " " });
        await grip.trigger("keydown", { key: "ArrowLeft" });
        await wrapper.find('th[data-oriel-col-key="plan"] [data-oriel-reorder-handle]').trigger("keydown", { key: " " });
        await flushPromises();

        expect(error.mock.calls).toEqual([["Could not save your column layout. It applies until you leave the page."]]);
    });
});
