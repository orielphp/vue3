import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent } from "vue";

const hoisted = vi.hoisted(() => ({ get: vi.fn() }));

// useOrielTableState drives Inertia visits through router.get; spy on it so
// the ADR-0021 D5 partial-reload scoping can be asserted without an Inertia
// app.
vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get } }));

import { orielEnvelopePropKey, orielRegionNameKey } from "@/composables/orielPage";
import { useOrielTableState } from "@/composables/orielTableState";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

type TableState = ReturnType<typeof useOrielTableState>;

// Mounts a bare host component so useOrielTableState runs inside a real
// component instance (required for inject() to resolve a provided value),
// optionally under a provider of the envelope prop key and/or with an
// explicit envelopePropName override.
function mountTableState(options: { provide?: string; region?: string; envelopePropName?: string } = {}): TableState {
    let state!: TableState;

    const Host = defineComponent({
        setup() {
            state = useOrielTableState(
                options.envelopePropName !== undefined ? { envelopePropName: options.envelopePropName } : {},
            );

            return () => null;
        },
    });

    const provide: Record<symbol, string> = {};

    if (options.provide !== undefined) {
        provide[orielEnvelopePropKey as symbol] = options.provide;
    }

    if (options.region !== undefined) {
        provide[orielRegionNameKey as symbol] = options.region;
    }

    mount(Host, Object.getOwnPropertySymbols(provide).length > 0 ? { global: { provide } } : {});

    return state;
}

function lastCallOptions(): Record<string, unknown> {
    const calls = hoisted.get.mock.calls;

    return calls[calls.length - 1]![2] as Record<string, unknown>;
}

beforeEach(() => {
    hoisted.get.mockReset();
    window.history.replaceState({}, "", "/members");
});

describe("useOrielTableState partial reload scoping (ADR-0021 D5)", () => {
    it("scopes the visit to only the injected envelope prop name", () => {
        const state = mountTableState({ provide: "envelope" });

        state.onPage(2);

        expect(hoisted.get).toHaveBeenCalledTimes(1);
        expect(lastCallOptions()).toMatchObject({ only: ["envelope"], preserveState: true, preserveScroll: true });
    });

    it("falls back to today's unscoped visit when nothing provides a prop name", () => {
        const state = mountTableState();

        state.onPage(2);

        expect(hoisted.get).toHaveBeenCalledTimes(1);
        const options = lastCallOptions();
        expect(options).not.toHaveProperty("only");
        expect(options).toMatchObject({ preserveState: true, preserveScroll: true });
    });

    it("honors an explicit envelopePropName override even without a provider", () => {
        const state = mountTableState({ envelopePropName: "foo" });

        state.onPage(2);

        expect(lastCallOptions()).toMatchObject({ only: ["foo"] });
    });

    it("prefers an explicit override over a provided prop name", () => {
        let state!: TableState;
        const Host = defineComponent({
            setup() {
                state = useOrielTableState({ envelopePropName: "explicit" });

                return () => null;
            },
        });

        mount(Host, { global: { provide: { [orielEnvelopePropKey]: "provided" } } });

        state.onPage(2);

        expect(lastCallOptions()).toMatchObject({ only: ["explicit"] });
    });

    it("preserves the errors bag on every path, so sorting a table cannot clear a form's messages", () => {
        // Laravel shares `errors` through Inertia::always(), so it comes back on
        // a partial too, resolved from an already-consumed flash and therefore
        // empty, which the client's shallow spread writes over the live errors.
        // Asserted on all three scopings because the fix is deliberately not
        // region-only (ADR-0039 R4).
        for (const options of [{ provide: "envelope" }, { region: "tasks" }, {}]) {
            hoisted.get.mockReset();
            mountTableState(options).onPage(2);

            expect(lastCallOptions()).toMatchObject({ preserveErrors: true });
        }
    });

    it("stays unscoped when called directly outside any component instance", () => {
        // Mirrors the existing direct-call pattern used elsewhere in this
        // suite (e.g. table-filters.test.ts): useOrielTableState invoked as a
        // plain function, with no mounted host and thus no active instance
        // for inject() to resolve against.
        const state = useOrielTableState({});

        state.onPage(2);

        expect(lastCallOptions()).not.toHaveProperty("only");
    });
});

describe("useOrielTableState region scoping (ADR-0039 R2)", () => {
    it("scopes the visit to its own region's prop path when inside a region", () => {
        const state = mountTableState({ provide: "envelope", region: "tasks" });

        state.onPage(2);

        // Not the envelope, even though the envelope prop name is also provided:
        // a table inside a region reloads the region, which is the whole point.
        expect(lastCallOptions()).toMatchObject({
            only: ["regions.tasks"],
            preserveState: true,
            preserveScroll: true,
        });
    });

    it("keeps scoping to the envelope when inside a page but no region", () => {
        // The fallback that keeps every page shipped before ADR-0039 unchanged,
        // and the positive control for the assertion above: `regions.tasks` must
        // appear because a region provided it, not because the path is always used.
        const state = mountTableState({ provide: "envelope" });

        state.onPage(2);

        expect(lastCallOptions()).toMatchObject({ only: ["envelope"] });
    });

    it("still falls back to an unscoped visit outside a page entirely", () => {
        const state = mountTableState({ region: undefined });

        state.onPage(2);

        expect(lastCallOptions()).not.toHaveProperty("only");
    });

    it("lets an explicit envelopePropName override win over an enclosing region", () => {
        // The documented escape hatch for a hand-wired mount: a caller naming a
        // prop outright has said what it wants scoped.
        const state = mountTableState({ region: "tasks", envelopePropName: "explicit" });

        state.onPage(2);

        expect(lastCallOptions()).toMatchObject({ only: ["explicit"] });
    });

    it("scopes every state mutator, not only pagination", () => {
        const state = mountTableState({ region: "tasks" });

        state.toggleSort("title");
        expect(lastCallOptions()).toMatchObject({ only: ["regions.tasks"] });

        state.setFilter("status", { value: "open" });
        expect(lastCallOptions()).toMatchObject({ only: ["regions.tasks"] });

        state.onPerPage(25);
        expect(lastCallOptions()).toMatchObject({ only: ["regions.tasks"] });
    });
});
