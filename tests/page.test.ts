import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
    headProps: [] as Array<Record<string, unknown>>,
    get: vi.fn(),
    on: vi.fn(() => () => undefined),
}));

// OrielPage mounts Inertia's Head, and for the integration test a nested table drives visits
// through router.get.
vi.mock("@inertiajs/vue3", () => ({
    Head: {
        name: "Head",
        props: ["title"],
        setup(props: Record<string, unknown>) {
            hoisted.headProps.push(props);

            return () => null;
        },
    },
    router: { get: hoisted.get, on: hoisted.on },
    usePage: () => ({ props: {} }),
}));

import { defineComponent, h, toRaw } from "vue";
import type { OrielEnvelope } from "@/index";
import OrielPage from "@/components/OrielPage";
import { markOrielVisit } from "@/composables/orielDeferred";
import OrielRenderer from "@/components/OrielRenderer";
import { createDefaultRegistry } from "@/registry";
import { installConsoleGuard } from "./console-guard";

const consoleSpies = installConsoleGuard();

const TEXT_ENVELOPE: OrielEnvelope = {
    protocol: 1,
    schema: { type: "text", props: { content: "Hi there" } },
};

const TABLE_ENVELOPE: OrielEnvelope = {
    protocol: 1,
    schema: {
        type: "table",
        props: {
            id: "members",
            columns: [{ key: "name", label: "Name", sortable: true }],
            rows: [{ _key: "1", name: "Ada Lovelace" }],
            pagination: { page: 1, perPage: 10, total: 1, lastPage: 1, pageOptions: [10, 25, 50] },
        },
    },
};

beforeEach(() => {
    hoisted.headProps = [];
    hoisted.get.mockReset();
    window.history.replaceState({}, "", "/members");
});

describe("OrielPage", () => {
    it("renders OrielRenderer with the envelope", () => {
        const wrapper = mount(OrielPage, { props: { envelope: TEXT_ENVELOPE } });

        const renderer = wrapper.findComponent(OrielRenderer);
        expect(renderer.exists()).toBe(true);
        expect(renderer.props("envelope")).toEqual(TEXT_ENVELOPE);
        expect(wrapper.text()).toContain("Hi there");
    });

    it("marks every Inertia visit for the server while mounted, and stops on unmount (ADR-0163 amendment 6)", () => {
        const off = vi.fn();
        hoisted.on.mockReturnValueOnce(off);

        const wrapper = mount(OrielPage, { props: { envelope: TEXT_ENVELOPE } });

        expect(hoisted.on).toHaveBeenCalledWith("before", markOrielVisit);

        wrapper.unmount();

        expect(off).toHaveBeenCalledTimes(1);
    });

    it("renders Head carrying the given title", () => {
        mount(OrielPage, { props: { envelope: TEXT_ENVELOPE, title: "Members" } });

        expect(hoisted.headProps).toHaveLength(1);
        expect(hoisted.headProps[0]).toMatchObject({ title: "Members" });
    });

    it("omits Head entirely when no title is given", () => {
        mount(OrielPage, { props: { envelope: TEXT_ENVELOPE } });

        expect(hoisted.headProps).toHaveLength(0);
    });

    // OrielPage takes and forwards an application registry. OrielRenderer provides registryKey
    // unconditionally, so providing one from an ancestor would be shadowed; these four assertions
    // are the contract, and the third is the one that catches a page that forwards none.
    describe("the application registry (ADR-0077 D5)", () => {
        const HATCH_ENVELOPE: OrielEnvelope = {
            protocol: 1,
            schema: { type: "acme:stat-card", props: { label: "Revenue" } },
        };

        const StatCard = defineComponent({
            name: "StatCard",
            props: { label: { type: String, default: "" } },
            setup: (props, { slots }) => () =>
                h("div", { "data-slot": "acme-stat-card" }, [props.label, slots.default?.()]),
        });

        it("renders an application-owned type from a registry the page forwards", () => {
            const wrapper = mount(OrielPage, {
                props: {
                    envelope: HATCH_ENVELOPE,
                    registry: createDefaultRegistry({ "acme:stat-card": StatCard }),
                },
            });

            expect(wrapper.get('[data-slot="acme-stat-card"]').text()).toBe("Revenue");
        });

        it("passes the registry straight through to OrielRenderer", () => {
            const registry = createDefaultRegistry({ "acme:stat-card": StatCard });
            const wrapper = mount(OrielPage, { props: { envelope: HATCH_ENVELOPE, registry } });

            // toRaw, because Vue hands props back through a shallowReactive
            // proxy and an identity assertion on the proxy compares the wrong
            // object.
            expect(toRaw(wrapper.findComponent(OrielRenderer).props("registry"))).toBe(registry);
        });

        // The positive control for the two above: without the forwarded
        // registry the same envelope does NOT render the component, so those
        // assertions are reading the registry rather than anything else.
        it("falls back to the shared default when a page forwards none", () => {
            const wrapper = mount(OrielPage, { props: { envelope: HATCH_ENVELOPE } });

            expect(wrapper.find('[data-slot="acme-stat-card"]').exists()).toBe(false);
            expect(wrapper.find("[data-oriel-unknown-type]").exists()).toBe(true);

            expect(consoleSpies.warn).toHaveBeenCalledWith(
                '[oriel] Unknown component type "acme:stat-card".',
            );
            consoleSpies.warn.mockClear();
        });

        // Both properties are what make the hatch the sanctioned answer to "render my own thing"
        // rather than a markup channel wearing a different name.
        it("renders markup in an application prop as text, never as markup", () => {
            const wrapper = mount(OrielPage, {
                props: {
                    envelope: {
                        protocol: 1,
                        schema: {
                            type: "acme:stat-card",
                            props: { label: '<img src=x onerror="alert(1)">' },
                        },
                    },
                    registry: createDefaultRegistry({ "acme:stat-card": StatCard }),
                },
            });

            expect(wrapper.get('[data-slot="acme-stat-card"]').text())
                .toBe('<img src=x onerror="alert(1)">');
            expect(wrapper.find("img").exists()).toBe(false);
        });

        it("drops a wire prop the application component does not declare", () => {
            const wrapper = mount(OrielPage, {
                props: {
                    envelope: {
                        protocol: 1,
                        schema: {
                            type: "acme:stat-card",
                            props: { label: "Revenue", onclick: "alert(1)" },
                        },
                    },
                    registry: createDefaultRegistry({ "acme:stat-card": StatCard }),
                },
            });

            const card = wrapper.get('[data-slot="acme-stat-card"]');
            // The positive control: a DECLARED prop did arrive, so the absence
            // below is the filter working rather than the mount failing.
            expect(card.text()).toBe("Revenue");
            expect(card.attributes("onclick")).toBeUndefined();
        });

        it("keeps a core type resolving beside an application-owned one", () => {
            const wrapper = mount(OrielPage, {
                props: {
                    envelope: {
                        protocol: 1,
                        schema: {
                            type: "acme:stat-card",
                            props: { label: "Revenue" },
                            children: [{ type: "text", props: { content: "Compared with last month" } }],
                        },
                    },
                    registry: createDefaultRegistry({ "acme:stat-card": StatCard }),
                },
            });

            expect(wrapper.text()).toContain("Compared with last month");
        });
    });

    it("provides the envelope prop name so a nested table scopes its partial reload to ['envelope'] (ADR-0021 D5)", async () => {
        const wrapper = mount(OrielPage, { props: { envelope: TABLE_ENVELOPE } });

        await wrapper.get('[data-slot="table-head"] button').trigger("click");

        expect(hoisted.get).toHaveBeenCalledTimes(1);
        expect(hoisted.get.mock.calls[0]![2]).toMatchObject({ only: ["envelope"] });
    });
});
