import { HttpCancelledError, http } from "@inertiajs/core";
import { router } from "@inertiajs/vue3";
import { beforeEach, describe, expect, it } from "vitest";
import { createOrielDeferredRegistry, orielLoadedHeaders, type OrielDeferredRegistry } from "@/composables/orielDeferred";

/**
 * ADR-0099's follow-up against the REAL Inertia 3.6.1 router, with only its HTTP
 * client replaced so the test decides when each request answers. The races here
 * are all Inertia's own behaviour (it cancels every async request when a visit
 * leaves the path, and it interrupts a sync visit when another starts), so a
 * mocked router could not show any of them. Each was found and confirmed by
 * execution in the build's adversarial review slice, and each test was red
 * before the registry learned to keep a cancelled follow-up's keys owed.
 *
 * `simulateNodes()` is what a withheld node does on every page response: if it is
 * still withheld and the registry says its key is owed, it asks again.
 */

type Sent = {
    config: { url: string; headers?: Record<string, string>; signal?: AbortSignal };
    resolve: (response: unknown) => void;
};

let sent: Sent[] = [];
let current: Record<string, unknown> = {};
let registry: OrielDeferredRegistry;
let nodes: { key: string; only: string[]; withheld: (props: Record<string, unknown>) => boolean }[] = [];

const withheldTable = (id: string) => ({ type: "table", props: { id, columns: [{ key: "name" }], withheld: "load" } });
const filledTable = (id: string) => ({ type: "table", props: { id, columns: [{ key: "name" }], rows: [{ _key: "1", name: "Row" }] } });
const envelopeWith = (table: unknown) => ({ protocol: 1, schema: { type: "stack", children: [table] } });

function partialData(entry: Sent): string | undefined {
    return entry.config.headers?.["X-Inertia-Partial-Data"];
}

function live(only: string): Sent[] {
    return sent.filter((entry) => partialData(entry) === only && entry.config.signal?.aborted !== true);
}

function respond(entry: Sent, props: Record<string, unknown>, url = "/oriel-defer-loading"): void {
    entry.resolve({
        status: 200,
        data: JSON.stringify({ component: "OrielPage", props, url, version: null }),
        headers: { "x-inertia": "true" },
    });
}

async function ticks(): Promise<void> {
    for (let i = 0; i < 20; i++) {
        await new Promise((resolve) => setTimeout(resolve, 0));
    }
}

function simulateNodes(): void {
    for (const node of nodes) {
        if (node.withheld(current) && registry.isOwed(node.key)) {
            registry.request(node.key, node.only);
        }
    }
}

beforeEach(() => {
    sent = [];
    registry = createOrielDeferredRegistry();
    nodes = [];

    http.setClient({
        request(config: Sent["config"]) {
            return new Promise((resolve, reject) => {
                sent.push({ config, resolve });
                config.signal?.addEventListener("abort", () => reject(new HttpCancelledError("cancelled", config.url)));
            });
        },
    } as never);

    window.history.replaceState({}, "", "/oriel-defer-loading");

    const initial = {
        envelope: envelopeWith(withheldTable("projects")),
        regions: { feed: [withheldTable("feed")] },
    };

    current = initial;

    router.init({
        initialPage: { component: "OrielPage", props: initial, url: "/oriel-defer-loading", version: null } as never,
        resolveComponent: () => ({}),
        swapComponent: async ({ page }: { page: { props: Record<string, unknown> } }) => {
            current = page.props;
            registry.responded();
            simulateNodes();
        },
    } as never);
});

describe("a follow-up Inertia cancels is asked for again", () => {
    it("re-asks for a region's table after a reactive post to another path cancelled its follow-up (finding 1)", async () => {
        nodes = [{ key: "feed", only: ["regions.feed"], withheld: (props) => JSON.stringify(props.regions).includes('"withheld":"load"') }];

        registry.request("feed", ["regions.feed"]);
        await ticks();
        const followUp = live("regions.feed")[0]!;

        registry.supersede(["envelope"]);
        router.post("/oriel-defer-loading/_oriel/reactive", {}, {
            only: ["envelope"],
            ...orielLoadedHeaders(registry),
            preserveState: true,
            preserveScroll: true,
            preserveUrl: true,
        });
        await ticks();

        // Inertia cancelled it: the post leaves the path.
        expect(followUp.config.signal?.aborted).toBe(true);

        respond(sent.find((entry) => entry.config.url.includes("_oriel/reactive"))!, { envelope: envelopeWith(filledTable("projects")) });
        await ticks();

        expect(live("regions.feed")).toHaveLength(1);
    });

    it("re-asks after the state visit that superseded its follow-up was itself interrupted (finding 2)", async () => {
        nodes = [{ key: "projects", only: ["envelope"], withheld: (props) => JSON.stringify(props.envelope).includes('"withheld":"load"') }];

        registry.request("projects", ["envelope"]);
        await ticks();

        registry.supersede(["envelope"]);
        router.get("/oriel-defer-loading?sort=name", {}, { only: ["envelope"], ...orielLoadedHeaders(registry), preserveState: true });
        await ticks();

        registry.supersede(["regions.feed"]);
        router.get("/oriel-defer-loading?feed%5Bsort%5D=title", {}, { only: ["regions.feed"], ...orielLoadedHeaders(registry), preserveState: true });
        await ticks();

        // The positive control that the loss is real: nothing live names the
        // envelope before the second sort answers.
        expect(live("envelope")).toHaveLength(0);

        respond(live("regions.feed").at(-1)!, { regions: { feed: [filledTable("feed")] } }, "/oriel-defer-loading?feed%5Bsort%5D=title");
        await ticks();

        expect(live("envelope")).toHaveLength(1);
    });

    it("re-asks after an action to another path cancelled its follow-up, even when the redirect's envelope is equal (finding 3)", async () => {
        nodes = [{ key: "projects", only: ["envelope"], withheld: (props) => JSON.stringify(props.envelope).includes('"withheld":"load"') }];

        registry.request("projects", ["envelope"]);
        await ticks();
        const followUp = live("envelope")[0]!;
        const before = current.envelope;

        router.visit("/oriel-defer-loading/export", { method: "post", preserveScroll: true });
        await ticks();

        expect(followUp.config.signal?.aborted).toBe(true);

        respond(sent.at(-1)!, JSON.parse(JSON.stringify({ envelope: before, regions: current.regions })));
        await ticks();

        // Inertia kept the OLD envelope, which is why a watch on the node could
        // never have seen this response.
        expect(current.envelope).toBe(before);
        expect(live("envelope")).toHaveLength(1);
    });
});

describe("the waiting set is per scope", () => {
    it("asks for one key in two scopes separately (finding 4)", async () => {
        registry.request("orders", ["envelope"]);
        registry.request("orders", ["regions.live"]);
        await ticks();

        expect(sent.map(partialData)).toEqual(["envelope", "regions.live"]);
    });
});
