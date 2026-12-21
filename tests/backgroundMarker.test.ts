import { HttpCancelledError, http, router } from "@inertiajs/core";
import type { HttpRequestConfig, HttpResponse } from "@inertiajs/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { markOrielVisit } from "@/composables/orielDeferred";

/**
 * Every Inertia visit tells core whether the reader asked for it (ADR-0163 amendment 6), against
 * the REAL core router with a recording HTTP client. Inertia's own deferred load is told apart by
 * `visit.deferredProps`, which Inertia types as internal (`InternalActiveVisit`): the first test
 * fails the day Inertia renames it, instead of the deferred loads silently becoming reader visits.
 */

const sent: HttpRequestConfig[] = [];
let off: VoidFunction;

beforeEach(() => {
    sent.length = 0;
    window.history.replaceState({}, "", "/dashboard");

    http.setClient({
        request: (config: HttpRequestConfig) =>
            new Promise<HttpResponse>((_, reject) => {
                sent.push(config);
                config.signal?.addEventListener("abort", () => reject(new HttpCancelledError("cancelled")));
            }),
    });

    off = router.on("before", markOrielVisit);
});

afterEach(() => {
    off();
    router.cancelAll();
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const background = (config: HttpRequestConfig) => (config.headers as Record<string, string> | undefined)?.["X-Oriel-Background"];

describe("the background marker", () => {
    it("marks Inertia's own deferred load as a background read", async () => {
        router.init({
            initialPage: {
                component: "OrielPage",
                props: { errors: {} },
                url: "/dashboard",
                version: null,
                rescuedProps: [],
                deferredProps: { default: ["regions.stats"] },
                rememberedState: {},
                flash: {},
            } as never,
            resolveComponent: async () => ({}),
            swapComponent: async () => undefined,
        });
        await settle();
        await settle();

        const load = sent.find((config) => (config.headers as Record<string, string>)["X-Inertia-Partial-Data"] === "regions.stats");

        expect(load).toBeDefined();
        expect(background(load!)).toBe("1");
        // First fetch of what the page has not drawn, which a session-remembering table restores into.
        expect((load!.headers as Record<string, string>)["X-Oriel-Mount"]).toBe("1");
    });

    it("does not mark a poll or a reader's visit as a mount", async () => {
        router.reload({ only: ["regions.stats"], headers: { "X-Oriel-Background": "1" } });
        await settle();

        expect((sent.at(-1)!.headers as Record<string, string>)["X-Oriel-Mount"]).toBeUndefined();
    });

    it("marks a visit the reader makes as the reader's, even one asking for a deferred region's key", async () => {
        router.get("/dashboard", { sort: "name" }, { only: ["regions.stats"], preserveState: true });
        await settle();

        expect(background(sent.at(-1)!)).toBe("0");
    });

    it("keeps a mark the visit already carries", async () => {
        router.reload({ only: ["envelope"], headers: { "X-Oriel-Background": "1" } });
        await settle();

        expect(background(sent.at(-1)!)).toBe("1");
    });
});
