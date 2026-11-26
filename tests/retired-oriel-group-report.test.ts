import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { Select, SelectItem } from "@/components/ui/select";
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
    it("writes the explicit empty group under the table's own key, and resets its page", async () => {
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

        // The reader's pick: open the group select and take the item that reads "No grouping".
        const select = wrapper.getComponent(OrielTableGroupControl).findComponent(Select);
        select.vm.$emit("update:open", true);
        await flushPromises();
        const none = select.findAllComponents(SelectItem).find((item) => item.text() === "No grouping");
        expect(none).toBeDefined();
        select.vm.$emit("update:modelValue", none!.props("value"));

        expect(hoisted.get).toHaveBeenCalledTimes(1);
        const params = new URL(hoisted.get.mock.calls[0]![0] as string, "http://x").searchParams;

        // Present and empty, not absent: absent means "apply the default grouping".
        expect(params.has("report[group]")).toBe(true);
        expect(params.get("report[group]")).toBe("");
        expect(params.get("report[page]")).toBe("1");
        expect(params.has("group")).toBe(false);
    });
});
