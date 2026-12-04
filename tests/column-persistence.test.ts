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
import { inlineNotifications, resetInlineBag } from "@/lib/inlineBag";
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

describe("the column state sender's answers", () => {
    it("delivers the server's own toast from a saved layout, as the cell edit does", async () => {
        resetInlineBag();

        hoisted.respond = () => Promise.resolve({ status: 200, data: JSON.stringify({ oriel: { notifications: [{ id: "saved", title: "Saved", status: "success" }] } }), headers: {} });

        columnStateSender("/members/_oriel/columns/members", () => {})({ order: ["a"], hidden: [] });
        await flushPromises();

        expect(inlineNotifications().value.map((notification) => notification.id)).toEqual(["saved"]);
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

    // D37: a failed save speaks through the shared write failure function, as the cell edit and
    // the reorder do: expired, then the server's own toast alone when it sent one, then the throttle
    // and refusal strings, else the column save's own label with the 422's message as description.
    const SAVE_FAILED = "Could not save your column layout. It applies until you leave the page.";
    const EXPIRED = "Your session has expired. Reload the page and try again.";
    const THROTTLED = "Too many requests. Wait a moment and try again.";
    const FORBIDDEN = "You are not allowed to make that change.";
    const SERVER_TOAST = { oriel: { notifications: [{ id: "n", title: "From the server", status: "danger" }] } };

    it.each([
        ["validation", 422, { message: "Invalid.", errors: { columns: ["Bad columns."] } }, [SAVE_FAILED, { description: "Bad columns." }], false],
        ["expired", 419, {}, [EXPIRED], false],
        ["expired with a server toast", 419, SERVER_TOAST, [EXPIRED], true],
        ["throttled", 429, {}, [THROTTLED], false],
        ["throttled with a server toast", 429, SERVER_TOAST, undefined, true],
        ["forbidden", 403, {}, [FORBIDDEN], false],
        ["forbidden with a server toast", 403, SERVER_TOAST, undefined, true],
        ["fatal", 500, {}, [SAVE_FAILED, { description: undefined }], false],
        ["fatal with a server toast", 500, SERVER_TOAST, undefined, true],
    ])("says what the others say on a failed save: %s", async (_kind, status, body, expected, delivered) => {
        resetInlineBag();

        const error = vi.spyOn(toast, "error").mockImplementation(() => "");

        hoisted.respond = () => Promise.reject({ response: { status, data: JSON.stringify(body), headers: {} } });

        const wrapper = mount(OrielNodeRenderer, { attachTo: document.body, props: { node: tableNode() } });
        await flushPromises();

        const grip = wrapper.find('th[data-oriel-col-key="plan"] [data-oriel-reorder-handle]');
        await grip.trigger("keydown", { key: " " });
        await grip.trigger("keydown", { key: "ArrowLeft" });
        await wrapper.find('th[data-oriel-col-key="plan"] [data-oriel-reorder-handle]').trigger("keydown", { key: " " });
        await flushPromises();

        expect(error.mock.calls).toEqual(expected === undefined ? [] : [expected]);
        expect(inlineNotifications().value.map((notification) => notification.id)).toEqual(delivered ? ["n"] : []);
    });

    it("says the save failed, with no description, when the network is gone", async () => {
        const error = vi.spyOn(toast, "error").mockImplementation(() => "");

        hoisted.respond = () => Promise.reject(new Error("Network Error"));

        const wrapper = mount(OrielNodeRenderer, { attachTo: document.body, props: { node: tableNode() } });
        await flushPromises();

        const grip = wrapper.find('th[data-oriel-col-key="plan"] [data-oriel-reorder-handle]');
        await grip.trigger("keydown", { key: " " });
        await grip.trigger("keydown", { key: "ArrowLeft" });
        await wrapper.find('th[data-oriel-col-key="plan"] [data-oriel-reorder-handle]').trigger("keydown", { key: " " });
        await flushPromises();

        expect(error.mock.calls).toEqual([["Could not save your column layout. It applies until you leave the page.", { description: undefined }]]);
    });
});
