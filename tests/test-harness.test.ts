import { mount } from "@vue/test-utils";
import { defineComponent, h, onBeforeUnmount } from "vue";
import { describe, expect, it, vi } from "vitest";
import { consoleSpies } from "./console-guard";

// The harness in tests/setup.ts: every file gets auto unmount, an empty body and the console guard.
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

    it("guards the console in a file that never asked for it", () => {
        expect(vi.isMockFunction(console.warn)).toBe(true);
        expect(vi.isMockFunction(console.error)).toBe(true);

        console.warn("[oriel] a warning a test would have to assert");

        expect(consoleSpies.warn).toHaveBeenCalledWith("[oriel] a warning a test would have to assert");
        consoleSpies.warn.mockClear();
    });
});
