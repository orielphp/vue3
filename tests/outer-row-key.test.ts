import { router } from "@inertiajs/core";
import { flushPromises, mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

// A table inside a row modal names the outer row as well as its own, so the page can ask the
// outer row action about the outer row before it answers the inner one. The table's own node
// carries the outer placeholder as `record`, which the outer row's substitution already
// fills, and the table hands that key to every action of its rows that names its row.
vi.mock("@inertiajs/vue3", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@inertiajs/vue3")>();

    return {
        ...actual,
        usePage: () => ({ props: {} }),
        http: { getClient: () => ({ request: () => Promise.resolve({ status: 200, data: "{}", headers: {} }) }) },
    };
});

import type { OrielNode } from "@/index";
import { OrielNodeRenderer, useOrielModals } from "@/index";
import OrielModal from "@/components/OrielModal.vue";
import { type RowActionNode, substituteRowActionKey } from "@/lib/rowActions";
import { ACTION_SCOPE_PROP, REACTIVE_KEY, REACTIVE_OUTER_RECORD, REACTIVE_OUTER_RECORDS, REACTIVE_RECORD } from "@/protocol";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

const chrome = { close: "Close", loading: "Loading", fetchError: "Could not load.", fetchRetry: "Try again" };

const mounted: Array<ReturnType<typeof mount>> = [];

const spies = {} as { post: MockInstance<typeof router.post> };

beforeEach(() => {
    spies.post = vi.spyOn(router, "post").mockImplementation(() => {});
});

afterEach(() => {
    vi.restoreAllMocks();

    for (const wrapper of mounted.splice(0)) {
        wrapper.unmount();
    }

    useOrielModals().stack.value.splice(0);
    document.body.innerHTML = "";
});

function body(call: number): Record<string, unknown> {
    return (spies.post.mock.calls[call]![1] as Record<string, Record<string, unknown>>)[REACTIVE_KEY]!;
}

function respond(node: OrielNode | null, call = 0): void {
    const options = spies.post.mock.calls[call]![2] as {
        onBeforeUpdate: (page: { props: Record<string, unknown> }) => void;
        onSuccess?: (page: { props: Record<string, unknown> }) => void;
        onFinish?: () => void;
    };

    options.onBeforeUpdate({ props: { [ACTION_SCOPE_PROP]: node } });
    options.onSuccess?.({ props: { [ACTION_SCOPE_PROP]: node } });
    options.onFinish?.();
}

describe("substituteRowActionKey with the outer row's key", () => {
    const retitle = (): RowActionNode => ({
        type: "action",
        key: "retitle",
        props: { label: "Retitle", action: "/tasks/{key}/retitle", record: "{key}" },
        slots: {
            "modal-content": [
                { type: "action", key: "audit", props: { label: "Audit", record: "{key}" } },
                { type: "action", key: "open", props: { label: "Open", url: "/tasks/{key}" } },
            ],
        },
    });

    it("hands it to every node naming its row, through the modal's slots", () => {
        const result = substituteRowActionKey(retitle(), "7", "3");

        expect(result.props).toMatchObject({ record: "7", outerRecord: "3", action: "/tasks/7/retitle" });
        expect(result.slots?.["modal-content"]?.[0]?.props).toMatchObject({ record: "7", outerRecord: "3" });
    });

    it("hands it to no node that names no row", () => {
        const result = substituteRowActionKey(retitle(), "7", "3");

        expect(result.slots?.["modal-content"]?.[1]?.props).not.toHaveProperty("outerRecord");
    });

    it("carries none when the table names no outer row, the positive control's twin", () => {
        expect(substituteRowActionKey(retitle(), "7").props).not.toHaveProperty("outerRecord");
    });

    it("fills a table's own outer placeholder as the row's key, handing the table no outer key of its own", () => {
        const table: RowActionNode = { type: "table", props: { id: "tasks", record: "{key}" } };

        // Its path of rows (core ADR-0170) is the row it is drawn for, not an outer key.
        expect(substituteRowActionKey(table, "3", "1").props).toEqual({ id: "tasks", record: "3", outerRecords: ["3"] });
    });
});

describe("a row modal's round trips", () => {
    function retitleNode(): OrielNode {
        return {
            type: "action",
            key: "retitle",
            props: { label: "Retitle", action: "/tasks/7/retitle", reactive: "/projects/_oriel/reactive", record: "7", outerRecord: "3" },
        };
    }

    it("name the outer row beside their own, first and after the answer", async () => {
        mounted.push(mount(OrielModal, { props: { node: retitleNode(), chrome }, attachTo: document.body }));
        await flushPromises();

        expect(body(0)).toMatchObject({ [REACTIVE_RECORD]: "7", [REACTIVE_OUTER_RECORD]: "3" });

        respond({
            type: "action",
            key: "retitle",
            props: { label: "Retitle" },
            children: [{ type: "text-input", props: { name: "title", label: "Title", default: "Brief", live: true } }],
        });
        await nextTick();
        await flushPromises();

        const input = document.body.querySelector<HTMLInputElement>('[data-slot="input"]')!;

        input.value = "Brief 2";
        input.dispatchEvent(new Event("input"));
        await vi.waitFor(() => expect(spies.post).toHaveBeenCalledTimes(2));

        expect(body(1)).toMatchObject({ [REACTIVE_RECORD]: "7", [REACTIVE_OUTER_RECORD]: "3" });
    });

    it("hand the outer row to what the answer draws naming its row", async () => {
        mounted.push(mount(OrielModal, { props: { node: retitleNode(), chrome }, attachTo: document.body }));
        await flushPromises();

        respond({
            type: "action",
            key: "retitle",
            props: { label: "Retitle" },
            children: [{ type: "text-input", props: { name: "title", label: "Title" } }],
            slots: { "modal-content": [{ type: "action", key: "audit", props: { label: "Audit", action: "/tasks/{key}/audit", reactive: "/projects/_oriel/reactive", record: "{key}", opensAfterMount: true } }] },
        });
        await nextTick();
        await flushPromises();
        spies.post.mockClear();

        [...document.body.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.trim() === "Audit")!.click();
        await flushPromises();

        expect(body(0)).toMatchObject({ action: "audit", [REACTIVE_RECORD]: "7", [REACTIVE_OUTER_RECORD]: "3", mounting: true });
    });

    it("name every outer row, outermost first, on the form's round trips, as the call route's outer does", async () => {
        const deep = retitleNode();
        deep.props!.outerRecords = ["1", "3"];

        mounted.push(mount(OrielModal, { props: { node: deep, chrome }, attachTo: document.body }));
        await flushPromises();

        expect(body(0)).toMatchObject({ [REACTIVE_RECORD]: "7", [REACTIVE_OUTER_RECORDS]: ["1", "3"] });

        respond({
            type: "action",
            key: "retitle",
            props: { label: "Retitle" },
            children: [{ type: "text-input", props: { name: "title", label: "Title", default: "Brief", live: true } }],
        });
        await nextTick();
        await flushPromises();

        const input = document.body.querySelector<HTMLInputElement>('[data-slot="input"]')!;

        input.value = "Brief 2";
        input.dispatchEvent(new Event("input"));
        await vi.waitFor(() => expect(spies.post).toHaveBeenCalledTimes(2));

        expect(body(1)).toMatchObject({ [REACTIVE_RECORD]: "7", [REACTIVE_OUTER_RECORDS]: ["1", "3"] });
    });

    it("name every outer row on the mount pass of what the answer draws naming its row", async () => {
        const deep = retitleNode();
        deep.props!.outerRecords = ["1", "3"];

        mounted.push(mount(OrielModal, { props: { node: deep, chrome }, attachTo: document.body }));
        await flushPromises();

        respond({
            type: "action",
            key: "retitle",
            props: { label: "Retitle" },
            children: [{ type: "text-input", props: { name: "title", label: "Title" } }],
            slots: { "modal-content": [{ type: "action", key: "audit", props: { label: "Audit", action: "/tasks/{key}/audit", reactive: "/projects/_oriel/reactive", record: "{key}", opensAfterMount: true } }] },
        });
        await nextTick();
        await flushPromises();
        spies.post.mockClear();

        [...document.body.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.trim() === "Audit")!.click();
        await flushPromises();

        expect(body(0)).toMatchObject({ action: "audit", [REACTIVE_RECORD]: "7", [REACTIVE_OUTER_RECORDS]: ["1", "3"], mounting: true });
    });

    it("name no outer row from a modal whose table named none", async () => {
        const plain = retitleNode();
        delete plain.props!.outerRecord;

        mounted.push(mount(OrielModal, { props: { node: plain, chrome }, attachTo: document.body }));
        await flushPromises();

        expect(body(0)).toMatchObject({ [REACTIVE_RECORD]: "7" });
        expect(body(0)).not.toHaveProperty(REACTIVE_OUTER_RECORD);
        expect(body(0)).not.toHaveProperty(REACTIVE_OUTER_RECORDS);
    });
});

describe("a table naming the outer row", () => {
    const TASKS = {
        id: "tasks",
        columns: [{ key: "title", label: "Title" }],
        rows: [{ _key: "7", title: "Brief" }],
        recordActions: [
            { type: "action", key: "retitle", props: { label: "Retitle", action: "/tasks/{key}/retitle", reactive: "/projects/_oriel/reactive", record: "{key}" } },
            { type: "action", key: "nudge", props: { label: "Nudge", action: "/tasks/{key}/nudge", requiresConfirmation: true } },
        ],
        pagination: { page: 1, perPage: 10, total: 1, lastPage: 1, pageOptions: [10] },
    };

    function renderTable(props: Record<string, unknown>) {
        const wrapper = mount(OrielNodeRenderer, { props: { node: { type: "table", props } as OrielNode }, attachTo: document.body });

        mounted.push(wrapper);

        return wrapper;
    }

    it("hands it to the row actions that name their row", async () => {
        const wrapper = renderTable({ ...TASKS, record: "3" });

        await wrapper.findAll('[data-slot="table-row-actions"] button').find((button) => button.text() === "Retitle")!.trigger("click");

        expect(useOrielModals().stack.value[0]?.node.props).toMatchObject({ record: "7", outerRecord: "3" });
    });

    it("hands none to the row actions of a table naming no outer row", async () => {
        const wrapper = renderTable(TASKS);

        await wrapper.findAll('[data-slot="table-row-actions"] button').find((button) => button.text() === "Retitle")!.trigger("click");

        expect(useOrielModals().stack.value[0]?.node.props).toMatchObject({ record: "7" });
        expect(useOrielModals().stack.value[0]?.node.props).not.toHaveProperty("outerRecord");
    });
});

// Core names a table's action apart where a page action shares its key (`reactiveKey`, v5's table context), and every round trip names it so.
describe("an action named apart from its key", () => {
    it("names its round trips and its mount pass by reactiveKey, and by its key without one", async () => {
        const node: OrielNode = { type: "action", key: "rename", props: { label: "Rename", action: "/x", reactive: "/p/_oriel/reactive", reactiveKey: "table:rename", record: "7" } };
        mounted.push(mount(OrielModal, { props: { node, chrome }, attachTo: document.body }));
        await flushPromises();

        expect(body(0)).toMatchObject({ action: "table:rename", [REACTIVE_RECORD]: "7" });

        respond({ type: "action", key: "rename", props: { label: "Rename", reactiveKey: "table:rename" }, children: [{ type: "text-input", props: { name: "title", label: "Title", live: true } }] });
        await nextTick();
        await flushPromises();

        const input = document.body.querySelector<HTMLInputElement>('[data-slot="input"]')!;
        input.value = "x";
        input.dispatchEvent(new Event("input"));
        await vi.waitFor(() => expect(spies.post).toHaveBeenCalledTimes(2));

        expect(body(1)).toMatchObject({ action: "table:rename" });

        respond({
            type: "action",
            key: "rename",
            props: { label: "Rename", reactiveKey: "table:rename" },
            children: [{ type: "text-input", props: { name: "title", label: "Title" } }],
            slots: { "modal-content": [{ type: "action", key: "audit", props: { label: "Audit", action: "/a", reactive: "/p/_oriel/reactive", reactiveKey: "table:audit", record: "{key}", opensAfterMount: true } }, { type: "action", key: "peek", props: { label: "Peek", action: "/b", reactive: "/p/_oriel/reactive", record: "{key}", opensAfterMount: true } }] },
        }, 1);
        await nextTick();
        await flushPromises();
        spies.post.mockClear();

        [...document.body.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.trim() === "Audit")!.click();
        await flushPromises();
        expect(body(0)).toMatchObject({ action: "table:audit", mounting: true });

        [...document.body.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.trim() === "Peek")!.click();
        await flushPromises();
        expect(body(1)).toMatchObject({ action: "peek", mounting: true });
    });
});

