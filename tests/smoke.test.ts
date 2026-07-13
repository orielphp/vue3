import { existsSync } from "node:fs";
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import { ORIEL_VUE_VERSION, OrielBadge } from "../src";
import { fixturesDir } from "./fixtures";

describe("@oriel/vue3 smoke", () => {
    it("mounts OrielBadge and renders slot content", () => {
        const wrapper = mount(OrielBadge, {
            slots: { default: "Linked" },
        });

        expect(wrapper.text()).toBe("Linked");
        expect(wrapper.element.tagName).toBe("SPAN");
    });

    it("exposes the placeholder version", () => {
        expect(ORIEL_VUE_VERSION).toBe("0.0.0");
    });

    it("finds the shared fixtures directory", () => {
        expect(existsSync(fixturesDir)).toBe(true);
    });
});
