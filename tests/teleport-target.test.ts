import { mount } from "@vue/test-utils";
import { ConfigProvider } from "reka-ui";
import { defineComponent, h, nextTick, type Component } from "vue";
import { afterEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({ page: null as unknown as { url: string; component: string; props: Record<string, unknown> } }));

vi.mock("@inertiajs/vue3", async () => {
    const { defineComponent: define, h: render } = await import("vue");

    return {
        usePage: () => hoisted.page,
        router: { reload: vi.fn(), visit: vi.fn(), post: vi.fn(), on: vi.fn(() => () => undefined) },
        http: { getClient: () => ({ request: () => Promise.resolve({ status: 200, data: '{"groups":[]}', headers: {} }) }) },
        Link: define({ props: { href: { type: String, required: true } }, setup: (props, { slots }) => () => render("a", { href: props.href }, slots.default?.()) }),
        Head: define({ setup: () => () => null }),
        useForm: () => ({}),
    };
});

import { OrielShell, createOriel } from "@/index";
import { provideDirection } from "@/composables/orielDirection";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

// `createOriel({ teleportTo })` is the one place an app names where its overlays go. The vendored
// dialog, popover and menu portals pass no `to` of their own, so reka reads the nearest
// ConfigProvider's teleportTo, which the shell and the shell-less provider both fill.
hoisted.page = { url: "/", component: "OrielPage", props: {} };

const OVERLAYS = defineComponent({
    setup: () => () => [
        h(Dialog, { open: true }, () => h(DialogContent, null, () => [h(DialogTitle, null, () => "Title"), h(DialogDescription, null, () => "Body"), h("span", { id: "in-dialog" }, "x")])),
        h(Popover, { open: true }, () => [h(PopoverTrigger, null, () => "t"), h(PopoverContent, null, () => h("span", { id: "in-popover" }, "x"))]),
        h(DropdownMenu, { open: true, modal: false }, () => [h(DropdownMenuTrigger, null, () => "m"), h(DropdownMenuContent, null, () => h(DropdownMenuItem, null, () => h("span", { id: "in-menu" }, "x")))]),
    ],
});

const IDS = ["in-dialog", "in-popover", "in-menu"];
const mounted: { unmount: () => void }[] = [];

function target(id = "themed"): HTMLElement {
    const el = document.createElement("div");

    el.id = id;
    document.body.appendChild(el);

    return el;
}

function inShell(options: Parameters<typeof createOriel>[0], extra: Component[] = []) {
    const wrapper = mount(OrielShell, {
        props: { brandName: "Acme", homeUrl: "/", appearance: "light" },
        slots: { default: () => [h(OVERLAYS), ...extra.map((c) => h(c))] },
        global: { plugins: [createOriel(options)] },
        attachTo: document.body,
    });

    mounted.push(wrapper);

    return wrapper;
}

afterEach(() => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    document.body.innerHTML = "";
});

describe("teleportTo", () => {
    it("sends the shell's dialogs, popovers and menus into the named element", async () => {
        const themed = target();

        inShell({ teleportTo: "#themed" });
        await nextTick();

        for (const id of IDS) {
            expect(themed.querySelector(`#${id}`), id).not.toBeNull();
        }
    });

    it("takes an element as well as a selector", async () => {
        const themed = target("el");

        inShell({ teleportTo: themed });
        await nextTick();

        for (const id of IDS) {
            expect(themed.querySelector(`#${id}`), id).not.toBeNull();
        }
    });

    it("leaves every overlay on the body when the option is not set", async () => {
        const themed = target();

        inShell({});
        await nextTick();

        for (const id of IDS) {
            expect(document.getElementById(id), id).not.toBeNull();
            expect(themed.querySelector(`#${id}`), id).toBeNull();
        }
    });

    it("serves a page drawn without the shell too", async () => {
        const themed = target();
        const root = defineComponent({
            setup() {
                provideDirection();

                return () => h(OVERLAYS);
            },
        });

        mounted.push(mount(root, { global: { plugins: [createOriel({ teleportTo: "#themed" })] }, attachTo: document.body }));
        await nextTick();

        for (const id of IDS) {
            expect(themed.querySelector(`#${id}`), id).not.toBeNull();
        }
    });

    it("keeps an outer reka provider's target when the option is not set, since the shell's own provider would otherwise reset it", async () => {
        const themed = target();
        const outer = defineComponent({ setup: () => () => h(ConfigProvider, { teleportTo: "#themed" }, () => h(OrielShell, { brandName: "Acme", homeUrl: "/", appearance: "light" }, () => h(OVERLAYS))) });

        mounted.push(mount(outer, { global: { plugins: [createOriel()] }, attachTo: document.body }));
        await nextTick();

        for (const id of IDS) {
            expect(themed.querySelector(`#${id}`), id).not.toBeNull();
        }
    });
});
