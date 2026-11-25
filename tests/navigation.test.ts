import { reactive } from "vue";
import { describe, expect, it, vi } from "vitest";

const page = vi.hoisted(() => ({ value: null as unknown as { url: string; props: Record<string, unknown> } }));

vi.mock("@inertiajs/vue3", () => ({ usePage: () => page.value }));

import { useOrielNavigation } from "@/index";
import type { OrielNavigationGroup } from "@/index";

const groups: OrielNavigationGroup[] = [
    { items: [{ label: "Home", url: "/" }, { label: "Dashboard", url: "/dashboard", icon: "layout-dashboard" }] },
    {
        label: "Work",
        items: [
            { label: "Users", url: "/users", badge: { value: "3", color: "warning" } },
            { label: "Users archive", url: "/users-archive" },
            { label: "Projects", url: "/projects" },
            { label: "Project tasks", url: "/projects/1/tasks" },
        ],
    },
];

function at(url: string, props: Record<string, unknown> = { orielNavigation: { groups } }) {
    page.value = reactive({ url, props });

    return useOrielNavigation();
}

describe("useOrielNavigation", () => {
    it("returns the groups as sent, in order, never re-sorted", () => {
        const reversed = [...groups].reverse().map((group) => ({ ...group, items: [...group.items].reverse() }));

        expect(at("/", { orielNavigation: { groups: reversed } }).groups.value).toEqual(reversed);
    });

    it("tolerates both props being absent", () => {
        const navigation = at("/users", {});

        expect(navigation.groups.value).toEqual([]);
        expect(navigation.breadcrumbs.value).toEqual([]);
        expect(navigation.activeUrl.value).toBeNull();
        expect(navigation.isActive("/users")).toBe(false);
    });

    it("returns the page's breadcrumbs", () => {
        const trail = [{ label: "Projects", url: "/projects" }, { label: "Apollo", url: "/projects/1" }, { label: "Edit" }];

        expect(at("/projects/1/edit", { orielBreadcrumbs: trail }).breadcrumbs.value).toEqual(trail);
    });

    it.each([
        ["an exact path", "/users", "/users"],
        ["a deeper path under the prefix", "/users/7/edit", "/users"],
        ["a path segment boundary, not a string prefix", "/users-archive/2", "/users-archive"],
        ["the longest of two matching prefixes", "/projects/1/tasks/4", "/projects/1/tasks"],
        ["the shorter prefix when the longer does not match", "/projects/1/edit", "/projects"],
        ["the query and hash ignored", "/users?sort=name#top", "/users"],
        ["the root item on the root only", "/", "/"],
    ])("matches %s", (_name, url, active) => {
        const navigation = at(url);

        expect(navigation.activeUrl.value).toBe(active);
        expect(navigation.isActive(active)).toBe(true);
    });

    it("does not match a string prefix that crosses a segment boundary", () => {
        expect(at("/users-archived").activeUrl.value).toBeNull();
    });

    it("matches nothing for a path no item prefixes, the root item included", () => {
        const navigation = at("/settings");

        expect(navigation.activeUrl.value).toBeNull();
        expect(navigation.isActive("/")).toBe(false);
    });

    it("marks only the matched item active", () => {
        const navigation = at("/users/7");

        expect(navigation.isActive("/users")).toBe(true);
        expect(navigation.isActive("/users-archive")).toBe(false);
        expect(navigation.isActive("/")).toBe(false);
    });

    it("follows the page as it changes", () => {
        const navigation = at("/users");
        page.value.url = "/projects/1";

        expect(navigation.activeUrl.value).toBe("/projects");
    });
});
