import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
    headProps: [] as Array<Record<string, unknown>>,
    get: vi.fn(),
}));

// OrielPage mounts Inertia's Head and, for the D5 integration test, a nested
// table drives Inertia visits through router.get.
vi.mock("@inertiajs/vue3", () => ({
    Head: {
        name: "Head",
        props: ["title"],
        setup(props: Record<string, unknown>) {
            hoisted.headProps.push(props);

            return () => null;
        },
    },
    router: { get: hoisted.get },
}));

import type { OrielEnvelope } from "../src";
import OrielPage from "../src/components/OrielPage";
import OrielRenderer from "../src/components/OrielRenderer";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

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
            pagination: { page: 1, perPage: 10, total: 1, lastPage: 1, perPageOptions: [10, 25, 50] },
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

    it("renders Head carrying the given title", () => {
        mount(OrielPage, { props: { envelope: TEXT_ENVELOPE, title: "Members" } });

        expect(hoisted.headProps).toHaveLength(1);
        expect(hoisted.headProps[0]).toMatchObject({ title: "Members" });
    });

    it("omits Head entirely when no title is given", () => {
        mount(OrielPage, { props: { envelope: TEXT_ENVELOPE } });

        expect(hoisted.headProps).toHaveLength(0);
    });

    it("provides the envelope prop name so a nested table scopes its partial reload to ['envelope'] (ADR-0021 D5)", async () => {
        const wrapper = mount(OrielPage, { props: { envelope: TABLE_ENVELOPE } });

        await wrapper.get('[data-slot="table-head"] button').trigger("click");

        expect(hoisted.get).toHaveBeenCalledTimes(1);
        expect(hoisted.get.mock.calls[0]![2]).toMatchObject({ only: ["envelope"] });
    });
});
