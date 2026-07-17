import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent } from "vue";

const hoisted = vi.hoisted(() => ({ get: vi.fn() }));

// useOrielTableState drives Inertia visits through router.get; spy on it so
// the ADR-0021 D5 partial-reload scoping can be asserted without an Inertia
// app.
vi.mock("@inertiajs/vue3", () => ({ router: { get: hoisted.get } }));

import { orielEnvelopePropKey } from "../src/composables/orielPage";
import { useOrielTableState } from "../src/composables/orielTableState";
import { installConsoleGuard } from "./console-guard";

installConsoleGuard();

type TableState = ReturnType<typeof useOrielTableState>;

// Mounts a bare host component so useOrielTableState runs inside a real
// component instance (required for inject() to resolve a provided value),
// optionally under a provider of the envelope prop key and/or with an
// explicit envelopePropName override.
function mountTableState(options: { provide?: string; envelopePropName?: string } = {}): TableState {
    let state!: TableState;

    const Host = defineComponent({
        setup() {
            state = useOrielTableState(
                options.envelopePropName !== undefined ? { envelopePropName: options.envelopePropName } : {},
            );

            return () => null;
        },
    });

    mount(
        Host,
        options.provide !== undefined ? { global: { provide: { [orielEnvelopePropKey]: options.provide } } } : {},
    );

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
