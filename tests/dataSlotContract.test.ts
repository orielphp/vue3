import { readFileSync } from "node:fs";
import { join } from "node:path";
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, reactive } from "vue";

// The `data-slot` names `docs/advanced/theming.mdx` ("Restyling a component") tells an author to
// select by. The docs call them the supported way to restyle a part, so a re-vendor of a shadcn
// file that drops or renames one must fail here and not in an app's stylesheet.
const hoisted = vi.hoisted(() => ({ page: null as unknown as { url: string; component: string; props: Record<string, unknown> } }));

vi.mock("@inertiajs/vue3", async () => {
    const { defineComponent: define, h: render } = await import("vue");

    return {
        usePage: () => hoisted.page,
        router: { reload: vi.fn(), visit: vi.fn(), post: vi.fn(), get: vi.fn(), on: vi.fn(() => () => undefined) },
        http: { getClient: () => ({ request: () => Promise.resolve({ status: 200, data: '{"groups":[]}', headers: {} }) }) },
        Link: define({ props: { href: { type: String, required: true } }, setup: (props, { slots }) => () => render("a", { href: props.href }, slots.default?.()) }),
        Head: define({ setup: () => () => null }),
        useForm: () => ({}),
    };
});

import { OrielNodeRenderer, OrielShell } from "@/index";
import type { OrielNode } from "@/index";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { fixturesDir } from "./fixtures";

/** Every `data-slot` selector the theming page's table names, read from the page itself. */
function documented(): string[] {
    const page = readFileSync(join(fixturesDir, "../docs/advanced/theming.mdx"), "utf8");
    const names = new Set([...page.split("Each drawn part carries")[1]!.split("A `data-slot` hook is")[0]!.matchAll(/\[data-slot="([a-z-]+)"\]|`([a-z]+(?:-[a-z]+)+)`/g)].map((match) => (match[1] ?? match[2])!));

    names.delete("data-slot");

    return [...names].sort();
}

const mounted: { unmount: () => void }[] = [];
const present = (slot: string) => document.querySelector(`[data-slot="${slot}"]`) !== null;

afterEach(() => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    document.body.innerHTML = "";
});

function shell(topNavigation: boolean) {
    hoisted.page = reactive({ url: "/a", component: "OrielPage", props: { orielNavigation: { groups: [{ label: "Work", items: [{ label: "Projects", url: "/a" }] }] } } });

    const wrapper = mount(OrielShell, { props: { topNavigation, brandName: "Acme", homeUrl: "/", searchUrl: "/search", appearance: "light" }, slots: { default: "<p>Page</p>" }, attachTo: document.body });

    mounted.push(wrapper);
}

function tree() {
    const node: OrielNode = {
        type: "section",
        props: { heading: "Group" },
        children: [
            { type: "text-input", props: { name: "title", label: "Title" } },
            { type: "badge", props: { label: "Live" } },
            { type: "action", props: { label: "Save", action: "/x" } },
            { type: "table", props: { id: "t", columns: [{ key: "name", label: "Name" }], rows: [{ _key: "1", name: "Ada" }], pagination: { page: 1, perPage: 10, total: 1, lastPage: 1, pageOptions: [10] } } },
        ],
    } as OrielNode;

    mounted.push(mount(OrielNodeRenderer, { props: { node }, attachTo: document.body }));
}

describe("the data-slot contract the theming page documents", () => {
    it("names exactly the hooks this test pins", () => {
        expect(documented()).toEqual(["badge", "button", "card", "dialog-content", "dialog-overlay", "field", "field-label", "sheet-content", "shell-header", "shell-topbar", "sidebar", "table", "table-cell", "table-container", "table-row"]);
    });

    it.each(["table", "table-container", "table-row", "table-cell", "card", "field", "field-label", "badge", "button"])("an Oriel page draws [data-slot=%s]", async (slot) => {
        tree();
        await flushPromises();

        expect(present(slot)).toBe(true);
    });

    it.each([
        [false, ["sidebar", "shell-header"]],
        [true, ["shell-topbar"]],
    ])("the shell with topNavigation %s draws %j", async (top, slots) => {
        shell(top);
        await flushPromises();

        for (const slot of slots) {
            expect(present(slot), slot).toBe(true);
        }

        expect(present(top ? "shell-header" : "shell-topbar")).toBe(false);
    });

    it("a modal draws dialog-content and dialog-overlay, and a slide-over sheet-content", async () => {
        const named = (title: unknown, description: unknown) => () => [h(title as never, null, () => "t"), h(description as never, null, () => "d")];
        const host = defineComponent({ setup: () => () => h("div", [h(Dialog, { open: true }, () => h(DialogContent, null, named(DialogTitle, DialogDescription))), h(Sheet, { open: true }, () => h(SheetContent, null, named(SheetTitle, SheetDescription)))]) });

        mounted.push(mount(host, { attachTo: document.body }));
        await flushPromises();

        for (const slot of ["dialog-content", "dialog-overlay", "sheet-content"]) {
            expect(present(slot), slot).toBe(true);
        }
    });
});
