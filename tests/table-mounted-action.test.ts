import { router } from "@inertiajs/core";
import { mount } from "@vue/test-utils";
import { defineComponent, h, nextTick, ref } from "vue";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useOrielModals } from "@/composables/orielModals";
import { type MountedRecordAction, useOrielTableMountedAction } from "@/composables/orielTableMountedAction";
import type { RowActionNode } from "@/lib/rowActions";

// v5's `?tableAction=view&tableActionRecord=7` (core ADR-0168): the server answers the row, the
// table opens its action's modal once, and the modal's close takes the parameters off the address.
const view: RowActionNode = {
    type: "action",
    key: "view",
    props: { label: "View", record: "{key}" },
    children: [{ type: "text-entry", props: { name: "name" } }],
};
// The core ViewAction reads its record on a mount pass, so it opens only on that pass's answer.
const viewAfterMount: RowActionNode = {
    type: "action",
    key: "read",
    props: { label: "View", record: "{key}", reactive: "/categories/_oriel/reactive", opensAfterMount: true },
};
const ping: RowActionNode = { type: "action", key: "ping", props: { label: "Ping", action: "/ping/{key}", confirm: true } };

function host(answer: MountedRecordAction | undefined) {
    const mounted = ref(answer);
    let opened: ReturnType<typeof useOrielTableMountedAction> | undefined;
    const wrapper = mount(
        defineComponent({
            setup() {
                opened = useOrielTableMountedAction(() => mounted.value, () => [view, viewAfterMount, ping], () => undefined);

                return () => h("div");
            },
        }),
    );

    return { mounted, wrapper, opened: opened! };
}

afterEach(() => {
    vi.restoreAllMocks();
    useOrielModals().closeAll();
    window.history.replaceState(null, "", "/");
});

describe("a row action the address opens", () => {
    it("opens the named action's modal for the answered row, once", async () => {
        const { mounted } = host({ action: "view", row: { _key: "7" } });
        const { stack } = useOrielModals();

        expect(stack.value).toHaveLength(1);
        expect(stack.value[0]?.node.props?.record).toBe("7");

        mounted.value = { action: "view", row: { _key: "7" } };
        await nextTick();

        expect(stack.value).toHaveLength(1);
    });

    it("opens an action that reads its record on a mount pass with that pass's answer, as its click does", () => {
        const post = vi.spyOn(router, "post").mockImplementation(() => {});

        host({ action: "read", row: { _key: "7" } });
        const { stack } = useOrielModals();

        expect(stack.value).toHaveLength(0);
        expect(post).toHaveBeenCalledTimes(1);

        const [url, body, options] = post.mock.calls[0] as unknown as [string, Record<string, Record<string, unknown>>, { onBeforeUpdate: (page: unknown) => void; onFinish: () => void }];
        const answer = { type: "action", key: "read", props: { label: "View", record: "7" }, children: [{ type: "text-entry", props: { name: "name" } }] };

        expect(url).toBe("/categories/_oriel/reactive");
        expect(Object.values(body)[0]).toMatchObject({ action: "read", record: "7" });

        options.onBeforeUpdate({ props: { actionScope: answer } });
        options.onFinish();

        expect(stack.value).toHaveLength(1);
        expect(stack.value[0]?.mounted).toEqual(answer);
    });

    // Core ADR-0168 amendment 3: the link's tableActionArguments, sealed by the server, ride the opened action's request.
    it("carries the link's sealed arguments on the action it opens, a modal or a confirmation", () => {
        host({ action: "view", row: { _key: "7" }, arguments: "sealed-link" });

        expect(useOrielModals().stack.value[0]?.node.props?.arguments).toBe("sealed-link");

        useOrielModals().closeAll();

        const { opened } = host({ action: "ping", row: { _key: "7" }, arguments: "sealed-link" });

        expect(opened.confirming.value?.props.arguments).toBe("sealed-link");
        expect(view.props.arguments).toBeUndefined();
        expect(ping.props.arguments).toBeUndefined();
    });

    it("opens the node the server drew with the link's arguments, its heading and fill reading them, in place of the row's", () => {
        const drawn = { type: "action", key: "view", props: { label: "View", record: "{key}", arguments: "sealed-link", modal: { heading: "Ship 5" } }, children: [{ type: "text-entry", props: { name: "qty" } }] };

        host({ action: "view", row: { _key: "7" }, arguments: "sealed-link", node: drawn });

        const opened = useOrielModals().stack.value[0]?.node;

        expect(opened?.props?.modal).toEqual({ heading: "Ship 5" });
        expect(opened?.props?.record).toBe("7");
        expect(opened?.props?.arguments).toBe("sealed-link");
        expect(view.props.modal).toBeUndefined();
    });

    it("opens nothing for no answer or a key it does not draw", () => {
        expect(host(undefined).opened.confirming.value).toBeUndefined();
        expect(host({ action: "missing", row: { _key: "7" } }).opened.confirming.value).toBeUndefined();

        expect(useOrielModals().stack.value).toHaveLength(0);
    });

    it("hands a confirmation to the table to draw for the answered row, as v5 mounts its modal, and takes the address off when it closes, its arguments included", () => {
        window.history.replaceState({ page: 1 }, "", "/departments?tableAction=ping&tableActionRecord=7&tableActionArguments[color]=red");
        const { opened } = host({ action: "ping", row: { _key: "7" } });

        expect(useOrielModals().stack.value).toHaveLength(0);
        expect(opened.confirming.value?.props.action).toBe("/ping/7");

        opened.confirmationClosed();

        expect(opened.confirming.value).toBeUndefined();
        expect(window.location.search).toBe("");
        expect(window.history.state).toEqual({ page: 1 });
    });

    it("takes tableAction and tableActionRecord off the address when the modal closes, without a visit", async () => {
        window.history.replaceState({ page: 1 }, "", "/departments?tableAction=view&tableActionRecord=7&search=x");
        host({ action: "view", row: { _key: "7" } });

        expect(window.location.search).toContain("tableAction=view");

        useOrielModals().close();
        await nextTick();

        expect(window.location.pathname + window.location.search).toBe("/departments?search=x");
        expect(window.history.state).toEqual({ page: 1 });
    });

    it("leaves the next page's address alone when the modal goes with its page", async () => {
        window.history.replaceState({ page: 1 }, "", "/departments?tableAction=view&tableActionRecord=7");
        // Answered after mount, as a partial reload does, so the close watch is made outside setup.
        const { mounted, wrapper } = host(undefined);
        mounted.value = { action: "view", row: { _key: "7" } };
        await nextTick();
        expect(useOrielModals().stack.value).toHaveLength(1);

        window.history.pushState({ page: 2 }, "", "/teams?tableAction=edit&tableActionRecord=3");
        wrapper.unmount();
        useOrielModals().closeAll();
        await nextTick();

        expect(window.location.pathname + window.location.search).toBe("/teams?tableAction=edit&tableActionRecord=3");
    });
});
