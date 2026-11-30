import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { installConsoleGuard } from "./console-guard";

// Lower home for a property the playground's OrielSavedViewsTest browser file proved in Chromium.

installConsoleGuard();

beforeEach(() => {
    hoisted.get.mockReset();
    window.history.replaceState({}, "", "/oriel-users?as=owner%40example.com&view=7");
});

describe("an applied saved view", () => {
    it("keeps the view named when the reader sorts, and takes the reader's order", async () => {
        const wrapper = mount(OrielNodeRenderer, {
            props: {
                node: {
                    type: "table",
                    props: {
                        id: "members",
                        columns: [{ key: "name", label: "Name", sortable: true }],
                        rows: [{ _key: "1", name: "Ada" }],
                        sort: { column: "name", direction: "asc" },
                        savedViews: {
                            items: [{ key: "7", label: "Admins only" }],
                            applied: { key: "7" },
                        },
                        pagination: {
                            page: 1,
                            perPage: 10,
                            total: 1,
                            lastPage: 1,
                            pageOptions: [10],
                        },
                    },
                } as OrielNode,
            },
        });

        await wrapper.get('[data-slot="table-head"] button').trigger("click");

        const url = decodeURIComponent(hoisted.get.mock.calls[0]![0] as string);
        expect(url).toContain("view=7");
        expect(url).toContain("sort=-name");
        expect(url).toContain("as=owner@example.com");
    });
});

describe("the open saved views picker", () => {
    it("resolves every idref the open picker renders (the dangling-idref regression)", async () => {
        const wrapper = mount(OrielNodeRenderer, {
            attachTo: document.body,
            props: {
                node: {
                    type: "table",
                    props: {
                        id: "members",
                        columns: [{ key: "name", label: "Name", sortable: true }],
                        rows: [{ _key: "1", name: "Ada" }],
                        savedViews: {
                            items: [
                                { key: "1", label: "Admins only" },
                                { key: "3", label: "Legacy scoring view" },
                                { key: "4", label: "Team-wide review", shared: true },
                            ],
                            active: "3",
                            save: { url: "/saved-views" },
                            delete: { url: "/saved-views/{key}" },
                        },
                        pagination: { page: 1, perPage: 10, total: 1, lastPage: 1, pageOptions: [10] },
                    },
                } as OrielNode,
            },
        });

        const trigger = wrapper.get('[data-slot="table-saved-views-trigger"]');
        await trigger.trigger("pointerdown", { button: 0 });
        await trigger.trigger("click");
        await vi.waitFor(() => expect(document.querySelector('[data-slot="table-saved-views"]')).not.toBeNull());

        const labelled = Array.from(document.querySelectorAll('[data-slot="table-saved-views"] [aria-labelledby], [data-slot="table-saved-views"][aria-labelledby]'));
        const dangling = labelled.flatMap((el) =>
            (el.getAttribute("aria-labelledby") ?? "").split(/\s+/).filter(Boolean).filter((id) => document.getElementById(id) === null).map((id) => `${el.getAttribute("data-slot")} -> ${id}`),
        );

        expect(labelled.length).toBeGreaterThan(0);
        expect(dangling).toEqual([]);

        wrapper.unmount();
    });
});
