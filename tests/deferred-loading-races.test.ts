import { HttpCancelledError, http } from "@inertiajs/core";
import { router } from "@inertiajs/vue3";
import { beforeEach, describe, expect, it } from "vitest";
import { createOrielDeferredRegistry, orielLoadedHeaders, type OrielDeferredRegistry } from "@/composables/orielDeferred";

/**
 * The follow-up against the real Inertia router, with only its HTTP client replaced so the test
 * decides when each request answers. These races are Inertia's own (it cancels the async requests
 * aimed at the page when a visit leaves it, and interrupts a sync visit when another starts), so
 * a mocked router could not show them.
 *
 * `simulateNodes()` is what a withheld node does on every page response: if still withheld and its
 * key is owed, it asks again.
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

    start({ envelope: envelopeWith(withheldTable("projects")), regions: { feed: [withheldTable("feed")] } }, simulateNodes);
});

function start(initial: Record<string, unknown>, onResponse: () => void): void {
    window.history.replaceState({}, "", "/oriel-defer-loading");
    current = initial;

    router.init({
        initialPage: { component: "OrielPage", props: initial, url: "/oriel-defer-loading", version: null } as never,
        resolveComponent: () => ({}),
        swapComponent: async ({ page }: { page: { props: Record<string, unknown> } }) => {
            current = page.props;
            registry.responded();
            onResponse();
        },
    } as never);
}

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

    it("never lands a table follow-up's older answer after an action answering with the same page", async () => {
        registry.request("projects", ["envelope"]);
        await ticks();
        const followUp = live("envelope")[0]!;

        router.visit("/oriel-defer-loading/archive", { method: "post", preserveScroll: true });
        await ticks();
        respond(sent.at(-1)!, { envelope: envelopeWith(filledTable("fresh")), regions: current.regions });
        await ticks();

        // The follow-up was asked before the action wrote, so its answer is stale.
        respond(followUp, { envelope: envelopeWith(filledTable("stale")) });
        await ticks();

        expect(JSON.stringify(current.envelope)).toContain('"id":"fresh"');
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

describe("a tab asked for while another envelope follow-up is in flight", () => {
    // The suspected loss behind a flaky browser run: the totals section's follow-up is in flight
    // when the chosen tab asks for its own. Each answer order still fills the tab, because an older
    // answer that still withholds it gives the tab a new node, which renews its ask.
    const section = (key: string, filled: boolean) =>
        filled ? { type: "section", key, children: [{ type: "text", props: { content: key } }] } : { type: "section", key, props: { withheld: "load" } };
    const envelope = (totals: boolean, budget: boolean) => ({ protocol: 1, schema: { type: "stack", children: [section("totals", totals), section("budget", budget)] } });
    const isWithheld = (key: string) => JSON.stringify(current.envelope).includes(`"key":"${key}","props":{"withheld"`);

    for (const order of ["older first", "newer first", "older, then newer later", "newer, then older later"]) {
        it(`fills the tab when the answers land ${order}`, async () => {
            // What OrielWithheldContent does on screen: a new node while still withheld renews the ask.
            let seen: unknown;

            start({ envelope: envelope(false, false) }, () => {
                const changed = current.envelope !== seen;

                seen = current.envelope;

                for (const key of ["totals", "budget"]) {
                    if (!isWithheld(key)) {
                        registry.arrived(key);
                    } else if (changed || registry.isOwed(key)) {
                        registry.request(key, ["envelope"], changed);
                    }
                }
            });
            seen = current.envelope;

            registry.request("totals", ["envelope"]);
            await ticks();
            registry.request("budget", ["envelope"]);
            await ticks();

            const [older, newer] = live("envelope");
            const answerOlder = () => respond(older!, { envelope: envelope(true, false) });
            const answerNewer = () => respond(newer!, { envelope: envelope(true, true) });

            if (order === "older first") {
                answerOlder();
                answerNewer();
            } else if (order === "newer first") {
                answerNewer();
                answerOlder();
            } else if (order === "older, then newer later") {
                answerOlder();
                await ticks();
                answerNewer();
            } else {
                answerNewer();
                await ticks();
                answerOlder();
            }

            await ticks();

            for (const renewed of live("envelope").filter((entry) => entry !== older && entry !== newer)) {
                respond(renewed, { envelope: envelope(true, true) });
            }

            await ticks();

            expect(isWithheld("budget")).toBe(false);
        });
    }
});

describe("a node asking while its follow-up's answer is being applied", () => {
    // A table's viewport observer fires on its own clock. Inertia calls onBeforeUpdate, then resolves
    // the component and writes history before the page swaps, so a first intersection can land in
    // between, while the table still draws its loader.
    it("does not send a second follow-up for a key its landing answer fills", async () => {
        const off = router.on("beforeUpdate", () => {
            registry.request("projects", ["envelope"]);
        });

        registry.request("projects", ["envelope"]);
        await ticks();
        respond(live("envelope")[0]!, { envelope: envelopeWith(filledTable("projects")) });
        await ticks();
        off();

        expect(JSON.stringify(current.envelope)).toContain('"rows"');
        expect(sent.filter((entry) => partialData(entry) === "envelope")).toHaveLength(1);
    });

    it("still asks again when the landing answer withheld the key once more", async () => {
        let seen = current.envelope;

        start(current, () => {
            const changed = current.envelope !== seen;

            seen = current.envelope;

            if (changed && JSON.stringify(current.envelope).includes('"withheld":"load"')) {
                registry.request("projects", ["envelope"], true);
            }
        });

        registry.request("projects", ["envelope"]);
        await ticks();
        respond(live("envelope")[0]!, { envelope: envelopeWith({ ...withheldTable("projects"), key: "again" }) });
        await ticks();

        expect(sent.filter((entry) => partialData(entry) === "envelope")).toHaveLength(2);
    });
});
