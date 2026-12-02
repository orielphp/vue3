import { mount } from "@vue/test-utils";
import { defineComponent, h, onBeforeUnmount } from "vue";
import { describe, expect, it } from "vitest";

// The harness in tests/setup.ts: every file gets auto unmount and an empty body.
const unmounted: string[] = [];

const Probe = defineComponent({
    setup() {
        onBeforeUnmount(() => unmounted.push("probe"));

        return () => h("div", { "data-probe": "" });
    },
});

describe("the test harness", () => {
    it("mounts a component into the body and leaves it to the harness to unmount", () => {
        mount(Probe, { attachTo: document.body });

        expect(document.querySelector("[data-probe]")).not.toBeNull();
        expect(unmounted).toEqual([]);
    });

    it("has unmounted the previous test's component, and emptied the body after it", () => {
        expect(unmounted).toEqual(["probe"]);
        expect(document.querySelector("[data-probe]")).toBeNull();
    });
});
