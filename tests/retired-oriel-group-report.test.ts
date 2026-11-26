import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { Select } from "@/components/ui/select";
import OrielTableGroupControl from "@/components/table/OrielTableGroupControl.vue";
import { installConsoleGuard } from "./console-guard";

/**
 * Turning a namespaced report's grouping off, retired from the playground browser suite
 * (tests/Browser/OrielGroupReportTest.php). The server reading the explicit empty value as "off"
 * is tests/Feature/OrielGroupReportTest.php.
 */

installConsoleGuard();

beforeEach(() => {
    hoisted.get.mockReset();
    window.history.replaceState({}, "", "/oriel-group-report?report[page]=2");
});

describe("No grouping on a namespaced report", () => {
    it("writes the explicit empty group under the table's own key, and resets its page", () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: {
                    type: "table",
                    props: {
                        id: "project-report",
                        queryStringIdentifier: "report",
                        columns: [{ key: "name", label: "Name" }],
                        groupOptions: [{ value: "status", label: "Status" }],
                        group: { key: "status", direction: "asc" },
                        groups: [{ key: "active", title: "Status: active", count: 6 }],
                        groupsOnly: true,
                    },
                } as OrielNode,
            },
        });

        wrapper.getComponent(OrielTableGroupControl).findComponent(Select).vm.$emit("update:modelValue", "__none__");

        expect(hoisted.get).toHaveBeenCalledTimes(1);
        const params = new URL(hoisted.get.mock.calls[0]![0] as string, "http://x").searchParams;

        // Present and empty, not absent: absent means "apply the default grouping".
        expect(params.has("report[group]")).toBe(true);
        expect(params.get("report[group]")).toBe("");
        expect(params.get("report[page]")).toBe("1");
        expect(params.has("group")).toBe(false);
    });
});
