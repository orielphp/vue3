import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { computed, defineComponent, h, inject, provide, ref } from "vue";

// A region renders wire nodes, so a table inside one would reach Inertia; the
// tests here use text and probe nodes only, and the stub keeps that hermetic.
vi.mock("@inertiajs/vue3", () => ({
    router: { get: vi.fn(), reload: vi.fn() },
    usePage: () => ({ props: {} }),
}));

import { orielRegionNameKey, orielRegionPropPath, orielRegionsKey } from "@/composables/orielPage";
import type { OrielNode } from "@/index";
import { OrielNodeRenderer, OrielRegion } from "@/index";
import { createDefaultRegistry, registryKey } from "@/registry";
import { installConsoleGuard } from "./console-guard";

const consoleSpies = installConsoleGuard();

function textNode(content: string, key?: string): OrielNode {
    return { type: "text", props: { content }, ...(key !== undefined ? { key } : {}) };
}

/**
 * A page-shaped tree: a stable sibling beside two regions. Mounting the tree
 * rather than OrielRegion alone is what lets the no-remount claim be asserted at
 * all, since the claim is about what happens to the SIBLINGS of a region that
 * reloaded.
 */
function mountRegionTree(initial: Record<string, OrielNode[]>) {
    const regions = ref(initial);

    const Tree = defineComponent({
        setup() {
            return () => h("div", [
                h(StatefulSibling),
                h(OrielRegion, { name: "tasks" }),
                h(OrielRegion, { name: "comments" }),
            ]);
        },
    });

    const wrapper = mount(Tree, {
        global: { provide: { [orielRegionsKey as symbol]: computed(() => regions.value) } },
    });

    return { wrapper, regions };
}

/**
 * Stands in for the parent form with unsaved edits. It holds its value in a
 * `ref`, exactly as `OrielForm` holds its `useForm` instance, so the value
 * survives a patch and cannot survive a remount. Typing into it is the same
 * assertion the playground browser pin makes against a real input.
 */
const StatefulSibling = defineComponent({
    name: "StatefulSibling",
    setup() {
        const typed = ref("");

        return () => h("input", {
            "data-testid": "sibling",
            value: typed.value,
            onInput: (event: Event) => {
                typed.value = (event.target as HTMLInputElement).value;
            },
        });
    },
});

describe("OrielRegion resolution (ADR-0039 R3)", () => {
    it("renders the nodes the regions map holds under its name", () => {
        const { wrapper } = mountRegionTree({
            tasks: [textNode("Write the ADR")],
            comments: [textNode("Looks good")],
        });

        expect(wrapper.text()).toContain("Write the ADR");
        expect(wrapper.text()).toContain("Looks good");
    });

    it("renders a region's several nodes as siblings, with no wrapper element", () => {
        // A region is an addressing concept, so it must not introduce a box that
        // could change layout. Its nodes land directly in the parent.
        const { wrapper } = mountRegionTree({
            tasks: [textNode("first"), textNode("second")],
            comments: [],
        });

        const children = wrapper.element.children;

        // input + two text nodes from `tasks`, and nothing from `comments`.
        expect(children).toHaveLength(3);
        expect(children[1]!.textContent).toBe("first");
        expect(children[2]!.textContent).toBe("second");
    });

    it("renders nothing and dev-warns for a region with no content, rather than throwing", () => {
        // The ADR-0002 unknown-type posture, extended to a region: the server
        // refuses a placeholder it cannot fill, so reaching this means a
        // hand-wired mount or an effect that outlived its page shape.
        const wrapper = mount(OrielRegion, { props: { name: "tasks" } });

        expect(wrapper.text()).toBe("");
        expect(consoleSpies.warn).toHaveBeenCalledWith(
            expect.stringContaining('No content for the "tasks" region'),
        );
        consoleSpies.warn.mockClear();
    });
});

describe("the region merge contract (ADR-0039 R3)", () => {
    it("replaces only the reloaded region's subtree", () => {
        const { wrapper, regions } = mountRegionTree({
            tasks: [textNode("page 1")],
            comments: [textNode("Looks good")],
        });

        regions.value = { ...regions.value, tasks: [textNode("page 2")] };

        return wrapper.vm.$nextTick().then(() => {
            expect(wrapper.text()).toContain("page 2");
            expect(wrapper.text()).not.toContain("page 1");
            // The sibling region is untouched, which is the half a shallow prop
            // merge would have destroyed had Inertia not deep-merged the dotted
            // top key.
            expect(wrapper.text()).toContain("Looks good");
        });
    });

    it("does NOT remount a sibling when a region reloads", async () => {
        // THE LOAD-BEARING GUARANTEE. ADR-0037 T2 held because the whole envelope
        // came back and Vue patched; with regions only part returns, so the merge
        // path is new and the guarantee has to be re-proven here.
        //
        // Two independent assertions, because either alone is weak: DOM node
        // identity (a remount creates a new element) and component state (a
        // remount re-runs setup and loses the ref).
        const { wrapper, regions } = mountRegionTree({
            tasks: [textNode("page 1")],
            comments: [textNode("Looks good")],
        });

        const sibling = wrapper.find('[data-testid="sibling"]');
        const elementBefore = sibling.element;

        await sibling.setValue("Edited but not saved");

        regions.value = { ...regions.value, tasks: [textNode("page 2")] };
        await wrapper.vm.$nextTick();

        const after = wrapper.find('[data-testid="sibling"]');

        expect(after.element).toBe(elementBefore);
        expect((after.element as HTMLInputElement).value).toBe("Edited but not saved");
        expect(wrapper.text()).toContain("page 2");
    });

    it("keys a region's nodes by their wire key so a keyed list reconciles", () => {
        const { wrapper, regions } = mountRegionTree({
            tasks: [textNode("a", "row-a"), textNode("b", "row-b")],
            comments: [],
        });

        regions.value = { ...regions.value, tasks: [textNode("b", "row-b"), textNode("a", "row-a")] };

        return wrapper.vm.$nextTick().then(() => {
            const children = wrapper.element.children;

            expect(children[1]!.textContent).toBe("b");
            expect(children[2]!.textContent).toBe("a");
        });
    });
});

describe("the region prop path", () => {
    it("addresses a region as a dotted partial-reload key", () => {
        // The one place the dotted path is built, so the server's prop name and
        // the client's `only` cannot drift.
        expect(orielRegionPropPath("tasks")).toBe("regions.tasks");
    });
});

describe("a region provides its name to its subtree (ADR-0039 R2)", () => {
    it("makes the enclosing region name injectable by a node rendered inside it", () => {
        // The mechanism a table uses to scope its own visits, tested through a
        // real wire node rather than a slot: OrielRegion renders its content via
        // OrielNodeRenderer, so anything the registry resolves is a descendant of
        // the region and resolves the provided name.
        let injected: string | undefined = "not-run";

        const Probe = defineComponent({
            name: "RegionProbe",
            setup() {
                injected = inject(orielRegionNameKey, undefined);

                return () => null;
            },
        });

        const Host = defineComponent({
            setup() {
                provide(registryKey, computed(() => createDefaultRegistry({ probe: Probe })));

                return () => h(OrielRegion, { name: "tasks" });
            },
        });

        mount(Host, {
            global: {
                provide: {
                    [orielRegionsKey as symbol]: computed(() => ({ tasks: [{ type: "probe" } as OrielNode] })),
                },
            },
        });

        expect(injected).toBe("tasks");
    });

    it("leaves the name unresolved for a node outside any region", () => {
        // The positive control: "tasks" above is provided by the region, not by
        // something ambient that would make the assertion pass anywhere.
        let injected: string | undefined = "not-run";

        const Probe = defineComponent({
            name: "RegionProbe",
            setup() {
                injected = inject(orielRegionNameKey, undefined);

                return () => null;
            },
        });

        const Host = defineComponent({
            setup() {
                provide(registryKey, computed(() => createDefaultRegistry({ probe: Probe })));

                return () => h(OrielNodeRenderer, { node: { type: "probe" } as OrielNode });
            },
        });

        mount(Host);

        expect(injected).toBeUndefined();
    });
});

/**
 * ADR-0077 D3/D5. A region's nodes arrive by a different path from the
 * envelope's own tree: they come off the page's `regions` prop, which is what
 * an Inertia partial reload can address. This component's docblock claims
 * "there is no second rendering path"; for a type only the APPLICATION knows,
 * that claim is worth an assertion rather than a sentence, because a registry
 * that failed to reach here would leave an application's own node drawing the
 * unrenderable notice inside every deferred region while rendering fine inline.
 */
it("resolves an application-owned type inside a region", () => {
    const StatCard = defineComponent({
        name: "StatCard",
        props: { label: { type: String, default: "" } },
        setup: (props) => () => h("div", { "data-slot": "acme-stat-card" }, props.label),
    });

    const Host = defineComponent({
        setup() {
            provide(registryKey, computed(() => createDefaultRegistry({ "acme:stat-card": StatCard })));

            return () => h(OrielRegion, { name: "tasks" });
        },
    });

    const wrapper = mount(Host, {
        global: {
            provide: {
                [orielRegionsKey as symbol]: computed(() => ({
                    tasks: [{ type: "acme:stat-card", props: { label: "Revenue" } } as OrielNode],
                })),
            },
        },
    });

    expect(wrapper.get('[data-slot="acme-stat-card"]').text()).toBe("Revenue");
});
