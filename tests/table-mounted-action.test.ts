import { mount } from "@vue/test-utils";
import { defineComponent, h, nextTick, ref } from "vue";
import { afterEach, describe, expect, it } from "vitest";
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
const ping: RowActionNode = { type: "action", key: "ping", props: { label: "Ping", action: "/ping/{key}", confirm: true } };

function host(answer: MountedRecordAction | undefined) {
    const mounted = ref(answer);
    const wrapper = mount(
        defineComponent({
            setup() {
                useOrielTableMountedAction(() => mounted.value, () => [view, ping], () => undefined);

                return () => h("div");
            },
        }),
    );

    return { mounted, wrapper };
}

afterEach(() => {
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

    it("opens nothing for no answer, an action without a modal, or a key it does not draw", () => {
        host(undefined);
        host({ action: "ping", row: { _key: "7" } });
        host({ action: "missing", row: { _key: "7" } });

        expect(useOrielModals().stack.value).toHaveLength(0);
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
});
