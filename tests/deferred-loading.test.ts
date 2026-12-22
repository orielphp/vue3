import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, nextTick, ref } from "vue";

const hoisted = vi.hoisted(() => ({ get: vi.fn(), reload: vi.fn(), post: vi.fn(), page: { props: {} as Record<string, unknown> } }));

vi.mock("@inertiajs/vue3", () => ({
    router: { get: hoisted.get, reload: hoisted.reload, post: hoisted.post, on: () => () => undefined },
    usePage: () => hoisted.page,
}));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import {
    activateOrielDeferredRegistry,
    createOrielDeferredRegistry,
    orielDeferredKey,
    orielLoadedHeaders,
    type OrielDeferredRegistry,
} from "@/composables/orielDeferred";
import { orielEnvelopePropKey, orielRegionNameKey } from "@/composables/orielPage";
import { useOrielPoll } from "@/composables/orielPoll";
import { useOrielTableState } from "@/composables/orielTableState";
import { consoleSpies } from "./console-guard";


/**
 * The renderer half of deferred loading. The server answers a follow-up the same way however it
 * was asked, so the property under test is the request the renderer makes (its `only`, its
 * loaded-set header, how many), never only the screen.
 */

type ReloadOptions = {
    only?: string[];
    headers?: Record<string, string>;
    onCancelToken?: (token: { cancel: () => void }) => void;
    onBeforeUpdate?: () => void;
    onCancel?: () => void;
    onFinish?: () => void;
};

function reloadCall(index: number): ReloadOptions {
    return hoisted.reload.mock.calls[index]![0] as ReloadOptions;
}

/** Lands the n-th reload the way Inertia does: before the update, then finish. */
function land(index: number): void {
    reloadCall(index).onBeforeUpdate?.();
    reloadCall(index).onFinish?.();
}

function withheldTable(overrides: Record<string, unknown> = {}): OrielNode {
    return {
        type: "table",
        props: {
            id: "orders",
            columns: [{ key: "reference", label: "Reference", sortable: true }],
            emptyStateHeading: "No records",
            translations: { loading: "Loading..." },
            withheld: "load",
            ...overrides,
        },
    };
}

function mountInPage(node: OrielNode, registry: OrielDeferredRegistry, region?: string) {
    return mount(OrielNodeRenderer, {
        props: { node },
        global: {
            provide: {
                [orielDeferredKey as symbol]: registry,
                [orielEnvelopePropKey as symbol]: "envelope",
                ...(region === undefined ? {} : { [orielRegionNameKey as symbol]: region }),
            },
        },
    });
}

beforeEach(() => {
    hoisted.get.mockReset();
    hoisted.reload.mockReset();
    hoisted.post.mockReset();
    hoisted.page.props = {};
    window.history.replaceState({}, "", "/orders");
});

describe("the loaded-set registry", () => {
    it("coalesces every ask in one tick into ONE follow-up per scope, carrying the loaded set", async () => {
        const registry = createOrielDeferredRegistry();

        registry.request("orders", ["envelope"]);
        registry.request("activity", ["envelope"]);
        registry.request("live-feed", ["regions.live"]);

        expect(hoisted.reload).not.toHaveBeenCalled();

        await Promise.resolve();

        expect(hoisted.reload).toHaveBeenCalledTimes(2);
        expect(reloadCall(0).only).toEqual(["envelope"]);
        expect(reloadCall(1).only).toEqual(["regions.live"]);
        // The keys a follow-up asks for are named, so a table already on screen in the scope is never mistaken for one being drawn.
        expect(reloadCall(0).headers).toEqual({ "X-Oriel-Loaded": "orders,activity,live-feed", "X-Oriel-Background": "1", "X-Oriel-Mount": "orders,activity" });
        expect(reloadCall(1).headers).toMatchObject({ "X-Oriel-Mount": "live-feed" });
        // A follow-up landing after another scope's sort must not take the sort off the address
        // bar.
        expect(reloadCall(0)).toHaveProperty("preserveUrl", true);
    });

    it("URI-encodes each key, so a comma in a key cannot split it", () => {
        const registry = createOrielDeferredRegistry();

        registry.request("orders,archived", ["envelope"]);

        expect(registry.headers()).toEqual({ "X-Oriel-Loaded": "orders%2Carchived" });
    });

    it("sends no header option at all while nothing is deferred", () => {
        // Additivity: every partial on a page with no deferred node is sent unchanged.
        expect(orielLoadedHeaders(createOrielDeferredRegistry())).toEqual({});
        expect(orielLoadedHeaders(undefined)).toEqual({});
    });

    // The server keeps a follow-up neutral to the session (core ADR-0163 amendment 3), so a page
    // submit no longer waits for one: a hold here would last as long as a follow-up that never
    // answers.
    it("sends a page submit while a follow-up is in flight", async () => {
        const registry = createOrielDeferredRegistry();
        const submit = vi.fn();

        registry.request("tasks", ["regions.tasks"]);
        await Promise.resolve();
        registry.roundTrip({}, "submit", submit);

        expect(submit).toHaveBeenCalledTimes(1);
    });

    it("marks a follow-up as a background read, so the server keeps it off the session", async () => {
        const registry = createOrielDeferredRegistry();

        registry.request("tasks", ["regions.tasks"]);
        await Promise.resolve();

        expect(reloadCall(0).headers).toMatchObject({ "X-Oriel-Background": "1" });
    });

    it("sends a round trip beside a follow-up in flight, since it flashes nothing (positive control)", async () => {
        const registry = createOrielDeferredRegistry();
        const roundTrip = vi.fn();

        registry.request("tasks", ["regions.tasks"]);
        await Promise.resolve();
        registry.roundTrip({}, "field:scope", roundTrip);

        expect(roundTrip).toHaveBeenCalledTimes(1);
    });

    it("sends a follow-up asked while a page submit is on the server", async () => {
        const registry = createOrielDeferredRegistry();

        registry.roundTrip({}, "submit", () => {});
        registry.request("tasks", ["regions.tasks"]);
        await Promise.resolve();

        expect(hoisted.reload).toHaveBeenCalledTimes(1);
        expect(reloadCall(0).only).toEqual(["regions.tasks"]);
    });

    it("does not ask twice for a key whose follow-up is in flight", async () => {
        const registry = createOrielDeferredRegistry();

        registry.request("orders", ["envelope"]);
        await Promise.resolve();
        registry.request("orders", ["envelope"]);
        await Promise.resolve();

        expect(hoisted.reload).toHaveBeenCalledTimes(1);
    });

    it("renews a follow-up in flight, cancelling the stale one, when a newer response still withholds", async () => {
        const registry = createOrielDeferredRegistry();
        const cancel = vi.fn();

        registry.request("orders", ["envelope"]);
        await Promise.resolve();
        reloadCall(0).onCancelToken?.({ cancel });

        registry.request("orders", ["envelope"], true);
        await Promise.resolve();

        expect(cancel).toHaveBeenCalledTimes(1);
        expect(hoisted.reload).toHaveBeenCalledTimes(2);
    });

    it("lets a same-scope visit supersede the follow-up in flight", async () => {
        const registry = createOrielDeferredRegistry();
        const cancel = vi.fn();

        registry.request("orders", ["envelope"]);
        await Promise.resolve();
        reloadCall(0).onCancelToken?.({ cancel });

        registry.supersede(["regions.other"]);
        expect(cancel).not.toHaveBeenCalled();

        registry.supersede(["envelope"]);
        expect(cancel).toHaveBeenCalledTimes(1);
        // The superseding visit still names the key, which is what fills it.
        expect(registry.headers()).toEqual({ "X-Oriel-Loaded": "orders" });
    });

    it("stops asking after three follow-ups landed without the node arriving", async () => {
        const registry = createOrielDeferredRegistry();

        for (let attempt = 0; attempt < 3; attempt++) {
            registry.request("orders", ["envelope"]);
            await Promise.resolve();
            land(attempt);
        }

        consoleSpies.warn.mockImplementation(() => {});
        // Answered, so a form holding its submit knows nothing is coming.
        expect(registry.request("orders", ["envelope"])).toBe(false);
        await Promise.resolve();

        expect(hoisted.reload).toHaveBeenCalledTimes(3);
        expect(consoleSpies.warn).toHaveBeenCalledWith(expect.stringContaining('withholding the deferred node "orders"'));
        consoleSpies.warn.mockClear();
    });

    it("hands a follow-up to the visit an asking form supplies, with the loaded set and its bookkeeping (ADR-0103)", async () => {
        const registry = createOrielDeferredRegistry();
        const visit = vi.fn();

        expect(registry.request("budget", ["envelope"], false, visit)).toBe(true);
        registry.request("activity", ["envelope"]);
        await Promise.resolve();

        // The form's transport carries its own key; a node outside any form keeps
        // the scope reload. Both name the whole loaded set.
        expect(visit).toHaveBeenCalledTimes(1);
        expect(hoisted.reload).toHaveBeenCalledTimes(1);
        expect(visit.mock.calls[0]![0]).toMatchObject({ only: ["envelope"], headers: { "X-Oriel-Loaded": "budget,activity" } });

        const options = visit.mock.calls[0]![0] as ReloadOptions;

        expect(registry.isWaiting("budget")).toBe(true);
        options.onBeforeUpdate?.();
        options.onFinish?.();
        expect(registry.isWaiting("budget")).toBe(false);
        expect(registry.isWaiting("activity")).toBe(true);
    });

    it("sends one follow-up per transport, so each form's section is built from its own state (review F8)", async () => {
        const registry = createOrielDeferredRegistry();
        const formA = vi.fn();
        const formB = vi.fn();

        registry.request("a-section", ["envelope"], false, formA);
        registry.request("b-section", ["envelope"], false, formB);
        await Promise.resolve();

        expect(formA).toHaveBeenCalledTimes(1);
        expect(formB).toHaveBeenCalledTimes(1);

        const a = formA.mock.calls[0]![0] as ReloadOptions;

        // A same-scope visit supersedes both.
        registry.supersede(["envelope"]);
        expect(registry.isWaiting("a-section")).toBe(false);
        expect(registry.isWaiting("b-section")).toBe(false);
        expect(a.headers).toEqual({ "X-Oriel-Loaded": "a-section,b-section" });
    });

    it("names a node that arrived without being asked for, from then on (review F4)", async () => {
        const registry = createOrielDeferredRegistry();

        registry.arrived("budget");

        expect(registry.headers()).toEqual({ "X-Oriel-Loaded": "budget" });
    });

    it("still reloads the scope when no asking node supplies a visit", async () => {
        // The control for the test above.
        const registry = createOrielDeferredRegistry();

        registry.request("activity", ["envelope"]);
        await Promise.resolve();

        expect(hoisted.reload).toHaveBeenCalledTimes(1);
        expect(reloadCall(0)).toMatchObject({ only: ["envelope"], preserveUrl: true, preserveErrors: true });
    });

    it("counts every finish, landed, failed or cancelled, and knows what is waiting in any scope", async () => {
        const registry = createOrielDeferredRegistry();

        registry.request("orders", ["envelope"]);
        registry.request("feed", ["regions.feed"]);
        await Promise.resolve();

        expect(registry.isWaiting("orders")).toBe(true);
        expect(registry.isWaiting("feed")).toBe(true);
        expect(registry.isWaiting("nothing")).toBe(false);
        expect(registry.settled.value).toBe(0);

        land(0);
        reloadCall(1).onFinish?.();

        expect(registry.settled.value).toBe(2);
        expect(registry.isWaiting("orders")).toBe(false);
        expect(registry.isWaiting("feed")).toBe(false);
    });

    it("counts only follow-ups that landed, so a failing one keeps retrying", async () => {
        const registry = createOrielDeferredRegistry();

        for (let attempt = 0; attempt < 5; attempt++) {
            registry.request("activity", ["envelope"]);
            await Promise.resolve();
            // A failure finishes without ever updating the page.
            reloadCall(attempt).onFinish?.();
        }

        expect(hoisted.reload).toHaveBeenCalledTimes(5);
    });

    it("clears the count when the node arrives", async () => {
        const registry = createOrielDeferredRegistry();

        for (let attempt = 0; attempt < 3; attempt++) {
            registry.request("orders", ["envelope"]);
            await Promise.resolve();
            land(attempt);
        }

        registry.arrived("orders");
        registry.request("orders", ["envelope"]);
        await Promise.resolve();

        expect(hoisted.reload).toHaveBeenCalledTimes(4);
    });
});

describe("a withheld table", () => {
    it("asks for its records on mount, scoped to the envelope", async () => {
        const registry = createOrielDeferredRegistry();

        mountInPage(withheldTable(), registry);
        await Promise.resolve();

        expect(hoisted.reload).toHaveBeenCalledTimes(1);
        expect(reloadCall(0).only).toEqual(["envelope"]);
        expect(reloadCall(0).headers).toEqual({ "X-Oriel-Loaded": "orders", "X-Oriel-Background": "1", "X-Oriel-Mount": "orders" });
    });

    it("asks through its region when it sits inside one", async () => {
        const registry = createOrielDeferredRegistry();

        mountInPage(withheldTable({ queryStringIdentifier: "orders" }), registry, "orders");
        await Promise.resolve();

        expect(reloadCall(0).only).toEqual(["regions.orders"]);
    });

    it("never asks once its records have arrived, which is every table shipped before this", async () => {
        const registry = createOrielDeferredRegistry();

        mountInPage(withheldTable({ withheld: undefined, rows: [{ _key: "1", reference: "ORD-1" }] }), registry);
        await Promise.resolve();

        expect(hoisted.reload).not.toHaveBeenCalled();
    });

    it("asks again when a same-page response withholds it again, without a remount", async () => {
        // A bulk action is a full visit with preserveState: the table is patched in place, so only
        // a watch can see it return to its loader.
        const registry = createOrielDeferredRegistry();
        const wrapper = mountInPage(withheldTable(), registry);

        await Promise.resolve();
        land(0);

        await wrapper.setProps({ node: withheldTable({ withheld: undefined, rows: [{ _key: "1", reference: "ORD-1" }] }) });
        await wrapper.setProps({ node: withheldTable() });
        await Promise.resolve();

        expect(hoisted.reload).toHaveBeenCalledTimes(2);
    });

    it("renews its follow-up when a newer response re-draws it while that follow-up is in flight", async () => {
        const registry = createOrielDeferredRegistry();
        const cancel = vi.fn();
        const wrapper = mountInPage(withheldTable(), registry);

        await Promise.resolve();
        reloadCall(0).onCancelToken?.({ cancel });

        // A newer response (a saved view picked through its full visit) that
        // still withholds the table.
        await wrapper.setProps({ node: withheldTable({ sort: { column: "reference", direction: "desc" } }) });
        await Promise.resolve();

        expect(cancel).toHaveBeenCalledTimes(1);
        expect(hoisted.reload).toHaveBeenCalledTimes(2);
    });

    it("gates its selection and shows no empty state while withheld", () => {
        const wrapper = mountInPage(withheldTable({ selectable: true }), createOrielDeferredRegistry());

        expect(wrapper.find('[data-slot="table-select-page"]').exists()).toBe(false);
        expect(wrapper.text()).not.toContain("No records");
        expect(wrapper.find('[data-slot="table-loading-live"]').text()).toBe("Loading...");
    });

    it("writes nothing into its loading live region once it has arrived", () => {
        const wrapper = mountInPage(
            withheldTable({ withheld: undefined, rows: [{ _key: "1", reference: "ORD-1" }] }),
            createOrielDeferredRegistry(),
        );

        // Present from first paint, empty: the positive control for the text above.
        expect(wrapper.find('[data-slot="table-loading-live"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="table-loading-live"]').text()).toBe("");
        expect(wrapper.find("[aria-busy]").exists()).toBe(false);
    });
});

describe("the forward-compatibility price (ADR-0099 member 7)", () => {
    it("draws a withheld table's EMPTY STATE on a renderer that ignores the marker", () => {
        // The contract records this rather than hiding it: the rows are simply
        // absent, so a renderer that does not read `withheld` paints the one
        // thing that is false. Stripping the marker is that renderer.
        const node = withheldTable();
        const { withheld: _ignored, ...ignoring } = node.props as Record<string, unknown>;

        const wrapper = mountInPage({ ...node, props: ignoring }, createOrielDeferredRegistry());

        expect(_ignored).toBe("load");
        expect(wrapper.text()).toContain("No records");
        // The positive control: the marker is what keeps it off.
        expect(mountInPage(withheldTable(), createOrielDeferredRegistry()).text()).not.toContain("No records");
    });
});

describe("a follow-up that never landed (ADR-0099 review, findings 1 to 3)", () => {
    it("is asked for again at the next response when Inertia cancelled it", async () => {
        const registry = createOrielDeferredRegistry();

        mountInPage(withheldTable(), registry);
        await Promise.resolve();

        reloadCall(0).onCancel?.();
        registry.responded();
        await nextTick();
        await Promise.resolve();

        expect(hoisted.reload).toHaveBeenCalledTimes(2);
    });

    it("waits for the next visit instead when it failed, which is D4's rule", async () => {
        const registry = createOrielDeferredRegistry();

        mountInPage(withheldTable(), registry);
        await Promise.resolve();

        // A failure finishes with no cancel and no landing.
        reloadCall(0).onFinish?.();
        registry.responded();
        await nextTick();
        await Promise.resolve();

        expect(hoisted.reload).toHaveBeenCalledTimes(1);
    });
});

describe("a table state visit on a page with deferred nodes", () => {
    it("names the loaded set and supersedes the follow-up in flight", async () => {
        const registry = createOrielDeferredRegistry();
        const cancel = vi.fn();
        let state!: ReturnType<typeof useOrielTableState>;

        registry.request("orders", ["envelope"]);
        await Promise.resolve();
        reloadCall(0).onCancelToken?.({ cancel });

        mount(defineComponent({
            setup() {
                state = useOrielTableState({});

                return () => h("div");
            },
        }), { global: { provide: { [orielDeferredKey as symbol]: registry, [orielEnvelopePropKey as symbol]: "envelope" } } });

        state.toggleSort("reference");

        const options = hoisted.get.mock.calls[0]![2] as ReloadOptions;
        expect(options.only).toEqual(["envelope"]);
        expect(options.headers).toEqual({ "X-Oriel-Loaded": "orders" });
        expect(cancel).toHaveBeenCalledTimes(1);
    });

    it("sends no header on a page with no deferred node", () => {
        let state!: ReturnType<typeof useOrielTableState>;

        mount(defineComponent({
            setup() {
                state = useOrielTableState({});

                return () => h("div");
            },
        }), { global: { provide: { [orielDeferredKey as symbol]: createOrielDeferredRegistry(), [orielEnvelopePropKey as symbol]: "envelope" } } });

        state.toggleSort("reference");

        expect(hoisted.get.mock.calls[0]![2]).not.toHaveProperty("headers");
    });
});

describe("a poll on a page with deferred nodes", () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it("names the loaded set, so a loaded deferred node in the region is not withheld again", () => {
        vi.useFakeTimers();

        const registry = createOrielDeferredRegistry();
        const release = activateOrielDeferredRegistry(registry);

        registry.request("orders", ["regions.live"]);

        const wrapper = mount(defineComponent({
            setup() {
                useOrielPoll("live", ref(5000));

                return () => h("div");
            },
        }));

        hoisted.reload.mockReset();
        vi.advanceTimersByTime(5000);

        expect(reloadCall(0).only).toEqual(["regions.live"]);
        expect(reloadCall(0).headers).toEqual({ "X-Oriel-Loaded": "orders", "X-Oriel-Background": "1" });

        wrapper.unmount();
        release();
    });
});

describe("a withheld container", () => {
    let observers: { callback: IntersectionObserverCallback; disconnected: boolean }[] = [];

    beforeEach(() => {
        observers = [];
        vi.stubGlobal("IntersectionObserver", class {
            private entry: { callback: IntersectionObserverCallback; disconnected: boolean };

            constructor(callback: IntersectionObserverCallback) {
                this.entry = { callback, disconnected: false };
                observers.push(this.entry);
            }

            observe(): void {}

            disconnect(): void {
                this.entry.disconnected = true;
            }
        });
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    function intersect(isIntersecting: boolean): void {
        observers[0]!.callback([{ isIntersecting } as IntersectionObserverEntry], {} as IntersectionObserver);
    }

    function withheldSection(extra: Record<string, unknown> = {}): OrielNode {
        return { type: "section", key: "activity", props: { heading: "Activity", withheld: "visible", ...extra } };
    }

    it("waits for the viewport, then asks once", async () => {
        const registry = createOrielDeferredRegistry();

        mountInPage(withheldSection(), registry);
        await Promise.resolve();

        expect(hoisted.reload).not.toHaveBeenCalled();

        intersect(true);
        await Promise.resolve();

        expect(hoisted.reload).toHaveBeenCalledTimes(1);
        expect(reloadCall(0).headers).toEqual({ "X-Oriel-Loaded": "activity", "X-Oriel-Background": "1", "X-Oriel-Mount": "activity" });
    });

    it("retries on re-entry after a failed follow-up, as v5's observer does", async () => {
        const registry = createOrielDeferredRegistry();

        mountInPage(withheldSection(), registry);

        intersect(true);
        await Promise.resolve();
        reloadCall(0).onFinish?.();

        intersect(false);
        intersect(true);
        await Promise.resolve();

        expect(hoisted.reload).toHaveBeenCalledTimes(2);
        expect(observers[0]!.disconnected).toBe(false);
    });

    it("renews when a newer response still withholds it while it is on screen", async () => {
        const registry = createOrielDeferredRegistry();
        const cancel = vi.fn();
        const wrapper = mountInPage(withheldSection(), registry);

        intersect(true);
        await Promise.resolve();
        reloadCall(0).onCancelToken?.({ cancel });

        await wrapper.setProps({ node: withheldSection({ description: "Newer" }) });
        await nextTick();
        await Promise.resolve();

        expect(cancel).toHaveBeenCalledTimes(1);
        expect(hoisted.reload).toHaveBeenCalledTimes(2);
    });

    it("asks again at the next response, while on screen, when Inertia cancelled its follow-up", async () => {
        const registry = createOrielDeferredRegistry();

        mountInPage(withheldSection(), registry);
        intersect(true);
        await Promise.resolve();

        reloadCall(0).onCancel?.();
        registry.responded();
        await nextTick();
        await Promise.resolve();

        expect(hoisted.reload).toHaveBeenCalledTimes(2);
    });

    it("draws a collapsed withheld section's toggle, closed, and asks nothing before it opens", async () => {
        const wrapper = mountInPage(withheldSection({ collapsible: true, collapsed: true }), createOrielDeferredRegistry());
        const trigger = wrapper.get("button[aria-expanded]");

        expect(trigger.attributes("aria-expanded")).toBe("false");
        // Hidden content is never intersecting in a browser, so the placeholder waits for the
        // toggle.
        expect((wrapper.get("[data-oriel-withheld]").element.closest("[data-slot='card-content']") as HTMLElement).style.display).toBe("none");
        expect(hoisted.reload).not.toHaveBeenCalled();

        await trigger.trigger("click");

        expect(trigger.attributes("aria-expanded")).toBe("true");
    });

    it("draws the region skeleton with the shared loading label", () => {
        hoisted.page.props = { oriel: { regions: { loading: "Chargement…" } } };

        const wrapper = mountInPage(withheldSection(), createOrielDeferredRegistry());
        const placeholder = wrapper.find("[data-oriel-withheld]");

        expect(placeholder.attributes("role")).toBe("status");
        expect(placeholder.attributes("aria-busy")).toBe("true");
        expect(placeholder.text()).toBe("Chargement…");
    });

    it("defers each container's content the same way", async () => {
        for (const node of [
            { type: "fieldset", key: "totals", props: { label: "Totals", withheld: "visible" } },
            { type: "grid", key: "cards", props: { withheld: "visible" } },
            { type: "flex", key: "row", props: { withheld: "visible" } },
        ] as OrielNode[]) {
            const wrapper = mountInPage(node, createOrielDeferredRegistry());

            expect(wrapper.find("[data-oriel-withheld]").exists(), node.type).toBe(true);
            wrapper.unmount();
        }
    });

    it("defers a tab's panel and keeps its trigger", () => {
        const wrapper = mountInPage({
            type: "tabs",
            children: [
                { type: "tab", key: "summary", props: { label: "Summary" }, children: [{ type: "text", props: { content: "Eager" } }] },
                { type: "tab", key: "history", props: { label: "History", withheld: "visible" } },
            ],
        }, createOrielDeferredRegistry());

        expect(wrapper.text()).toContain("History");
        expect(wrapper.find('[data-oriel-tab-panel="history"] [data-oriel-withheld]').exists()).toBe(true);
        expect(wrapper.find('[data-oriel-tab-panel="summary"] [data-oriel-withheld]').exists()).toBe(false);
    });

    it("renders its children, and no placeholder, once they arrive", async () => {
        const wrapper = mountInPage({
            type: "section",
            key: "activity",
            props: { heading: "Activity" },
            children: [{ type: "text", props: { content: "Arrived" } }],
        }, createOrielDeferredRegistry());

        await flushPromises();

        expect(wrapper.text()).toContain("Arrived");
        expect(wrapper.find("[data-oriel-withheld]").exists()).toBe(false);
    });
});

describe("a table withheld until it is visible (ADR-0163)", () => {
    let observers: { callback: IntersectionObserverCallback }[] = [];

    beforeEach(() => {
        observers = [];
        vi.stubGlobal("IntersectionObserver", class {
            constructor(callback: IntersectionObserverCallback) {
                observers.push({ callback });
            }

            observe(): void {}

            disconnect(): void {}
        });
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("asks for its records only once it enters the viewport, where a load table asks at once", async () => {
        const registry = createOrielDeferredRegistry();

        mountInPage(withheldTable({ withheld: "visible" }), registry);
        await Promise.resolve();

        expect(hoisted.reload).not.toHaveBeenCalled();

        observers[0]!.callback([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
        await Promise.resolve();

        expect(hoisted.reload).toHaveBeenCalledTimes(1);
        expect(reloadCall(0).headers).toEqual({ "X-Oriel-Loaded": "orders", "X-Oriel-Background": "1", "X-Oriel-Mount": "orders" });
    });
});


describe("a layout tab's lazy badge", () => {
    const tabs = (props: Record<string, unknown>): OrielNode => ({
        type: "tabs",
        props: {},
        children: [{ type: "tab", key: "open", props: { label: "Open", ...props } }],
    });

    it("asks once by badge:{key}, spins until it arrives, then draws it", async () => {
        const wrapper = mountInPage(tabs({ badgeWithheld: true }), createOrielDeferredRegistry());

        await flushPromises();

        expect(hoisted.reload).toHaveBeenCalledOnce();
        expect(reloadCall(0).only).toEqual(["envelope"]);
        expect(reloadCall(0).headers).toMatchObject({ "X-Oriel-Loaded": "badge%3Aopen" });
        expect(wrapper.find('[data-slot="tab-badge-placeholder"]').exists()).toBe(true);

        land(0);
        await wrapper.setProps({ node: tabs({ badge: { label: "3" } }) });
        await flushPromises();

        expect(wrapper.find('[data-slot="tab-badge-placeholder"]').exists()).toBe(false);
        expect(wrapper.text()).toContain("3");
        expect(hoisted.reload).toHaveBeenCalledOnce();
    });

    it("asks nothing for a badge the page already carries", async () => {
        mountInPage(tabs({ badge: { label: "3" } }), createOrielDeferredRegistry());
        await flushPromises();

        expect(hoisted.reload).not.toHaveBeenCalled();
    });
});
