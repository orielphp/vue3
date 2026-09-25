import { mount } from "@vue/test-utils";
import { Check, CircleX } from "@lucide/vue";
import { computed, defineComponent, h, nextTick, type PropType } from "vue";
import { describe, expect, it, vi } from "vitest";

// The form fixtures mount OrielForm, which builds an Inertia form; stub it
// so fixture rendering stays hermetic (no Inertia app, no network).
// ADR-0079's fixture assertion has to read the form the field wrote into, so
// the stub is captured as it is made. Every other fixture ignores it.
const hoisted = vi.hoisted(() => ({ forms: [] as unknown[] }));

// chart.js needs a 2D canvas context, which happy-dom does not have, so a chart
// whose import had landed logged "Failed to create chart" into whichever test
// was running at the time: the dashboard's once an earlier test waited long
// enough for the import to finish (ADR-0105's slider tests). What these tests
// assert is everything around the canvas, so the library is held back.
vi.mock("@/lib/chart", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/chart")>()),
    loadChart: () => new Promise(() => {}),
}));

vi.mock("@inertiajs/vue3", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@inertiajs/vue3")>();
    const { makeStubForm } = await import("./oriel-form-stub");

    return {
        // The REAL Deferred and WhenVisible (ADR-0070), not stubs. A stub of
        // either would only prove the stub, and their whole contribution is
        // arrival logic this repo does not own: Deferred's test is
        // `get(page.props, key) !== undefined` against Inertia's own page
        // accessor, and WhenVisible owns an IntersectionObserver. Both are safe
        // to mount hermetically because `usePage()` reads a module-level ref
        // that is simply undefined with no Inertia app, which resolves to
        // exactly the "not arrived yet" state a first paint has.
        Deferred: actual.Deferred,
        WhenVisible: actual.WhenVisible,
        useForm: (method: string, url: string, data: Record<string, unknown>) => {
            const form = makeStubForm(method, url, data);
            hoisted.forms.push(form);

            return form;
        },
        // A select fixture with an optionsUrl reaches the non-visit GET, and any
        // component reading the shared bag reaches usePage; both stay hermetic.
        http: { getClient: () => ({ request: () => Promise.resolve({ status: 200, data: "[]", headers: {} }) }) },
        usePage: () => ({ props: {} }),
    };
});

import type { OrielEnvelope, OrielNode } from "@/index";
import { OrielNodeRenderer, OrielRenderer } from "@/index";
import { orielEnvelopePropKey, orielRegionNameKey, orielRegionsKey } from "@/composables/orielPage";
import { orielDeferredKey, type OrielDeferredRegistry } from "@/composables/orielDeferred";
import { ref as vueRef } from "vue";
import { createDefaultRegistry, registryKey } from "@/registry";
import { useOrielField } from "@/index";
import type { StubForm } from "./oriel-form-stub";
import { activeOrielPolls } from "@/composables/orielPoll";
import { installConsoleGuard } from "./console-guard";
import { fixtureFiles, loadFixture } from "./fixtures";
import { supportCssSupports } from "./slider-support";

const consoleSpies = installConsoleGuard();

/**
 * A recording stand-in for the page's deferred-loading registry (ADR-0099), so a
 * withheld fixture mounts as it would inside OrielPage and its ask is visible.
 */
function recordingDeferredRegistry(): OrielDeferredRegistry & { asked: [string, string[], boolean][] } {
    const asked: [string, string[], boolean][] = [];

    return {
        asked,
        request: (key, only, renew = false) => {
            asked.push([key, only, renew]);

            return true;
        },
        isWaiting: () => false,
        arrived: () => {},
        headers: () => ({}),
        supersede: () => {},
        isOwed: () => false,
        responses: vueRef(0),
        responded: () => {},
        settled: vueRef(0),
        roundTrip: (_owner, _slot, send) => send(() => {}),
        forget: () => {},
    };
}

function currentStubForm(): StubForm {
    return hoisted.forms[hoisted.forms.length - 1] as StubForm;
}

/**
 * The tasks table a page would serve under `regions.tasks`. Hand-built rather
 * than loaded, because no fixture can hold it (ADR-0039 R3): it is not part of
 * any envelope.
 */
function regionTasksTableNode(): OrielNode {
    return {
        type: "table",
        props: {
            id: "tasks-table",
            queryStringIdentifier: "tasks",
            columns: [{ key: "title", label: "Title" }],
            rows: [{ _key: "1", title: "Write the ADR" }],
        },
    };
}

/**
 * One rendering assertion per fixture, keyed by path relative to the
 * fixtures dir. The coverage guard below fails when a fixture has no
 * entry here.
 */
const fixtureAssertions: Record<string, () => void | Promise<void>> = {
    // ADR-0075. Both fixtures assert the ANCHOR-versus-BUTTON split, because
    // that is the whole of what an absent neighbour url means: an enabled side
    // is a real <a href> so modifier clicks work, and an edge is a real
    // <button disabled> rather than an anchor with aria-disabled, which a
    // keyboard and a middle click would still follow.
    "nodes/record-navigation.json": () => {
        const node = loadFixture<OrielNode>("nodes/record-navigation.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const nav = wrapper.find('[data-record-nav="root"]');
        expect(nav.exists()).toBe(true);
        expect(nav.element.tagName).toBe("NAV");
        expect(nav.attributes("aria-label")).toBe("Record navigation");

        const previous = wrapper.find('[data-record-nav="previous"]');
        const next = wrapper.find('[data-record-nav="next"]');

        expect(previous.element.tagName).toBe("A");
        expect(previous.attributes("href")).toBe("/crew/1");
        expect(previous.attributes("disabled")).toBeUndefined();
        expect(previous.text()).toContain("Previous record");

        expect(next.element.tagName).toBe("A");
        expect(next.attributes("href")).toBe("/crew/3");
        expect(next.text()).toContain("Next record");

        // The position template is interpolated client side, as the pagination
        // summary is, so the wire carries ":position of :total" and never a
        // pre-baked sentence.
        expect(wrapper.find('[data-record-nav="position"]').text()).toBe("2 of 3");
        expect(wrapper.find('[data-record-nav="stale"]').exists()).toBe(false);
    },

    "nodes/record-navigation-edge.json": () => {
        const node = loadFixture<OrielNode>("nodes/record-navigation-edge.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const previous = wrapper.find('[data-record-nav="previous"]');
        const next = wrapper.find('[data-record-nav="next"]');

        // The edge: disabled and still drawn, so the boundary is announced
        // rather than silently missing. The consumer wraps here instead.
        expect(previous.element.tagName).toBe("BUTTON");
        expect(previous.attributes("disabled")).toBeDefined();
        expect(previous.attributes("href")).toBeUndefined();
        expect(previous.text()).toContain("Previous record");

        // The positive control for that suppression: the other side is a live
        // anchor on the same render, so "disabled" is the edge and not a broken
        // component.
        expect(next.element.tagName).toBe("A");
        expect(next.attributes("href")).toBe("/crew/2");
        expect(next.attributes("disabled")).toBeUndefined();

        expect(wrapper.find('[data-record-nav="position"]').text()).toBe("1 of 3");
    },

    // ADR-0077: an application-owned type. Oriel owns the FIXTURE because the
    // holder is Oriel's class, and no core registry can resolve the type,
    // because applications own their types. Both halves are asserted: with the
    // shipped registry the node lands on the tolerant fallback (which is the
    // honest rendering of a type this package does not know, and pins the
    // ADR-0077 D4 notice composition at the fixture layer), and with the
    // application's own component registered the props arrive verbatim.
    "nodes/custom.json": () => {
        const node = loadFixture<OrielNode>("nodes/custom.json");

        const unregistered = mount(OrielNodeRenderer, { props: { node } });

        expect(unregistered.find("[data-oriel-unknown-type]").attributes("data-oriel-unknown-type"))
            .toBe("acme:stat-card");
        expect(consoleSpies.warn).toHaveBeenCalledWith('[oriel] Unknown component type "acme:stat-card".');
        consoleSpies.warn.mockClear();

        const StatCard = defineComponent({
            name: "StatCard",
            props: {
                label: { type: String, default: "" },
                value: { type: String, default: "" },
                trend: { type: Object as PropType<{ direction: string; percentage: number }>, default: undefined },
            },
            setup: (props, { slots }) => () =>
                h("article", { "data-slot": "acme-stat-card", "data-trend": props.trend?.direction }, [
                    h("p", props.label),
                    h("strong", props.value),
                    h("small", `${props.trend?.percentage ?? 0}%`),
                    slots.default?.(),
                ]),
        });

        const registered = mount(OrielNodeRenderer, {
            props: { node },
            global: {
                provide: {
                    [registryKey as symbol]: computed(() =>
                        createDefaultRegistry({ "acme:stat-card": StatCard }),
                    ),
                },
            },
        });

        const card = registered.get('[data-slot="acme-stat-card"]');
        expect(card.find("p").text()).toBe("Revenue");
        expect(card.find("strong").text()).toBe("$1,240");
        expect(card.find("small").text()).toBe("12%");
        expect(card.attributes("data-trend")).toBe("up");
        expect(card.text()).toContain("Compared with last month");
    },

    // ADR-0079: the FIELD half of the hatch, and this assertion is deliberately
    // not the display one's shape. A display node only has to arrive; a field
    // has to BIND, so mounting it bare would pin nothing that matters. It is
    // mounted inside a real OrielForm, under an application component that
    // calls the exported `useOrielField()`, and the assertions are the three
    // halves of the leaf contract: the structured default seeds the form under
    // the field's one name, a write reaches the same key, and the error the
    // form holds for that key surfaces on the component.
    "nodes/custom-field.json": async () => {
        const node = loadFixture<OrielNode>("nodes/custom-field.json");

        const AddressField = defineComponent({
            name: "AddressField",
            props: {
                name: { type: String, default: undefined },
                label: { type: String, default: "" },
                default: { type: Object as PropType<Record<string, string>>, default: () => ({}) },
            },
            setup(props) {
                const { model, error } = useOrielField<Record<string, string>>(
                    () => props.name,
                    props.default,
                );

                return () =>
                    h("div", { "data-slot": "acme-address" }, [
                        h("label", props.label),
                        h("input", {
                            "data-slot": "acme-address-city",
                            value: model.value.city ?? "",
                            onInput: (event: Event) => {
                                model.value = {
                                    ...model.value,
                                    city: (event.target as HTMLInputElement).value,
                                };
                            },
                        }),
                        h("p", { "data-slot": "acme-address-error" }, error.value ?? ""),
                    ]);
            },
        });

        const envelope: OrielEnvelope = {
            protocol: 1,
            schema: {
                type: "form",
                props: { action: "/save", submitLabel: "Save" },
                children: [node],
            },
        };

        const wrapper = mount(OrielRenderer, {
            props: {
                envelope,
                registry: createDefaultRegistry({
                    // The resolver reads the NODE, exactly as every core field's
                    // does (`registry.ts:295` for key-value, the nearest shape).
                    // A resolver that ignores its argument seeds the field's
                    // empty value over the one the server sent, which is a
                    // mistake an application can make and the docs now name.
                    "acme:address": {
                        component: AddressField,
                        fieldDefault: (node) => (node.props?.default as Record<string, string> | undefined) ?? {},
                    },
                }),
            },
        });

        // It rendered as the application's component, not as the tolerant
        // fallback, which is the positive control for everything below.
        expect(wrapper.find('[data-slot="acme-address"]').exists()).toBe(true);
        expect(wrapper.find("label").text()).toBe("Postal address");

        // The structured default reached the form under ONE name. This is the
        // object-valued leaf: `address` holds the whole object, and no key
        // named `address.city` exists anywhere in the form's state.
        const form = currentStubForm();
        expect(form.address).toEqual({
            street: "1 Main Street",
            city: "Colombo",
            postcode: "00100",
            country: "LK",
        });
        expect(Object.keys(form)).not.toContain("address.city");

        const city = wrapper.get('[data-slot="acme-address-city"]');
        expect((city.element as HTMLInputElement).value).toBe("Colombo");

        // A write goes back to the same one key, the rest of the object intact.
        await city.setValue("Kandy");
        expect(currentStubForm().address).toEqual({
            street: "1 Main Street",
            city: "Kandy",
            postcode: "00100",
            country: "LK",
        });
    },

    "nodes/heading.json": () => {
        const node = loadFixture<OrielNode>("nodes/heading.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const heading = wrapper.find("h1");
        expect(heading.exists()).toBe(true);
        expect(heading.text()).toBe("Oriel link check");
        expect(wrapper.find("h2").exists()).toBe(false);
    },

    "nodes/badge.json": () => {
        const node = loadFixture<OrielNode>("nodes/badge.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const badge = wrapper.find('[data-slot="badge"]');
        expect(badge.exists()).toBe(true);
        expect(badge.classes()).toContain("bg-primary");
        expect(badge.classes()).toContain("text-primary-foreground");
        expect(badge.text()).toBe("Rendered by @oriel/vue3");
    },

    "nodes/badge-color.json": () => {
        const node = loadFixture<OrielNode>("nodes/badge-color.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const badge = wrapper.find('[data-slot="badge"]');
        expect(badge.exists()).toBe(true);
        expect(badge.attributes("class")).toContain("destructive");
        expect(badge.text()).toBe("Overdue");
    },

    "nodes/grid.json": () => {
        const node = loadFixture<OrielNode>("nodes/grid.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const grid = wrapper.find(".grid");
        expect(grid.classes()).toEqual(
            expect.arrayContaining(["grid", "gap-4", "grid-cols-1", "md:grid-cols-2", "xl:grid-cols-4"]),
        );

        const items = grid.element.children;
        expect(items).toHaveLength(3);
        expect(items[0]?.className.split(" ")).toEqual(["col-span-1", "lg:col-span-2"]);
        expect(items[1]?.className.split(" ")).toEqual(["col-span-1", "md:col-span-2", "xl:col-span-3"]);
        expect(items[2]?.className.split(" ")).toEqual(["col-span-full"]);
    },

    // ADR-0059. The stats overview is a Grid of tiles and nothing more, which
    // is what this asserts: three cards inside one grid, no container node
    // between them.
    "nodes/stat.json": () => {
        const node = loadFixture<OrielNode>("nodes/stat.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const tiles = wrapper.findAll('[data-slot="stat"]');
        expect(tiles).toHaveLength(3);
        // A bare columns(3) means "three from lg up, one below" (the
        // GridVocabulary implicit base), so a stats row stacks on a phone.
        expect(wrapper.find(".grid").classes()).toEqual(expect.arrayContaining(["grid", "grid-cols-1", "lg:grid-cols-3"]));

        expect(tiles[0]?.find('[data-slot="stat-label"]').text()).toBe("Open projects");
        expect(tiles[0]?.find('[data-slot="stat-value"]').text()).toBe("42");
        expect(tiles[0]?.find('[data-slot="stat-description"]').text()).toBe("7% more than last month");

        // A url wraps the VALUE rather than the card, so a tile that also
        // carried an action would not nest two interactive controls.
        const linked = tiles[0]?.find('[data-slot="stat-value"]');
        expect(linked?.element.tagName).toBe("A");
        expect(linked?.attributes("href")).toBe("/projects?status=active");

        // The sparkline canvas is decorative, exactly as v5 marks its own.
        expect(tiles[0]?.find('[data-slot="stat-chart"] canvas').attributes("aria-hidden")).toBe("true");

        // The third tile carries neither, so the optional chrome is genuinely
        // omitted rather than rendered empty.
        expect(tiles[2]?.find('[data-slot="stat-description"]').exists()).toBe(false);
        expect(tiles[2]?.find('[data-slot="stat-chart"]').exists()).toBe(false);
        expect(tiles[2]?.find('[data-slot="stat-value"]').element.tagName).toBe("P");
    },

    // ADR-0059 D6. The canvas carries the SHORT description and the disclosure
    // carries the LONG one. The table is asserted rather than the canvas
    // because a canvas has no assertable content at all, which is the same
    // reason it is there for a reader.
    "nodes/chart.json": () => {
        const node = loadFixture<OrielNode>("nodes/chart.json");

        // Mounted INSIDE a region, because that is the only place a polling
        // widget is legal: the server refuses one anywhere else (ADR-0059 D2),
        // so rendering it outside would be pinning a shape that cannot reach a
        // browser. The unmount at the end is what stops its timer, which is the
        // same disposal path the mutation check points at.
        const wrapper = mount(OrielNodeRenderer, {
            props: { node },
            global: { provide: { [orielRegionNameKey as symbol]: "live" } },
        });

        expect(wrapper.find('[data-slot="chart-heading"]').text()).toBe("Projects created");

        const canvas = wrapper.find("canvas");
        expect(canvas.attributes("role")).toBe("img");
        expect(canvas.attributes("aria-label")).toBe("Projects created. The last six months.");

        // Every number on the wire reaches the DOM, in the same order.
        const rows = wrapper.findAll('[data-slot="chart-table"] tbody tr');
        expect(rows).toHaveLength(6);
        expect(rows[0]?.text()).toContain("March");
        expect(rows.map((row) => row.findAll("td")[0]?.text())).toEqual(["4", "9", "7", "12", "11", "15"]);
        expect(rows.map((row) => row.findAll("td")[1]?.text())).toEqual(["1", "2", "2", "3", "5", "4"]);

        const heads = wrapper.findAll('[data-slot="chart-table"] thead th');
        expect(heads.map((head) => head.text())).toEqual(["Label", "Created", "Archived"]);

        expect(activeOrielPolls()).toEqual({ live: 30000 });
        wrapper.unmount();
        expect(activeOrielPolls()).toEqual({});
    },

    // ADR-0103: the same withheld section inside a page form. The form holds
    // its submit and asks for the section, rather than posting without it.
    "nodes/form-withheld-section.json": async () => {
        const node = loadFixture<OrielNode>("nodes/form-withheld-section.json");
        const registry = recordingDeferredRegistry();
        const wrapper = mount(OrielNodeRenderer, {
            props: { node },
            attachTo: document.body,
            global: { provide: { [orielDeferredKey as symbol]: registry, [orielEnvelopePropKey as symbol]: "envelope" } },
        });

        expect(wrapper.find('form [data-slot="card-title"]').text()).toContain("Budget");
        expect(wrapper.find("form [data-oriel-withheld]").attributes("role")).toBe("status");
        expect(currentStubForm().data()).toEqual({ name: "" });

        await wrapper.find("form").trigger("submit");

        expect(currentStubForm().submitted).toHaveLength(0);
        expect(registry.asked).toContainEqual(["budget", ["envelope"], false]);
        wrapper.unmount();
    },

    // ADR-0104: a section bound to a relation draws as any section; its field
    // is named under the relation, which is the form's key for it.
    "nodes/section-relationship.json": () => {
        const node = loadFixture<OrielNode>("nodes/section-relationship.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });

        expect(wrapper.find('form [data-slot="card-title"]').text()).toContain("Team");
        expect(wrapper.findAll("label").map((label) => label.text().trim())).toEqual(["Name", "Team name"]);
        expect(currentStubForm().data()).toEqual({ name: "", "team.name": "" });
        wrapper.unmount();
    },

    // ADR-0099: a withheld section keeps its header and slots and draws the
    // region skeleton, announced, where its content will land.
    "nodes/section-withheld.json": () => {
        const node = loadFixture<OrielNode>("nodes/section-withheld.json");
        const registry = recordingDeferredRegistry();
        const wrapper = mount(OrielNodeRenderer, {
            props: { node },
            global: { provide: { [orielDeferredKey as symbol]: registry, [orielEnvelopePropKey as symbol]: "envelope" } },
        });

        expect(wrapper.find('[data-slot="card-title"]').text()).toContain("Activity");
        expect(wrapper.find('[data-slot="card-description"]').text()).toBe("The last thirty days");
        expect(wrapper.text()).toContain("Export");

        const placeholder = wrapper.find("[data-oriel-withheld]");
        expect(placeholder.attributes("role")).toBe("status");
        expect(placeholder.attributes("aria-busy")).toBe("true");
        expect(placeholder.find(".sr-only").text()).toBe("Loading…");
        expect(wrapper.text()).not.toContain("Arrives with the follow-up");
    },

    "nodes/section.json": () => {
        const node = loadFixture<OrielNode>("nodes/section.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const trigger = wrapper.find('[data-slot="card-title"] h2 button');
        expect(trigger.text()).toContain("Rate limiting");
        expect(trigger.attributes("aria-expanded")).toBe("false");
        expect(wrapper.find('[data-slot="card-description"]').text()).toBe(
            "Prevent abuse by limiting the number of requests per period",
        );

        // collapsed: the content stays in the DOM but is hidden.
        const content = wrapper.find('[data-slot="card-content"]');
        expect(content.exists()).toBe(true);
        expect((content.element as HTMLElement).style.display).toBe("none");
    },

    "nodes/icon-prime.json": () => {
        const node = loadFixture<OrielNode>("nodes/icon-prime.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // A bare icon is the only content there is, so it is NAMED rather than
        // hidden — the opposite of every icon that sits beside words.
        const icon = wrapper.find("svg");
        expect(icon.attributes("role")).toBe("img");
        expect(icon.attributes("aria-label")).toBe("Information");
        expect(icon.attributes("aria-hidden")).toBeUndefined();
        expect(icon.classes()).toContain("size-5");
        expect(icon.classes()).toContain("text-info");
    },

    "nodes/image-prime.json": () => {
        const node = loadFixture<OrielNode>("nodes/image-prime.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const image = wrapper.find("img");
        expect(image.attributes("alt")).toBe("A scanned receipt");
        expect(image.attributes("src")).toBe("/img/receipt.png");
        // A CSS length on a style, not one of three size tokens.
        expect(image.attributes("style")).toContain("width: 64px");
        expect(image.attributes("style")).toContain("height: 64px");
        expect(wrapper.find("[data-oriel-image]").classes()).toContain("justify-center");
    },

    "nodes/unordered-list.json": () => {
        const node = loadFixture<OrielNode>("nodes/unordered-list.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The list semantics are the point: real <ul> and <li>, so a reader is
        // told how many items there are.
        const list = wrapper.find("ul");
        expect(list.exists()).toBe(true);
        expect(list.findAll("li")).toHaveLength(2);
        expect(list.classes()).toContain("list-disc");
        expect(list.classes()).toContain("text-sm");
        // v5's own default, and its own mechanism: CSS multi-column from the
        // sm breakpoint up, which flows column-major without a row count.
        expect(list.classes()).toContain("sm:columns-2");
    },

    "nodes/text-tuners.json": () => {
        const node = loadFixture<OrielNode>("nodes/text-tuners.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // Copyable makes it a real button rather than a span with a handler.
        const trigger = wrapper.find("button");
        expect(trigger.exists()).toBe(true);
        expect(trigger.classes()).toEqual(
            expect.arrayContaining(["text-destructive", "font-bold", "text-lg", "font-mono"]),
        );

        // The icon is decorative and sits after the words, per iconPosition.
        const icon = trigger.find("svg");
        expect(icon.attributes("aria-hidden")).toBe("true");
        expect(icon.classes()).toContain("size-3.5");
        expect(trigger.element.lastElementChild).toBe(icon.element);
    },

    "nodes/empty-state.json": () => {
        const node = loadFixture<OrielNode>("nodes/empty-state.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find("h2").text()).toBe("No invoices yet");
        expect(wrapper.find("[data-oriel-empty-state-footer]").text()).toContain("Create an invoice");

        // The icon rides the shared container chrome, in v5's tinted disc.
        const disc = wrapper.find("[data-oriel-empty-state-icon]");
        expect(disc.classes()).toContain("rounded-full");
        expect(disc.find("svg").attributes("aria-hidden")).toBe("true");
        expect(disc.find("svg").classes()).toContain("text-info");

        // Not compact: the block is centred and the icon sits above the text.
        const content = wrapper.find("[data-oriel-empty-state] > div");
        expect(content.classes()).toContain("text-center");
        expect(content.classes()).not.toContain("text-start");
    },

    "nodes/empty-state-compact.json": () => {
        const node = loadFixture<OrielNode>("nodes/empty-state-compact.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // compact turns the block on its side rather than tightening it.
        const content = wrapper.find("[data-oriel-empty-state] > div");
        expect(content.classes()).toContain("text-start");
        expect(content.classes()).not.toContain("text-center");

        // contained(false) drops the surface, as it does on a section.
        const card = wrapper.find('[data-slot="card"]');
        expect(card.classes()).toContain("bg-transparent");
        expect(card.classes()).not.toContain("bg-card");
    },

    "nodes/callout.json": () => {
        const node = loadFixture<OrielNode>("nodes/callout.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // A callout is static page content, so it is a note rather than the
        // vendored alert's live region.
        const alert = wrapper.find('[data-slot="alert"]');
        expect(alert.attributes("role")).toBe("note");
        expect(alert.classes()).toContain("bg-warning/10");

        // The colour and the icon carry the status for a sighted reader; the
        // visually hidden prefix is the whole of what anyone else gets.
        const title = wrapper.find('[data-slot="alert-title"]');
        expect(title.find(".sr-only").text()).toBe("Warning");
        expect(title.text()).toContain("Check the delivery window");

        expect(wrapper.find('[data-slot="alert-description"]').text()).toContain(
            "This order ships outside the usual window.",
        );

        const icon = wrapper.find('[data-slot="alert"] svg');
        expect(icon.attributes("aria-hidden")).toBe("true");
        expect(icon.classes()).toContain("text-warning");
    },

    "nodes/callout-regions.json": () => {
        const node = loadFixture<OrielNode>("nodes/callout-regions.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find("[data-oriel-callout-footer]").text()).toContain("Reschedule");

        // controls ride the vendored alert's own corner slot.
        const controls = wrapper.find("[data-oriel-callout-controls]");
        expect(controls.attributes("data-slot")).toBe("alert-action");
        expect(controls.text()).toContain("Dismiss");
    },

    "nodes/callout-custom-status.json": () => {
        const node = loadFixture<OrielNode>("nodes/callout-custom-status.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // A status outside v5's four still renders. It resolves no default
        // icon and no announcement, and its colour is unknown to the surface
        // map, so the untinted alert is what is left.
        const alert = wrapper.find('[data-slot="alert"]');
        expect(alert.exists()).toBe(true);
        expect(alert.find("svg").exists()).toBe(false);
        expect(alert.find(".sr-only").exists()).toBe(false);
        expect(alert.text()).toContain("Check the delivery window");

        // The tolerant runtime says so out loud in development rather than
        // failing, which is the same contract an unknown badge colour has.
        expect(consoleSpies.warn).toHaveBeenCalledWith(
            '[oriel] Unsupported callout color "error"; using the default surface.',
        );
        consoleSpies.warn.mockClear();
    },

    "nodes/section-chrome.json": () => {
        const node = loadFixture<OrielNode>("nodes/section-chrome.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // compact is the vendored card's own size, not a second padding scale.
        const card = wrapper.find('[data-slot="card"]');
        expect(card.attributes("data-size")).toBe("sm");
        expect(card.classes()).toContain("bg-muted/40");
        expect(card.classes()).toContain("rounded-lg");
        // secondary REPLACES the card's own fill rather than layering over it:
        // the class merge resolves the background conflict in the override's
        // favour, which is what makes the muted surface actually show.
        expect(card.classes()).not.toContain("bg-card");

        // The header icon is decorative and sized from the wire.
        const icon = wrapper.find('[data-slot="card-header"] svg[aria-hidden="true"]');
        expect(icon.exists()).toBe(true);
        expect(icon.classes()).toContain("text-info");
        expect(icon.classes()).toContain("size-5");

        // after-header carries the action beside the heading, not below it.
        const afterHeader = wrapper.find("[data-oriel-section-after-header]");
        expect(afterHeader.exists()).toBe(true);
        expect(afterHeader.text()).toContain("Edit");

        // divided drops the gap and rules between the items instead.
        const grid = wrapper.find('[data-slot="card-content"] > div');
        expect(grid.classes()).toContain("divide-y");
        expect(grid.classes()).toContain("gap-0");
        expect(grid.classes()).not.toContain("gap-4");
    },

    "nodes/section-uncontained.json": () => {
        const node = loadFixture<OrielNode>("nodes/section-uncontained.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const card = wrapper.find('[data-slot="card"]');
        expect(card.classes()).toContain("bg-transparent");
        expect(card.classes()).not.toContain("bg-card");
        expect(card.classes()).toContain("ring-0");

        // The inline padding goes with the surface, so the heading lines up with
        // whatever sits above the section on the page.
        expect(wrapper.find('[data-slot="card-header"]').classes()).toContain("px-0");
        expect(wrapper.find('[data-slot="card-content"]').classes()).toContain("px-0");
    },

    "nodes/wizard.json": () => {
        const node = loadFixture<OrielNode>("nodes/wizard.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const stepButtons = wrapper.findAll("[data-oriel-wizard-step]");
        expect(stepButtons).toHaveLength(3);
        expect(wrapper.find('[data-slot="wizard-steps"]').attributes("aria-label")).toBe("Create a project");

        // startOnStep: 2 is the second step, 1-indexed, and it is the only one
        // carrying aria-current.
        expect(stepButtons[1]?.attributes("aria-current")).toBe("step");
        expect(stepButtons[0]?.attributes("aria-current")).toBeUndefined();

        // Every panel stays mounted, concealed rather than unmounted, so a field
        // on step three is in the DOM while step two is showing.
        expect(wrapper.findAll("[data-oriel-wizard-panel]")).toHaveLength(3);
        expect(wrapper.find('[data-oriel-wizard-panel="review"]').text()).toContain("Everything looks right");

        // The customised next label, and the form's submit delegated to the
        // wizard: not the last step, so no submit is drawn yet.
        expect(wrapper.find('[data-slot="wizard-next"]').text()).toBe("Continue");
        expect(wrapper.find('[data-slot="wizard-submit"]').exists()).toBe(false);
        expect(wrapper.find('form button[type="submit"]').exists()).toBe(false);
    },

    "nodes/wizard-stepper.json": () => {
        const node = loadFixture<OrielNode>("nodes/wizard-stepper.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // Outside a form: a stepper. Every marker is reachable because the wizard
        // is skippable, and there is no submit because there is no form to submit.
        const stepButtons = wrapper.findAll("[data-oriel-wizard-step]");
        expect(stepButtons).toHaveLength(2);
        expect(stepButtons[1]?.attributes("disabled")).toBeUndefined();
        expect(wrapper.find('[data-slot="wizard-submit"]').exists()).toBe(false);
        expect(wrapper.text()).toContain("Send an invitation from the members page.");
    },

    "nodes/wizard-hidden-header.json": () => {
        const node = loadFixture<OrielNode>("nodes/wizard-hidden-header.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // ADR-0090: the strip is gone and every panel names itself instead, which
        // is the half a presence check would miss.
        expect(wrapper.find('[data-slot="wizard-steps"]').exists()).toBe(false);
        const panel = wrapper.get('[data-oriel-wizard-panel="upload"]');
        expect(panel.attributes("aria-labelledby")).toBeUndefined();
        expect(panel.attributes("aria-label")).toBe("Upload");
        expect(wrapper.text()).toContain("Choose the file to read.");
    },

    "nodes/table-editable-boolean-pair.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-editable-boolean-pair.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // ADR-0094: the two boolean cells side by side, announcing DIFFERENT
        // roles off the same cell shape, and each posting a native input
        // because a name reached it.
        const checkbox = wrapper.get('[data-slot="table-edit-checkbox"]');
        const toggle = wrapper.get('[data-slot="table-edit-toggle"]');

        expect(checkbox.attributes("role")).toBe("checkbox");
        expect(toggle.attributes("role")).toBe("switch");
        expect(wrapper.findAll('input[type="checkbox"][name="done"]')).toHaveLength(1);
        expect(wrapper.findAll('input[type="checkbox"][name="archived"]')).toHaveLength(1);
    },

    "nodes/table-filters-chrome.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-filters-chrome.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // ADR-0094: the two replaced words arrive through translations rather
        // than through keys of their own, the icon rides its own key because it
        // has no string home, and the chip row is gone.
        expect(wrapper.get('[data-slot="table-filters-trigger"]').attributes("aria-label")).toBe("Narrow this down");
        expect(node.props?.filtersTriggerIcon).toBe("funnel");
        expect(wrapper.findAll('[data-slot="table-filter-chip"]')).toHaveLength(0);
    },

    "nodes/builder-block-headings.json": () => {
        const node = loadFixture<OrielNode>("nodes/builder-block-headings.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // ADR-0094: the header row survives with both flags off; only the words
        // leave. The picker and the add control are the control that the field
        // is otherwise intact.
        expect(node.props?.blockLabels).toBe(false);
        expect(node.props?.blockNumbers).toBe(false);
        expect(wrapper.find('[data-slot="oriel-builder-item-label"]').exists()).toBe(false);
        expect(wrapper.text()).toContain("Add block");
    },

    "nodes/wizard-hidden-label.json": () => {
        const node = loadFixture<OrielNode>("nodes/wizard-hidden-label.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // ADR-0094: the strip is still there and so is the word — as the
        // button's accessible name rather than as a visible label. The
        // unflagged sibling is the control.
        const hidden = wrapper.get('[data-oriel-wizard-step="upload"]');
        expect(hidden.get("span.sr-only").text()).toBe("Upload");
        expect(wrapper.get('[data-oriel-wizard-panel="upload"]').attributes("aria-labelledby")).toBe(hidden.attributes("id"));
        expect(wrapper.get('[data-oriel-wizard-step="map-the-columns"]').find("span.sr-only").text()).not.toBe("Map the columns");
    },

    "nodes/morph-to-select-toggle-buttons.json": () => {
        const node = loadFixture<OrielNode>("nodes/morph-to-select-toggle-buttons.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // ADR-0094: only the TYPE half changes drawing. The fieldset and the
        // key select are the same two nodes the plain morph fixture pins.
        const fieldset = node.children?.[0];
        expect(fieldset?.type).toBe("fieldset");
        expect(fieldset?.children?.[0]?.type).toBe("toggle-buttons");
        expect(fieldset?.children?.[0]?.props?.inline).toBe(true);
        expect(fieldset?.children?.[1]?.type).toBe("select");
        expect(wrapper.findAll('[role="radiogroup"]')).toHaveLength(1);
    },

    "nodes/action-steps.json": () => {
        const node = loadFixture<OrielNode>("nodes/action-steps.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The trigger only, until it is clicked: the wizard lives in the modal.
        expect(wrapper.text()).toContain("Start the setup");
        expect(wrapper.find("[data-oriel-wizard-step]").exists()).toBe(false);
    },

    "nodes/tags-breadth.json": () => {
        const node = loadFixture<OrielNode>("nodes/tags-breadth.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // No tags in the value, so what renders is the empty field. What this
        // pins is that all five props survived the wire; the behaviour they
        // drive is asserted in tags-breadth.test.ts.
        expect(wrapper.find('[data-slot="field"]').exists()).toBe(true);
        expect(node.props?.splitKeys).toEqual([",", " "]);
        expect(node.props?.tagPrefix).toBe("#");
        expect(node.props?.tagSuffix).toBe("!");
        expect(node.props?.color).toBe("success");
        expect(node.props?.reorderable).toBe(true);
    },

    "nodes/calendar-tuners.json": () => {
        const node = loadFixture<OrielNode>("nodes/calendar-tuners.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The calendar lives behind the trigger, so what this pins is that every
        // tuner survived the wire in the shape the renderer derives from. The
        // derivations themselves are asserted in calendar-tuners.test.ts.
        expect(wrapper.get("button").attributes("aria-label")).toBe("Starts on");
        expect(node.props?.firstDayOfWeek).toBe(7);
        expect(node.props?.locale).toBe("de-DE");
        expect(node.props?.disabledDates).toEqual(["2026-03-05", "2026-03-06"]);
        expect(node.props?.defaultFocusedDate).toBe("2026-03-04");
        expect(node.props?.closeOnDateSelection).toBe(true);
    },

    "nodes/wizard-labels.json": () => {
        const node = loadFixture<OrielNode>("nodes/wizard-labels.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The trigger only, as with action-steps: the wizard lives in the modal,
        // and the two words this fixture exists for are only reachable there.
        // What it pins HERE is that the node validates and the props survive the
        // wire, which is what a fixture is for.
        expect(wrapper.text()).toContain("Set up a project");

        const wizard = node.children?.[0];
        expect(wizard?.props?.submitLabel).toBe("Create it");
        expect(wizard?.props?.cancelLabel).toBe("Not now");
        // The modal's own word is still on the wire beside the wizard's, which
        // is what makes the precedence in wizard.test.ts a real contest rather
        // than a fallback that never fires.
        expect((node.props?.modal as { submitLabel?: string } | undefined)?.submitLabel).toBe("Finish setup");
    },

    "nodes/tabs.json": () => {
        const node = loadFixture<OrielNode>("nodes/tabs.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const triggers = wrapper.findAll('[role="tab"]');
        expect(triggers).toHaveLength(3);
        expect(wrapper.find('[role="tablist"]').attributes("aria-label")).toBe("Account settings");

        // activeTab: 2 is the second tab, 1-indexed.
        expect(triggers[1]?.attributes("aria-selected")).toBe("true");
        expect(triggers[1]?.text()).toContain("3");

        // contained: false drops the bordered surface.
        expect(wrapper.find('[data-slot="tabs"]').classes()).not.toContain("border");

        // Every panel stays mounted, so the toggle inside the second tab and the
        // text inside the third both render.
        expect(wrapper.findAll('[role="tabpanel"]')).toHaveLength(3);
        expect(wrapper.text()).toContain("Deleting your account cannot be undone.");

    },

    "nodes/flex.json": () => {
        const node = loadFixture<OrielNode>("nodes/flex.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const row = wrapper.find(".flex");
        expect(row.classes()).toEqual(
            expect.arrayContaining(["flex", "gap-4", "flex-col", "md:flex-row", "justify-between", "items-center"]),
        );

        const items = row.element.children;
        expect(items).toHaveLength(2);
        expect(items[0]?.className.split(" ")).toEqual(["w-full", "flex-1"]);
        // grow: false drops the growth classes; columnOrder rides the same wrapper.
        expect(items[1]?.className.split(" ")).toEqual(["lg:order-first"]);
        expect(wrapper.text()).toContain("Pro");
    },

    "nodes/fieldset.json": () => {
        const node = loadFixture<OrielNode>("nodes/fieldset.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const fieldset = wrapper.find("fieldset");
        expect(fieldset.exists()).toBe(true);
        expect(fieldset.find("legend").text()).toBe("Address");

        const grid = fieldset.find(".grid");
        expect(grid.classes()).toEqual(
            expect.arrayContaining(["grid-cols-1", "lg:grid-cols-3"]),
        );
        expect(grid.element.children[0]?.className.split(" ")).toEqual(["col-span-1", "lg:col-span-2"]);
    },

    // ADR-0036 E4: the view page as ViewRecord composes it. The columnSpan on
    // the second entry is the E1 claim under test: an entry is an ordinary
    // Component, so the grid context spans it with no entry-aware code at all.
    "pages/view-record.json": () => {
        const envelope = loadFixture<OrielEnvelope>("pages/view-record.json");
        const wrapper = mount(OrielRenderer, { props: { envelope } });

        expect(wrapper.find("h1").text()).toBe("View project");
        expect(wrapper.find("[data-slot='infolist']").exists()).toBe(true);

        // ADR-0100 D1: the Edit action sits in the header row beside the
        // heading, a flex that stacks below sm, inside its own grow(false) item.
        const header = wrapper.get("h1").element.closest("[data-slot='flex']")!;
        const edit = [...header.querySelectorAll("a, button")].find((control) => control.textContent?.trim() === "Edit");
        const actionsItem = edit?.closest("[data-slot='flex']")?.parentElement;

        expect(header.className).toContain("flex-col sm:flex-row");
        expect(edit).toBeDefined();
        expect(actionsItem?.parentElement).toBe(header);
        expect(actionsItem?.className).not.toContain("flex-1");
        expect(wrapper.text()).toContain("Wire protocol v2");

        const spanned = wrapper
            .findAll(".grid > div")
            .find((d) => d.text().includes("Active"));
        expect(spanned!.classes()).toContain("col-span-full");
    },

    "pages/layout.json": () => {
        const envelope = loadFixture<OrielEnvelope>("pages/layout.json");
        const wrapper = mount(OrielRenderer, { props: { envelope } });

        const section = wrapper.find('[data-slot="card"]');
        expect(section.find("h2").text()).toBe("Layout demo");

        // The grid inside the section content defaults to the two-column
        // lg-up shorthand.
        const grid = section.find('[data-slot="card-content"]').find(".grid .grid");
        expect(grid.classes()).toEqual(
            expect.arrayContaining(["grid-cols-1", "lg:grid-cols-2"]),
        );

        const fieldsetItem = grid.find("fieldset").element.parentElement;
        expect(fieldsetItem?.className.split(" ")).toEqual(["col-span-full"]);
        expect(grid.find("fieldset legend").text()).toBe("Address");
    },

    "pages/tabbed-form.json": () => {
        const envelope = loadFixture<OrielEnvelope>("pages/tabbed-form.json");
        const wrapper = mount(OrielRenderer, { props: { envelope } });

        // The section's two named regions render alongside its content.
        expect(wrapper.find("[data-oriel-section-aside]").text()).toContain("next time this member signs in");
        expect(wrapper.find("[data-oriel-section-footer]").text()).toContain("Last edited by Ada Lovelace.");

        const triggers = wrapper.findAll('[role="tab"]');
        expect(triggers).toHaveLength(2);
        expect(triggers[0]?.attributes("aria-selected")).toBe("true");

        // The grid inside the first tab carries span, order, and start on its
        // item wrappers, which is the whole point of the wrapper div.
        // The tab panel is itself a grid context, so the fixture's own grid is
        // the nested one.
        const items = wrapper.find('[role="tabpanel"] .grid .grid').element.children;
        expect(items[0]?.className.split(" ")).toEqual(["col-span-1", "md:col-span-6", "md:order-2"]);
        expect(items[1]?.className.split(" ")).toEqual(["col-span-1", "md:col-span-6", "md:order-1"]);
        expect(items[2]?.className.split(" ")).toEqual(["col-span-1", "md:col-span-4", "md:col-start-9"]);

        // The flex row lives in the second tab, which stays mounted. Scoped to
        // that panel because the section's aside wrapper is also a flex row.
        const row = wrapper.find('[data-oriel-tab-panel="access"] .flex');
        expect(row.classes()).toEqual(expect.arrayContaining(["flex-col", "lg:flex-row"]));
    },

    "pages/basic-page.json": () => {
        const envelope = loadFixture<OrielEnvelope>("pages/basic-page.json");
        const wrapper = mount(OrielRenderer, { props: { envelope } });

        const stack = wrapper.element as HTMLElement;
        expect(stack.style.gap).toBe("1.5rem");

        const card = wrapper.find('[data-slot="card"]');
        expect(card.exists()).toBe(true);
        expect(card.classes()).toContain("bg-card");

        const header = wrapper.find('[data-slot="card-header"]');
        expect(header.exists()).toBe(true);
        expect(header.find("h2").text()).toBe("Oriel link check");

        const content = wrapper.find('[data-slot="card-content"]');
        expect(content.find(".grid").classes()).toEqual(
            expect.arrayContaining(["grid", "gap-4", "grid-cols-1"]),
        );
        expect(content.text()).toContain("Core (oriel/oriel): dev-main");
        expect(content.text()).toContain("Renderer (@oriel/vue3): 0.0.0");

        const badge = wrapper.find('[data-slot="badge"]');
        expect(badge.exists()).toBe(true);
        expect(badge.text()).toBe("Rendered by @oriel/vue3");

        const vnodeKeys = wrapper
            .findAllComponents(OrielNodeRenderer)
            .map((child) => child.vm.$.vnode.key)
            .filter((key) => key != null);
        expect(vnodeKeys).toContain("core-version");
        expect(vnodeKeys).toContain("renderer-version");
    },

    "nodes/text-color.json": () => {
        const node = loadFixture<OrielNode>("nodes/text-color.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const span = wrapper.find("span");
        expect(span.exists()).toBe(true);
        expect(span.text()).toBe("Last updated just now");
        expect(span.classes()).toContain("text-muted-foreground");
    },

    "nodes/text-input.json": () => {
        const node = loadFixture<OrielNode>("nodes/text-input.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const input = wrapper.find('[data-slot="input"]');
        expect(input.exists()).toBe(true);
        expect(input.attributes("placeholder")).toBe("you@example.com");

        const label = wrapper.find('[data-slot="field-label"]');
        expect(label.text()).toContain("Email address");
        expect(label.text()).toContain("*");
        expect(wrapper.find('[data-slot="field-description"]').text()).toBe("We never share your email.");

        // Positive control for the affix suppression below (doctrine: a
        // suppression assertion needs a positive control): this fixture carries
        // no affix props at all, so OrielAffixes must render the input bare, with
        // no wrapper element, rather than an empty one.
        expect(wrapper.find('[data-slot="affixes"]').exists()).toBe(false);
    },

    // ADR-0081: the hint family and the extra-content positions on one field.
    // Both channels are asserted here because the point of the fixture is that
    // they are DIFFERENT: the hint travels as props (Oriel has no Icon node for
    // v5's preset to compose) while the positions are named slots carrying whole
    // nodes, and a rendering test naming only one would let the other drift.
    "nodes/field-extra-content.json": () => {
        const node = loadFixture<OrielNode>("nodes/field-extra-content.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The hint row, at the trailing edge of the label row.
        const hint = wrapper.find('[data-slot="field-hint"]');
        expect(hint.exists()).toBe(true);
        expect(hint.text()).toContain("Optional");

        // The icon's accessible name is the tooltip, carried by a visually
        // hidden span rather than left on the aria-hidden glyph (ADR-0081 D2,
        // which is v5's own reasoning ported rather than invented).
        const hintIcon = wrapper.find('[data-slot="field-hint-icon"]');
        expect(hintIcon.exists()).toBe(true);
        expect(hintIcon.find("svg").attributes("aria-hidden")).toBe("true");
        expect(hintIcon.find(".sr-only").text()).toBe("We use this on invoices only.");

        // Three of the ten positions, each carrying a whole node.
        expect(wrapper.text()).toContain("Billing");
        expect(wrapper.text()).toContain("EU only");
        expect(wrapper.text()).toContain("Format: two letters followed by up to twelve digits.");

        // The accessibility fix the frame exists to make: the control is
        // associated with its helper text, which no field adapter did before.
        const input = wrapper.find('[data-slot="input"]');
        const describedBy = input.attributes("aria-describedby");
        expect(describedBy).toBeTruthy();
        expect(wrapper.find(`#${describedBy}`).text()).toBe("Leave blank if you are not VAT registered.");
    },

    // ADR-0060: the six shared affix props (prefix/suffix text and icon, plus
    // icon color), wired through the one OrielAffixes child every affixable
    // surface shares rather than reimplemented per adapter.
    "nodes/text-input-affixes.json": () => {
        const node = loadFixture<OrielNode>("nodes/text-input-affixes.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="affix-prefix"]').text()).toBe("$");
        expect(wrapper.find('[data-slot="affix-suffix"]').text()).toBe("USD");

        const prefixIcon = wrapper.find('[data-slot="affix-prefix-icon"]');
        expect(prefixIcon.exists()).toBe(true);
        expect(prefixIcon.attributes("aria-hidden")).toBe("true");

        const input = wrapper.find('[data-slot="input"]');
        expect(input.attributes("maxlength")).toBe("12");
        expect(input.attributes("minlength")).toBe("2");
        expect(input.attributes("inputmode")).toBe("decimal");
        expect(input.attributes("step")).toBe("0.01");
    },

    "nodes/textarea.json": () => {
        const node = loadFixture<OrielNode>("nodes/textarea.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const textarea = wrapper.find('[data-slot="textarea"]');
        expect(textarea.exists()).toBe(true);
        expect(textarea.attributes("rows")).toBe("6");
        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Message");
    },

    // autosize grows the box with its content via CSS `field-sizing`, never a
    // ResizeObserver or a JS height calculation, so what a DOM test can assert
    // is that the class is actually resolved and reaches the element, plus the
    // maxlength attribute riding alongside it.
    "nodes/textarea-autosize.json": () => {
        const node = loadFixture<OrielNode>("nodes/textarea-autosize.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const textarea = wrapper.find('[data-slot="textarea"]');
        expect(textarea.exists()).toBe(true);
        expect(textarea.classes()).toContain("field-sizing-content");
        expect(textarea.classes()).toContain("resize-none");
        expect(textarea.attributes("maxlength")).toBe("500");
    },

    // ADR-0105. Unlike the two editors below, noUiSlider does draw under
    // happy-dom once `CSS.supports` exists, so these assert the real handles:
    // their role, their names and their values, each against the wire.
    "nodes/slider.json": async () => {
        supportCssSupports();
        const node = loadFixture<OrielNode>("nodes/slider.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });

        await vi.waitFor(() => expect(wrapper.find('[role="slider"]').exists()).toBe(true));

        const label = wrapper.find('[data-slot="field-label"]');
        const handle = wrapper.find('[role="slider"]');

        expect(label.text()).toContain("Rating");
        expect(label.attributes("for")).toBeUndefined();
        expect(wrapper.find(".oriel-slider").attributes("aria-labelledby")).toBe(label.attributes("id"));
        expect(handle.attributes("aria-labelledby")).toBe(label.attributes("id"));
        // Unset, the seed is the minimum: v5's 0 to 100 range.
        expect(handle.attributes("aria-valuenow")).toBe("0.0");
        expect(wrapper.findAll('[role="slider"]')).toHaveLength(1);

        wrapper.unmount();
    },

    "nodes/slider-range.json": async () => {
        supportCssSupports();
        const node = loadFixture<OrielNode>("nodes/slider-range.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });

        await vi.waitFor(() => expect(wrapper.findAll('[role="slider"]')).toHaveLength(2));

        const labelId = wrapper.find('[data-slot="field-label"]').attributes("id");
        const handles = wrapper.findAll('[role="slider"]');

        // One name per handle, the field's label and its position (D3).
        handles.forEach((handle, index) => {
            const [label, position] = handle.attributes("aria-labelledby")!.split(" ");

            expect(label).toBe(labelId);
            expect(wrapper.find(`[id="${position}"]`).text()).toBe(`${index + 1} of 2`);
        });

        expect(handles.map((handle) => handle.attributes("aria-valuenow"))).toEqual(["200.0", "700.0"]);
        // fillTrack [false, true, false]: one filled segment, between the handles.
        expect(wrapper.findAll(".noUi-connect")).toHaveLength(1);
        expect(wrapper.findAll(".noUi-tooltip").map((tooltip) => tooltip.text())).toEqual(["200", "700"]);
        expect(wrapper.findAll(".noUi-value").map((value) => value.text())).toEqual(["0", "250", "500", "750", "1000"]);

        wrapper.unmount();
    },

    // ADR-0056. EasyMDE is a dynamic import that never resolves under happy-dom
    // here, so what these two assert is everything AROUND the editing surface:
    // the toolbar Oriel owns, its ARIA contract, and the chrome the server
    // localized. The editor itself is exercised at the browser layer, which is
    // the only place a real CodeMirror instance exists.
    "nodes/markdown-editor.json": () => {
        const node = loadFixture<OrielNode>("nodes/markdown-editor.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Description");

        const toolbar = wrapper.find('[role="toolbar"]');
        expect(toolbar.exists()).toBe(true);
        expect(toolbar.attributes("aria-label")).toBe("Formatting");

        // The default toolbar is not on the wire, so this also proves the adapter
        // reproduces v5's five groups rather than rendering nothing.
        const buttons = toolbar.findAll("button");
        expect(buttons.length).toBe(12);
        expect(buttons.map((button) => button.attributes("aria-label"))).toContain("Bold");

        // Icon-only controls, so every one of them carries a name.
        for (const button of buttons) {
            expect(button.attributes("aria-label")).toBeTruthy();
        }

        // Roving tabindex: exactly one button is reachable by Tab.
        expect(buttons.filter((button) => button.attributes("tabindex") === "0").length).toBe(1);

        // No preview endpoint on this fixture, so no write/preview switch.
        expect(wrapper.text()).not.toContain("Preview");
    },

    "nodes/markdown-editor-preview.json": () => {
        const node = loadFixture<OrielNode>("nodes/markdown-editor-preview.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The wire's grouped toolbar, rendered as declared: seven buttons.
        const buttons = wrapper.find('[role="toolbar"]').findAll("button");
        expect(buttons.length).toBe(7);
        expect(buttons.map((button) => button.attributes("aria-label"))).toContain("Attach a file");

        // A preview endpoint IS declared here, so the switch appears.
        expect(wrapper.text()).toContain("Preview");
        expect(wrapper.text()).toContain("Write");

        // The attachment input narrows the picker to the declared types.
        const input = wrapper.find('input[type="file"]');
        expect(input.exists()).toBe(true);
        expect(input.attributes("accept")).toBe("image/png,image/jpeg");
    },

    // ADR-0057. Tiptap is loaded through a dynamic import in onMounted and no
    // real ProseMirror instance exists under happy-dom, so what these assert is
    // everything AROUND the editing surface, exactly as the markdown pair above
    // does. The editor itself is exercised at the browser layer.
    "nodes/rich-editor.json": () => {
        const node = loadFixture<OrielNode>("nodes/rich-editor.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Body");

        const toolbar = wrapper.find('[role="toolbar"]');
        expect(toolbar.exists()).toBe(true);
        expect(toolbar.attributes("aria-label")).toBe("Formatting");

        // The default toolbar is not on the wire, so this also proves the adapter
        // reproduces v5's six groups rather than rendering nothing. Twenty
        // buttons: seven marks, two headings, three alignments, four blocks,
        // table, and undo/redo. No attachFiles, because no endpoint is declared.
        const buttons = toolbar.findAll("button");
        expect(buttons.length).toBe(19);
        expect(buttons.map((button) => button.attributes("aria-label"))).toContain("Superscript");
        expect(buttons.map((button) => button.attributes("aria-label"))).not.toContain("Attach a file");

        // Icon-only controls, so every one of them carries a name.
        for (const button of buttons) {
            expect(button.attributes("aria-label")).toBeTruthy();
        }

        // Roving tabindex: exactly one button is reachable by Tab.
        expect(buttons.filter((button) => button.attributes("tabindex") === "0").length).toBe(1);

        // The docked table toolbar exists only while the caret is inside a table,
        // so a freshly mounted editor draws exactly one toolbar rather than an
        // always-present row of controls that do nothing.
        expect(wrapper.findAll('[role="toolbar"]').length).toBe(1);
    },

    "nodes/rich-editor-attachments.json": () => {
        const node = loadFixture<OrielNode>("nodes/rich-editor-attachments.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The wire's grouped toolbar, rendered as declared: eight buttons.
        const buttons = wrapper.find('[role="toolbar"]').findAll("button");
        expect(buttons.length).toBe(8);
        expect(buttons.map((button) => button.attributes("aria-label"))).toContain("Attach a file");

        // The attachment input narrows the picker to the declared types.
        const input = wrapper.find('input[type="file"]');
        expect(input.exists()).toBe(true);
        expect(input.attributes("accept")).toBe("image/png,image/jpeg");
    },

    // ADR-0057 D5, the read side. The fixture's own record carried a <script>
    // that the SERVER already removed, so this asserts two different things at
    // once: that the adapter renders the markup as markup, and that what it was
    // handed is what survived sanitisation.
    "nodes/text-entry-html.json": () => {
        const node = loadFixture<OrielNode>("nodes/text-entry-html.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const prose = wrapper.find(".oriel-prose");
        expect(prose.exists()).toBe(true);

        // Rendered as elements rather than as escaped text.
        expect(prose.find("h2").exists()).toBe(true);
        expect(prose.find("strong").text()).toBe("early");

        // The alignment class survived the server's class filter and reached the DOM.
        expect(prose.find("h2").classes()).toContain("oriel-align-center");

        // And the payload did not.
        expect(prose.html()).not.toContain("<script");
        expect(prose.html()).not.toContain("alert(1)");
    },

    "nodes/checkbox.json": () => {
        const node = loadFixture<OrielNode>("nodes/checkbox.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const checkbox = wrapper.find('[data-slot="checkbox"]');
        expect(checkbox.exists()).toBe(true);
        expect(checkbox.attributes("aria-checked")).toBe("true");
        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Subscribe to the newsletter");
    },

    // inline: false is the vertical/default orientation (label above the
    // control), which the resolved data-orientation must actually show.
    "nodes/checkbox-inline.json": () => {
        const node = loadFixture<OrielNode>("nodes/checkbox-inline.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="field"]').attributes("data-orientation")).toBe("vertical");

        // Positive control: the wire omits `inline` at its TRUE default, and
        // Vue coerces an absent boolean prop to false rather than undefined
        // (the recorded trap this adapter has to guard against), so the SAME
        // node with `inline` stripped out entirely must still resolve to the
        // true default (horizontal) rather than silently inheriting the false
        // reading above. Absent and broken must stay distinguishable.
        const { inline: _inline, ...propsWithoutInline } = node.props ?? {};
        const nodeWithoutInline = { ...node, props: propsWithoutInline };
        const defaultWrapper = mount(OrielNodeRenderer, { props: { node: nodeWithoutInline } });
        expect(defaultWrapper.find('[data-slot="field"]').attributes("data-orientation")).toBe("horizontal");
    },

    "nodes/form.json": () => {
        const node = loadFixture<OrielNode>("nodes/form.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find("form").exists()).toBe(true);
        expect(wrapper.find('[data-slot="button"]').text()).toBe("Subscribe");
        expect(wrapper.find('[data-slot="input"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="checkbox"]').exists()).toBe(true);
    },

    // ADR-0048: a reactive form renders as an ordinary form, and the three live()
    // modifier shapes plus the re-evaluation endpoint are wire props the adapter
    // consumes rather than DOM the renderer paints. What this asserts is that they
    // are consumed and NOT leaked onto the element, because an undeclared wire prop
    // falling through to the DOM is the failure mode the adapters guard against.
    "nodes/form-reactive.json": () => {
        const node = loadFixture<OrielNode>("nodes/form-reactive.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });
        const form = wrapper.find("form");

        expect(form.exists()).toBe(true);

        // The conditional field is REVEALED in this fixture (its condition resolved
        // true against the seeded default), so it renders like any other field.
        expect(wrapper.findAll('[data-slot="input"]').length).toBe(3);
        expect(wrapper.text()).toContain("Company name");

        for (const leaked of ["reactive", "live", "liveonblur", "livedebounce"]) {
            expect(form.attributes(leaked)).toBeUndefined();
        }
    },

    // ADR-0068: a savable form renders as an ordinary form. The endpoint and both
    // trigger shapes are wire props the adapter CONSUMES, so what this asserts is
    // that they are consumed and not leaked onto the DOM, the same contract the
    // reactive fixture above pins. The action trigger is the one visible
    // difference: it draws a real button that carries no href, because the
    // endpoint belongs to the form rather than to the button.
    "nodes/form-save.json": () => {
        const node = loadFixture<OrielNode>("nodes/form-save.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });
        const form = wrapper.find("form");

        expect(form.exists()).toBe(true);
        expect(wrapper.find('[data-slot="switch"]').exists()).toBe(true);
        expect(wrapper.text()).toContain("Save access");
        expect(wrapper.find("a[href]").exists()).toBe(false);

        for (const leaked of ["save", "savesonchange", "savesonblur", "savesform"]) {
            expect(form.attributes(leaked)).toBeUndefined();
        }
    },

    "nodes/select.json": () => {
        const node = loadFixture<OrielNode>("nodes/select.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="select-trigger"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Country");
    },

    "nodes/select-multiple.json": () => {
        const node = loadFixture<OrielNode>("nodes/select-multiple.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // ADR-0031 D4: the chips combobox renders with the default's chip
        // labelled from the options and the remove aria interpolated.
        expect(wrapper.find("[data-oriel-select-combobox]").exists()).toBe(true);

        const chip = wrapper.find('[data-oriel-select-chip="editor"]');
        expect(chip.exists()).toBe(true);
        expect(chip.text()).toContain("Editor");
        expect(chip.find("button").attributes("aria-label")).toBe("Remove Editor");
    },

    "nodes/select-searchable.json": async () => {
        const node = loadFixture<OrielNode>("nodes/select-searchable.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // ADR-0031 D5: the prefilled value's label comes from selectedOptions
        // (the edit-value guarantee), rendered with zero fetches (reka applies
        // displayValue on the post-mount tick).
        await nextTick();

        expect(wrapper.find("[data-oriel-select-combobox]").exists()).toBe(true);
        expect((wrapper.find("input").element as HTMLInputElement).value).toBe("Amara Okafor");
    },

    "nodes/select-create-option.json": () => {
        const node = loadFixture<OrielNode>("nodes/select-create-option.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // ADR-0046: the affordance renders beside the combobox carrying the
        // wire's localized accessible name, and the create form itself stays in
        // its slot rather than rendering into the field.
        const create = wrapper.find("[data-oriel-select-create]");

        expect(create.exists()).toBe(true);
        expect(create.attributes("aria-label")).toBe("Create");
        expect(create.attributes("type")).toBe("button");
        expect(wrapper.find("[data-oriel-select-combobox]").exists()).toBe(true);
        expect(wrapper.find('[data-slot="input"]').exists()).toBe(false);
    },

    "nodes/code-entry.json": () => {
        const node = loadFixture<OrielNode>("nodes/code-entry.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // ADR-0053 D1: the highlighted markup arrives from the server and is
        // rendered as markup, which is what makes this the one adapter with a
        // v-html. So the assertions are about the markup being LIVE (a real <pre>
        // with token spans in the DOM, not escaped text) and about both themes
        // being present in one payload.
        const pre = wrapper.find("pre.phiki");

        expect(pre.exists()).toBe(true);
        expect(pre.findAll("span.token").length).toBeGreaterThan(0);
        expect(pre.attributes("style")).toContain("--phiki-dark-color");
        expect(pre.text()).toContain("echo 1;");
        // The copy affordance carries a real accessible name, and it copies the raw
        // code rather than the markup (asserted in the unit tests).
        expect(wrapper.find("[data-oriel-code-copy]").attributes("aria-label")).toBe("Copy Snippet");
    },

    "nodes/select-edit-option.json": () => {
        const node = loadFixture<OrielNode>("nodes/select-edit-option.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // ADR-0053 D2: both affordances render beside the control, each carrying
        // its own localized name, and NEITHER form renders into the field. The edit
        // one is present because the fixture's default selects an option; the
        // absent-selection case is a unit test rather than a fixture, since a
        // fixture cannot express "after the reader clears the value".
        const create = wrapper.find("[data-oriel-select-create]");
        const edit = wrapper.find("[data-oriel-select-edit]");

        expect(create.attributes("aria-label")).toBe("Create");
        expect(edit.exists()).toBe(true);
        expect(edit.attributes("aria-label")).toBe("Edit");
        expect(edit.attributes("type")).toBe("button");
        // One text input in the field's own markup would mean a form leaked out of
        // a slot; the plain listbox renders no input at all.
        expect(wrapper.findAll('[data-slot="input"]')).toHaveLength(0);
    },

    "nodes/toggle.json": () => {
        const node = loadFixture<OrielNode>("nodes/toggle.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const toggle = wrapper.find('[data-slot="switch"]');
        expect(toggle.exists()).toBe(true);
        expect(toggle.attributes("aria-checked")).toBe("true");
        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Enable notifications");
    },

    // The icons are decorative (the switch's own role/aria-checked already
    // announce the state), so each one must carry aria-hidden, and which one
    // shows must actually follow the model rather than being pinned to one.
    "nodes/toggle-icons.json": async () => {
        const node = loadFixture<OrielNode>("nodes/toggle-icons.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // No `default` on this wire, so the model starts false: the OFF icon
        // (circle-x) renders, and the ON icon does not.
        const offIcon = wrapper.findComponent(CircleX);
        expect(offIcon.exists()).toBe(true);
        expect(offIcon.attributes("aria-hidden")).toBe("true");
        expect(wrapper.findComponent(Check).exists()).toBe(false);

        await wrapper.find('[data-slot="switch"]').trigger("click");

        // Flipped true: the ON icon (check) swaps in and the OFF one is gone.
        const onIcon = wrapper.findComponent(Check);
        expect(onIcon.exists()).toBe(true);
        expect(onIcon.attributes("aria-hidden")).toBe("true");
        expect(wrapper.findComponent(CircleX).exists()).toBe(false);
    },

    "nodes/action.json": () => {
        const node = loadFixture<OrielNode>("nodes/action.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const button = wrapper.get('[data-slot="button"]');
        expect(button.text()).toContain("Send test notification");
        expect(button.classes()).toContain("bg-primary");
        expect(button.attributes("aria-haspopup")).toBeUndefined();
    },

    "nodes/action-confirm.json": () => {
        const node = loadFixture<OrielNode>("nodes/action-confirm.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const button = wrapper.get("button");
        expect(button.text()).toContain("Reset demo data");
        expect(button.attributes("class")).toContain("destructive");
        expect(button.attributes("aria-haspopup")).toBe("dialog");
    },

    // ADR-0085. Three fixtures, five landing points, and the action fixture
    // carries three of them at once so the assertion can show that the trigger,
    // the modal window and the modal overlay do NOT share one bag.
    "nodes/extra-attributes-action.json": () => {
        const node = loadFixture<OrielNode>("nodes/extra-attributes-action.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const trigger = wrapper.get("button");
        expect(trigger.attributes("data-testid")).toBe("archive-trigger");
        expect(trigger.attributes("data-analytics-id")).toBe("project.archive");
        // The window and overlay bags travel inside the modal chrome and only
        // reach the DOM once the dialog opens, which is asserted where the modal
        // is driven; here the point is that neither leaked onto the trigger.
        expect(trigger.attributes("data-demo-bag")).toBeUndefined();
    },

    "nodes/extra-attributes-field.json": () => {
        const node = loadFixture<OrielNode>("nodes/extra-attributes-field.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const wrapperEl = wrapper.get('[data-slot="field"]');
        expect(wrapperEl.attributes("data-testid")).toBe("reference-wrapper");
        expect(wrapperEl.attributes("data-column")).toBe("reference");
        // The wrapper, never the control: extraInputAttributes() is a separate
        // v5 setter and ADR-0085 files it rather than building it.
        expect(wrapper.get('[data-slot="input"]').attributes("data-testid")).toBeUndefined();
    },

    "nodes/extra-attributes-entry.json": () => {
        const node = loadFixture<OrielNode>("nodes/extra-attributes-entry.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const entry = wrapper.get('[data-slot="entry"]');
        expect(entry.attributes("data-testid")).toBe("reference-entry");
        expect(wrapper.get('[data-slot="entry-value"]').attributes("data-testid")).toBeUndefined();
    },

    "nodes/action-link.json": () => {
        const node = loadFixture<OrielNode>("nodes/action-link.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const button = wrapper.get('[data-slot="button"]');
        expect(button.text()).toContain("View the docs");
        expect(button.attributes("aria-haspopup")).toBeUndefined();
    },

    "nodes/action-group.json": () => {
        const node = loadFixture<OrielNode>("nodes/action-group.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // A labelless top-level group renders the ghost ellipsis trigger, whose
        // accessible name is the localized openMenu string. The menu content is
        // portalled and only mounts once opened, so the closed trigger is what a
        // shallow render asserts; the open menu is covered by the interaction and
        // browser suites.
        const trigger = wrapper.get("button");
        expect(trigger.attributes("aria-haspopup")).toBe("menu");
        expect(trigger.attributes("aria-label")).toBe("Open menu");
    },

    // ADR-0050 D3/D3a/D3b in one tree. The menu content is portalled and mounts
    // only once opened, so the shallow render asserts the trigger; the submenu
    // structure, the unlabelled flatten and the depth are asserted in
    // tests/action-group.test.ts and in the playground browser suite.
    "nodes/action-group-flat.json": () => {
        const node = loadFixture<OrielNode>("nodes/action-group-flat.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const trigger = wrapper.get("button");
        expect(trigger.attributes("aria-haspopup")).toBe("menu");
        expect(trigger.attributes("aria-label")).toBe("Open menu");
    },

    "nodes/table-bulk-prefill.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-bulk-prefill.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The bulk action is REVEALED by a selection (ADR-0019 D5), so the
        // unselected table shows the checkbox column and no bulk button. The
        // prefill url this node's marker produces is asserted at the request
        // level in tests/table-bulk-prefill.test.ts, per rule 9.
        expect(wrapper.find('[data-slot="table-select-page"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="table-bulk-actions"]').exists()).toBe(false);
    },

    "pages/actions.json": () => {
        const envelope = loadFixture<OrielEnvelope>("pages/actions.json");
        const wrapper = mount(OrielRenderer, { props: { envelope } });

        expect(wrapper.find('[data-slot="card-header"]').find("h2").text()).toBe("Actions");

        const labels = wrapper.findAll("button").map((button) => button.text());
        expect(labels.some((text) => text.includes("Send test notification"))).toBe(true);
        expect(labels.some((text) => text.includes("Reset demo data"))).toBe(true);
    },

    // ADR-0099: a withheld table paints its chrome and its own loading body,
    // announces v5's loading string, never shows its empty state, and asks for
    // its records on mount.
    "nodes/table-withheld.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-withheld.json");
        const registry = recordingDeferredRegistry();
        const wrapper = mount(OrielNodeRenderer, {
            props: { node },
            global: { provide: { [orielDeferredKey as symbol]: registry, [orielEnvelopePropKey as symbol]: "envelope" } },
        });

        const headers = wrapper.findAll('[data-slot="table-head"]');
        expect(headers.map((head) => head.text())).toEqual(["Reference", "Status"]);
        expect(headers[0]!.attributes("aria-sort")).toBe("ascending");

        expect(wrapper.find("[aria-busy]").attributes("aria-busy")).toBe("true");
        expect(wrapper.findAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
        expect(wrapper.text()).not.toContain("No records");

        const live = wrapper.find('[data-slot="table-loading-live"]');
        expect(live.attributes("role")).toBe("status");
        expect(live.attributes("aria-live")).toBe("polite");
        expect(live.text()).toBe("Loading...");

        expect(registry.asked).toEqual([["orders", ["envelope"], false]]);
    },

    // ADR-0100 D4: the two modes that skip the count, from the server's own
    // output. The simple fixture is page one with more to come; the cursor one
    // is mid-set, so both of its controls ask for a token.
    "nodes/table-pagination-simple.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-pagination-simple.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="table-pagination-summary"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="table-pagination-previous"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="table-pagination-next"]').exists()).toBe(true);
        expect(wrapper.text()).toContain("Ada Lovelace");
    },

    "nodes/table-pagination-cursor.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-pagination-cursor.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="table-pagination-summary"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="table-pagination-previous"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="table-pagination-next"]').exists()).toBe(true);
        expect(wrapper.text()).toContain("Hedy Lamarr");
    },

    "nodes/table.json": () => {
        const node = loadFixture<OrielNode>("nodes/table.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="table"]').exists()).toBe(true);

        const headers = wrapper.findAll('[data-slot="table-head"]');
        expect(headers.map((head) => head.text())).toEqual(["Name", "Email", "Role"]);

        // sort is name ascending, so the Name header announces it and the rest are none
        expect(headers[0]!.attributes("aria-sort")).toBe("ascending");
        expect(headers[1]!.attributes("aria-sort")).toBe("none");

        // a sortable column gets a header button, a plain one does not
        expect(headers[0]!.find("button").exists()).toBe(true);
        expect(headers[1]!.find("button").exists()).toBe(false);

        const cells = wrapper.findAll('[data-slot="table-cell"]');
        expect(cells).toHaveLength(9);
        expect(wrapper.text()).toContain("Ada Lovelace");
        expect(wrapper.text()).toContain("grace@example.com");
        expect(wrapper.text()).toContain("Member");
    },

    // ADR-0024 amendment: labels derived server-side from unlabeled keys
    // arrive on the wire like any other label; the renderer just shows them.
    "nodes/table-derived-labels.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-derived-labels.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const headers = wrapper.findAll('[data-slot="table-head"]');
        expect(headers.map((head) => head.text())).toEqual(["Email verified at", "Created at", "Is admin"]);
    },

    "pages/table.json": () => {
        const envelope = loadFixture<OrielEnvelope>("pages/table.json");
        const wrapper = mount(OrielRenderer, { props: { envelope } });

        expect(wrapper.find("h1").text()).toBe("Members");
        expect(wrapper.find('[data-slot="table"]').exists()).toBe(true);
        expect(wrapper.findAll('[data-slot="table-head"]')).toHaveLength(3);
        expect(wrapper.text()).toContain("Katherine Johnson");
    },

    "pages/nested-tables.json": () => {
        const envelope = loadFixture<OrielEnvelope>("pages/nested-tables.json");
        const wrapper = mount(OrielRenderer, { props: { envelope } });

        // Two tables, one page (ADR-0037 T1). Both render, and both render
        // their own rows: the fixture's point is that they coexist.
        const tables = wrapper.findAll('[data-slot="table"]');

        expect(tables).toHaveLength(2);
        expect(tables[0]!.text()).toContain("Apollo");
        expect(tables[1]!.text()).toContain("Draft the brief");
        expect(wrapper.text()).toContain("Tasks");
    },

    // ADR-0059. A dashboard is a Page holding a Grid: no widget container, no
    // dashboard node, nothing new above the two tiles types themselves.
    "pages/dashboard.json": () => {
        const envelope = loadFixture<OrielEnvelope>("pages/dashboard.json");

        const wrapper = mount(OrielRenderer, {
            props: { envelope },
            global: {
                provide: {
                    [orielRegionsKey as symbol]: computed(() => ({ live: [] })),
                },
            },
        });

        expect(wrapper.find("h1").text()).toBe("Dashboard");
        expect(wrapper.findAll('[data-slot="stat"]')).toHaveLength(3);
        expect(wrapper.find('[data-slot="chart-heading"]').text()).toBe("Projects created");

        // The chart's own numbers are reachable as text, which is the only
        // level at which a canvas's data can be asserted at all.
        const rows = wrapper.findAll('[data-slot="chart-table"] tbody tr');
        expect(rows.map((row) => row.findAll("td")[0]?.text())).toEqual(["4", "9", "7", "12"]);
    },

    "pages/page-with-region.json": () => {
        const envelope = loadFixture<OrielEnvelope>("pages/page-with-region.json");

        // The fixture can only carry the PLACEHOLDER, because a region's content
        // travels in a sibling Inertia prop rather than in the envelope
        // (ADR-0039 R3). So the map a page would provide is supplied here, and
        // what this asserts is the join: the placeholder resolves its name
        // against that map and renders the nodes through the ordinary renderer.
        const wrapper = mount(OrielRenderer, {
            props: { envelope },
            global: {
                provide: {
                    [orielRegionsKey as symbol]: computed(() => ({
                        tasks: [regionTasksTableNode()],
                    })),
                },
            },
        });

        expect(wrapper.find("form").exists()).toBe(true);
        expect((wrapper.find('[data-slot="input"]').element as HTMLInputElement).value).toBe("Apollo");
        expect(wrapper.text()).toContain("Tasks");

        // The region's own content, which is not in the fixture at all.
        expect(wrapper.find('[data-slot="table"]').exists()).toBe(true);
        expect(wrapper.text()).toContain("Write the ADR");
    },

    "pages/page-with-deferred-region.json": () => {
        const envelope = loadFixture<OrielEnvelope>("pages/page-with-deferred-region.json");

        // ADR-0070. The three placeholders are the three states of the marker,
        // and what this asserts is the branch each one takes with NO content
        // available — which is the honest first-paint condition for a deferred
        // region, since its prop is absent until its own request lands.
        //
        // Only the eager region is given content, and that is the positive
        // control the two absences need: it proves the map is wired and being
        // read, so the two skeletons are deferral rather than a page that
        // resolved nothing at all.
        const wrapper = mount(OrielRenderer, {
            props: { envelope },
            global: {
                provide: {
                    [orielRegionsKey as symbol]: computed(() => ({
                        notes: [{ type: "text", props: { content: "Already here" } }],
                    })),
                },
            },
        });

        // The positive control.
        expect(wrapper.text()).toContain("Already here");

        // Both deferred regions paint a skeleton, and the skeleton is an
        // ANNOUNCED busy state rather than a decorative shimmer: the bars carry
        // nothing, so the accessible text is the only thing it actually says.
        const skeletons = wrapper.findAll('[data-slot="region-skeleton"]');
        expect(skeletons).toHaveLength(2);

        for (const skeleton of skeletons) {
            expect(skeleton.attributes("role")).toBe("status");
            expect(skeleton.attributes("aria-busy")).toBe("true");
            expect(skeleton.find(".sr-only").text()).toBe("Loading…");
        }

        // The authored hint reaches the DOM as geometry rather than as a class
        // name that might mean it: `live` declared a height and three lines,
        // `cards` declared two lines and no height.
        const [live, cards] = skeletons;

        if (live === undefined || cards === undefined) {
            throw new Error("expected both deferred regions to paint a skeleton");
        }

        expect(live.attributes("style")).toContain("height: 12rem");
        expect(live.findAll('[data-slot="skeleton"]')).toHaveLength(3);
        expect(cards.attributes("style")).toBeUndefined();
        expect(cards.findAll('[data-slot="skeleton"]')).toHaveLength(2);

        // Every bar is hidden from assistive technology, so the announced text
        // is not competing with three anonymous boxes.
        for (const bar of live.findAll('[data-slot="skeleton"]')) {
            expect(bar.attributes("aria-hidden")).toBe("true");
        }

        // The eager region introduces no wrapper of its own, which is the
        // ADR-0039 R3 guarantee this record had to keep: whatever the loading
        // state wraps, an arrived region is still a bare fragment.
        expect(wrapper.findAll('[data-slot="region-skeleton"]')).toHaveLength(2);
    },

    "nodes/table-saved-views.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-saved-views.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The picker renders because the table declared views (ADR-0069). Its
        // trigger reads the plain label here rather than a view's name, because
        // this is a records() fixture and a records() table is request blind, so
        // the server sends no `active` for it (ADR-0011 D2).
        const trigger = wrapper.find('[data-slot="table-saved-views-trigger"]');
        expect(trigger.exists()).toBe(true);
        expect(trigger.text()).toContain("Views");
        expect(trigger.attributes("data-active-view")).toBeUndefined();

        // No applied view means nothing drifted, so the notice strip stays away.
        // Its positive control is in the state tests, where an `unresolved`
        // payload does render it.
        expect(wrapper.find('[data-slot="table-saved-view-notice"]').exists()).toBe(false);
    },

    "nodes/table-interactive.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-interactive.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="table"]').exists()).toBe(true);

        // search is enabled, a filter is declared, and record actions are set,
        // so the toolbar and a per-row actions cell all render
        expect(wrapper.find('[data-slot="table-search"] input').exists()).toBe(true);
        expect(wrapper.find('[data-slot="table-filters-trigger"]').exists()).toBe(true);
        expect(wrapper.findAll('[data-slot="table-row-actions"]')).toHaveLength(3);
        expect(wrapper.find('[data-slot="table-row-actions"]').text()).toContain("View");

        // The column manager trigger renders because the table has a toggleable
        // column (ADR-0025); subscribed is toggledHiddenByDefault, so the manager
        // starts it hidden and it is absent from the header. The table opts into
        // reorderableColumns() and avatar is fixed(), so avatar pins to the start
        // edge and the other columns follow (ADR-0025 table-level amendment).
        expect(wrapper.find('[data-slot="table-column-manager-trigger"]').exists()).toBe(true);

        const headers = wrapper.findAll('[data-slot="table-head"]');
        expect(headers.map((head) => head.text())).toEqual([
            "Avatar",
            "Name",
            "Email",
            "Role",
            "Actions",
        ]);
        expect(wrapper.text()).toContain("Ada Lovelace");

        // ADR-0024 column display: role renders as a badge and avatar as an image
        // carrying the per-record alt. (subscribed, the boolean-icon column, is
        // hidden by default here; its rendering is covered by the cell tests.)
        expect(wrapper.text()).toContain("Owner");
        const avatar = wrapper.find("img");
        expect(avatar.exists()).toBe(true);
        expect(avatar.attributes("alt")).toBe("Ada Lovelace");
    },

    "nodes/table-summaries.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-summaries.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // ADR-0034: the footer region renders one row (a records() table is a
        // single page, so no page row), the money total sits under budget, and
        // the two labelled summarizers stack in the score cell.
        expect(wrapper.find('[data-slot="table-summary"]').exists()).toBe(true);

        const heading = wrapper.find("[data-oriel-summary-heading]");
        expect(heading.text()).toContain("Total");
        // Project carries no summary, so the heading owns exactly that one cell.
        expect(Number(heading.attributes("colspan"))).toBe(1);

        const cells = wrapper.findAll("[data-oriel-summary-cell]");
        expect(cells.map((cell) => cell.attributes("data-oriel-summary-key"))).toEqual(["budget", "score"]);
        expect(cells[0]!.text()).toBe("$24,000.00");
        expect(cells[1]!.text()).toContain("Avg");
        expect(cells[1]!.text()).toContain("10 - 30");
    },

    "nodes/table-layout-columns.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-layout-columns.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // ADR-0034 L1: a SECOND RENDERING MODE. No table element at all, which
        // is what v5 does and is the load-bearing difference from "a headed
        // table missing its thead".
        expect(wrapper.find("table").exists()).toBe(false);
        expect(wrapper.find("thead").exists()).toBe(false);
        expect(wrapper.find('[role="list"]').exists()).toBe(true);
        expect(wrapper.findAll('[data-slot="table-layout-row"]').length).toBe(2);

        // The container tree renders, nesting included: a Split at the top with
        // two Stacks inside it, then a Panel wrapping a Grid.
        const split = wrapper.find('[data-oriel-container="split"]');
        expect(split.exists()).toBe(true);
        expect(split.classes()).toContain("md:flex-row");
        expect(split.findAll('[data-oriel-container="stack"]').length).toBe(2);

        const panel = wrapper.find('[data-oriel-container="panel"]');
        expect(panel.exists()).toBe(true);
        expect(panel.find('[data-oriel-container="grid"]').exists()).toBe(true);

        // The dot-path cells resolve inside their container.
        expect(wrapper.text()).toContain("Nightly backup finished");
        expect(wrapper.text()).toContain("Every volume completed without error.");

        // The anchor DESCENDED past the image to the first eligible text child,
        // and nothing nests inside it (ADR-0033 extended to containers).
        const anchors = wrapper.findAll("a[data-slot='table-row-link']");
        expect(anchors.length).toBe(2);
        expect(anchors[0]!.attributes("href")).toBe("/inbox/1");
        expect(anchors[0]!.text()).toBe("Nightly backup finished");
        expect(anchors[0]!.find("a").exists()).toBe(false);
        expect(anchors[0]!.find("button").exists()).toBe(false);
        expect(anchors[0]!.find("img").exists()).toBe(false);
    },

    // ADR-0036 E5: the four scalar entries, their decorations, and the
    // placeholder path. The value cells are rendered by the SAME component a
    // table row uses, which is the whole point of the wire shape, so these
    // assertions target the shared cell slots rather than entry-specific ones.
    "nodes/infolist.json": () => {
        const node = loadFixture<OrielNode>("nodes/infolist.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const labels = wrapper.findAll("[data-slot='entry-label']").map((l) => l.text());
        expect(labels).toEqual(["Name", "Status", "Notes", "Featured", "Avatar", "Colour"]);

        expect(wrapper.text()).toContain("Ada Lovelace");

        // A decorated text entry becomes a badge, exactly as a decorated cell does.
        expect(wrapper.find("[data-slot='badge']").text()).toBe("Active");

        // A blank value WITH a placeholder shows it. The positive control is the
        // Name entry above, which proves a non-blank value still renders its value
        // rather than the whole list silently collapsing to placeholders.
        expect(wrapper.find("[data-slot='entry-placeholder']").text()).toBe("No notes yet");

        // The image alt is always present (ADR-0024 D5, required by design).
        // The alt falls back to the DERIVED label, never the raw attribute
        // name (ADR-0024 amendment 2026-07-26).
        expect(wrapper.find("img").attributes("alt")).toBe("Avatar");
        expect(wrapper.find("[data-slot='table-color']").exists()).toBe(true);
    },

    // ADR-0036 E5: the structured pair. The repeatable arrives already expanded
    // by the server, so the renderer walks ordinary children and resolves nothing.
    "nodes/infolist-structured.json": () => {
        const node = loadFixture<OrielNode>("nodes/infolist-structured.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const keys = wrapper.findAll("[data-slot='key-value-entry-key']").map((k) => k.text());
        expect(keys).toEqual(["Region", "Tier"]);

        // One group per item, each holding its own resolved entries.
        const items = wrapper.findAll("[data-slot='repeatable-entry-items'] > *");
        expect(items.length).toBe(2);
        expect(items[0]!.text()).toContain("Spec");
        expect(items[1]!.text()).toContain("Grace");
    },

    "nodes/color-column.json": () => {
        const node = loadFixture<OrielNode>("nodes/color-column.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // ADR-0034 C1: the named swatch, the copyable variant, and the ring both
        // carry. accent is #ffffff and #0a0a0a on purpose: without the ring those
        // two rows are invisible in one mode each.
        const plain = wrapper.findAll("[data-slot='table-color']");
        expect(plain.length).toBe(2);
        expect(plain[0]!.classes()).toContain("ring-border");
        expect(wrapper.text()).toContain("#ffffff");

        const copies = wrapper.findAll("[data-slot='table-color-copy']");
        expect(copies.length).toBe(2);
        expect(copies[0]!.attributes("aria-label")).toBe("Copy Slate, #0f172a");
    },

    "nodes/table-filters.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-filters.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="table"]').exists()).toBe(true);

        // ADR-0030: three filter shapes are declared, so the trigger renders,
        // and the multiple role filter carries a default, so the badge counts
        // it (defaults resolve to a value only on the query path; this static
        // fixture stays value-free and badge-free by ADR-0011 D2 determinism).
        expect(wrapper.find('[data-slot="table-filters-trigger"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="table-filters-count"]').exists()).toBe(false);
        expect(wrapper.text()).toContain("Ada Lovelace");
    },

    "nodes/table-filter-searchable.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-filter-searchable.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // ADR-0031 D7: searchable filters render; the popover combobox itself
        // is covered in table-filters.test.ts, this pins the fixture mounts.
        expect(wrapper.find('[data-slot="table"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="table-filters-trigger"]').exists()).toBe(true);
        expect(wrapper.text()).toContain("Ada Lovelace");
    },

    "nodes/table-filter-schema.json": async () => {
        const node = loadFixture<OrielNode>("nodes/table-filter-schema.json");
        const wrapper = mount(OrielNodeRenderer, { attachTo: document.body, props: { node } });

        await wrapper.find('[data-slot="table-filters-trigger"]').trigger("click");

        // ADR-0051 D1: a filter carrying its own schema (the "registered"
        // base filter here) renders that schema's fields — the from/to date
        // pickers inside the grid the fixture declares — in place of the
        // built-in base-filter checkbox, never the checkbox itself. Reka's
        // Popover teleports its content to document.body, so this queries
        // there rather than the mounted wrapper (the idiom table-filters.test.ts
        // already uses for the same popover).
        const registeredFilter = document.body.querySelector('[data-slot="table-filter-registered"]');
        expect(registeredFilter).not.toBeNull();

        // OrielGridContext (the shared ADR-0028 grid region) marks itself with
        // the "grid" utility class rather than a data-oriel-container
        // attribute outside the table's own columns-layout rendering path
        // (ADR-0034 L1), so the class is the real signal here.
        expect(registeredFilter!.querySelector("div.grid")).not.toBeNull();

        const labels = Array.from(registeredFilter!.querySelectorAll('[data-slot="field-label"]')).map(
            (label) => label.textContent?.trim(),
        );
        expect(labels).toEqual(["From", "To"]);

        // The suppression and its positive control together: the schema
        // branch pre-empts the base filter's own checkbox entirely.
        expect(registeredFilter!.querySelector('[data-slot="table-filter-checkbox"]')).toBeNull();

        wrapper.unmount();
        document.body.innerHTML = "";
    },

    // ADR-0051 D2: filtersLayout "before-content" renders the filter form as
    // a sibling block ahead of the table, visible without opening any
    // popover — not gated behind the toolbar's dropdown trigger, which is the
    // only placement implemented as of this session (OrielTable.vue reads no
    // filtersLayout prop yet). This assertion is written to what the shipped
    // feature must do, not weakened to a presence check, and is expected to
    // stay red until that placement lands.
    "nodes/table-filters-placement.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-filters-placement.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const filterRow = wrapper.find('[data-slot="table-filter-role"]');
        expect(filterRow.exists()).toBe(true);

        const table = wrapper.find('[data-slot="table"]');
        expect(table.exists()).toBe(true);
        expect(filterRow.element.compareDocumentPosition(table.element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    },

    // ADR-0051 D3: an individually-searchable column gets its own search
    // input; a column that is only globally searchable (here, "name":
    // searchable but not individuallySearchable) gets none. Neither
    // OrielTable.vue nor an OrielTableColumnSearch component reads
    // individuallySearchable yet, so this is written to the shipped
    // behaviour and is expected to stay red until that lands.
    "nodes/table-column-search.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-column-search.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="table-column-search-email"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="table-column-search-reference"]').exists()).toBe(true);
        // The suppression and its positive control together.
        expect(wrapper.find('[data-slot="table-column-search-name"]').exists()).toBe(false);
    },

    "pages/table-interactive.json": () => {
        const envelope = loadFixture<OrielEnvelope>("pages/table-interactive.json");
        const wrapper = mount(OrielRenderer, { props: { envelope } });

        expect(wrapper.find("h1").text()).toBe("Members");
        expect(wrapper.find('[data-slot="table"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="table-search"] input').exists()).toBe(true);
    },

    "nodes/table-grouped-actions.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-grouped-actions.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="table"]').exists()).toBe(true);
        expect(wrapper.findAll('[data-slot="table-row-actions"]')).toHaveLength(3);

        // Each row keeps the inline View action beside the kebab group trigger.
        const cell = wrapper.get('[data-slot="table-row-actions"]');
        expect(cell.text()).toContain("View");

        const triggers = cell.findAll("button");
        expect(triggers).toHaveLength(2);
        expect(triggers.some((button) => button.attributes("aria-haspopup") === "menu")).toBe(true);
    },

    "nodes/table-record-url.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-record-url.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const rows = wrapper.findAll('[data-slot="table-row"]');
        // rows[0] is the header row; the two data rows follow.
        const firstDataRow = rows[1]!;

        const link = firstDataRow.get("a");
        expect(link.attributes("href")).toBe("/members/1");
        expect(link.attributes("target")).toBe("_blank");
        expect(link.attributes("rel")).toBe("noopener noreferrer");
        expect(link.text()).toBe("Ada Lovelace");

        // formatStateUsing uppercased the role at serialization (ADR-0017 D4).
        expect(wrapper.text()).toContain("OWNER");
        expect(wrapper.text()).toContain("ADMIN");
    },

    // ADR-0071. The fixture says only that striping is on and that the extreme
    // links were asked for; WHICH rows carry the stripe is the renderer's own
    // rule, and the pager controls are behind a multi-page gate this
    // single-page static table does not clear. Both halves are read here.
    "nodes/table-row-chrome.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-row-chrome.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const dataRows = wrapper.findAll("tbody tr[data-oriel-row-key]");
        expect(dataRows).toHaveLength(3);

        // v5's alternation: the first row bare, the second tinted.
        expect(dataRows[0]!.classes()).not.toContain("bg-muted/40");
        expect(dataRows[1]!.classes()).toContain("bg-muted/40");
        expect(dataRows[2]!.classes()).not.toContain("bg-muted/40");

        // The flag rides a static source so the two sources keep one pagination
        // shape, and a static source is always ONE page, so nothing draws.
        expect(wrapper.find('[data-slot="pagination-first"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="pagination-last"]').exists()).toBe(false);
    },

    // ADR-0082's modal chrome tail. What a fixture can pin here is the TRIGGER
    // and the chrome block it carries: reka teleports the dialog out of
    // happy-dom entirely, which is why no test in this repo asserts modal DOM
    // in a unit. The behaviour of each member is asserted in modal.test.ts,
    // where OrielModal is mounted directly, and painted in the browser suite.
    "nodes/action-modal-chrome.json": () => {
        const node = loadFixture<OrielNode>("nodes/action-modal-chrome.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.get("button").text()).toContain("Edit project");

        const modal = (node.props as { modal: Record<string, unknown> }).modal;

        expect(modal).toMatchObject({
            stickyHeader: true,
            stickyFooter: true,
            closeButton: false,
            autofocus: false,
            submitAction: false,
            cancelAction: false,
            cancelParentActionsOnClose: true,
        });
    },

    // ADR-0082, the action chrome. The dropdown geometry is asserted on the
    // OPEN panel rather than on the trigger, because every one of those levers
    // only exists once the panel is mounted, and a closed group would pass a
    // presence check having drawn nothing.
    "nodes/action-chrome.json": async () => {
        const node = loadFixture<OrielNode>("nodes/action-chrome.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });

        const trigger = wrapper.get('[data-slot="dropdown-menu-trigger"]');
        // tooltip() on the trigger, which is the control that has no label of
        // its own to say what the menu holds.
        expect(trigger.attributes("title")).toBe("More actions");
        // buttonGroup() joins the trigger to its neighbour: the shared edge
        // loses its rounding rather than the button gaining a border.
        expect(trigger.classes()).toContain("rounded-s-none");

        await trigger.trigger("click");
        await new Promise((resolve) => setTimeout(resolve, 0));

        const panel = document.querySelector('[data-slot="dropdown-menu-content"]');
        expect(panel).not.toBeNull();
        expect(panel!.getAttribute("data-side")).toBe("top");
        expect(panel!.getAttribute("data-align")).toBe("start");
        // dropdownWidth rides a BOUNDED literal class rather than an inline
        // width, which is the ADR-0063 device: the vendored panel pins its
        // width to a CSS custom property a plain class cannot beat.
        expect(panel!.className).toContain("max-w-sm");
        expect((panel as HTMLElement).style.maxHeight).toBe("20rem");

        // The trigger chrome on the items themselves.
        expect(document.body.textContent).toContain("Save");
        expect(document.body.textContent).toContain("Replicate");

        wrapper.unmount();
    },

    // ADR-0082, the table-level chrome. The fixture has ZERO rows, which is what
    // lets the empty state be the thing under test rather than an unreachable
    // branch, and the search box is asserted through its resolved placeholder
    // rather than a prop, because the member carries no prop of its own.
    "nodes/table-search-chrome.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-search-chrome.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const search = wrapper.get('[data-slot="table-search"] input');
        expect(search.attributes("placeholder")).toBe("Find a member");
        // The placeholder and the accessible name are ONE string, so an author
        // cannot set them apart.
        expect(search.attributes("aria-label")).toBe("Find a member");

        // The empty state: the author's heading, a decorative icon above it, and
        // a real Action node beneath.
        const empty = wrapper.get('[data-slot="table-empty-state"]');
        expect(empty.text()).toContain("No members yet");

        const icon = wrapper.get('[data-slot="table-empty-icon"]');
        expect(icon.attributes("aria-hidden")).toBe("true");

        const actions = wrapper.get('[data-slot="table-empty-actions"]');
        expect(actions.text()).toContain("Invite a member");
        // It is a real Action node rather than a lookalike: the whole action
        // vocabulary reaches it, so what renders is the same control the
        // toolbar draws for the same node.
        expect(actions.html()).toContain("Invite a member");
        expect(actions.findAll("button, a").length).toBe(1);

        // The FILTERED branch is a different empty state with its own words, and
        // an unfiltered table never reaches it.
        expect(wrapper.find('[data-slot="table-empty-filtered"]').exists()).toBe(false);
    },

    // ADR-0082, the per-column chrome. Every assertion here is GEOMETRY or a
    // resolved attribute rather than a prop's presence, per rule 3(c): a width
    // that reaches no style attribute and a wrapHeader that reaches no class
    // both pass a presence check while the header is unchanged.
    "nodes/table-column-chrome.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-column-chrome.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const headers = wrapper.findAll("thead th[data-oriel-col]");
        expect(headers).toHaveLength(3);

        // width() reaches the header cell's inline style verbatim, which is
        // where v5 puts it too (index.blade.php:1797-1799 at v5.8.2).
        expect(headers[0]!.attributes("style")).toContain("width: 12rem");
        expect(headers[1]!.attributes("style")).toBeUndefined();

        // headerTooltip() is the heading's own explanation, distinct from the
        // cell tooltip() the value carries.
        expect(headers[0]!.attributes("title")).toBe("The member's display name");
        expect(headers[1]!.attributes("title")).toBeUndefined();

        // wrapHeader() is the HEADING's opt-out and nothing else's: the wrapping
        // classes land on the <th> that asked for them and on no other.
        expect(headers[1]!.classes()).toContain("whitespace-normal");
        expect(headers[0]!.classes()).not.toContain("whitespace-normal");

        // verticalAlignment() is a CELL property in v5 and stays one here, so
        // the heading never takes the class even on the column that set it.
        const roleCells = wrapper.findAll("tbody tr[data-oriel-row-key] td");
        expect(roleCells[1]!.classes()).toContain("align-top");
        expect(headers[1]!.classes()).not.toContain("align-top");
        expect(roleCells[0]!.classes()).not.toContain("align-top");

        // disabledClick() on a column that DECLARES a url renders no anchor at
        // all, which is the pairing worth pinning: v5 keeps the url and makes it
        // unclickable rather than refusing the combination.
        expect(wrapper.findAll("tbody a").length).toBe(0);
        expect(roleCells[2]!.text()).toContain("ada");
    },

    // ADR-0055 D4/D5/D6. The fixture declares the endpoint but NOT the active
    // mode, which is the resting state of a reorderable table: the toggle is
    // offered, and nothing else about the table has changed yet.
    "nodes/table-reorder.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-reorder.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The toggle is what the endpoint buys. It is a real toggle button, so
        // its state is announced by aria-pressed rather than by a label that
        // flips and says it twice.
        const toggle = wrapper.get('[data-slot="table-reorder-toggle"]');
        expect(toggle.attributes("aria-pressed")).toBe("false");
        expect(toggle.text()).toContain("Reorder rows");

        // Nothing else appears until the reader switches the mode on: no handle,
        // no move buttons, no leading cell.
        expect(wrapper.find('[data-slot="table-reorder-handle"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="table-reorder-up"]').exists()).toBe(false);

        // The live region exists from FIRST PAINT and is empty, which is the
        // documented condition for a live region to be observed at all: injecting
        // the element and its text in one tick is missed by many screen readers.
        const live = wrapper.get('[data-slot="table-record-reorder-live"]');
        expect(live.attributes("aria-live")).toBe("assertive");
        expect(live.text()).toBe("");

        // Three rows, three keys, in the order the server served them.
        expect(wrapper.findAll("tbody tr").map((row) => row.attributes("data-oriel-row-key"))).toEqual(["1", "2", "3"]);
    },

    // ADR-0071 D2's `paginated(false)`, built by that record's amendment. What
    // the fixture pins on the wire is a set of ABSENCES, so what it has to pin
    // here is that the absence produces no bar AND does not break the feature
    // that read the missing block: the selection's matching total.
    "nodes/table-unpaginated.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-unpaginated.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // No block, so no bar, and the per-page control goes with it rather
        // than being left behind on its own.
        expect(wrapper.find('[data-slot="table-per-page"]').exists()).toBe(false);
        expect(wrapper.find("nav").exists()).toBe(false);
        expect(wrapper.findAll("tbody tr")).toHaveLength(3);

        // The interplay ADR-0071 D2 measured as unaffected, which was true of
        // v5 and false here until the amendment: the matching total came off
        // the pagination block alone, so an unpaginated selectable table
        // offered "Select all 0" and counted nothing.
        return wrapper.findAll('[data-slot="table-select-row"]')[0]!.trigger("click").then(() => {
            expect(wrapper.get('[data-slot="table-selection-count"]').text()).toContain("1 selected");
            expect(wrapper.get('[data-slot="table-select-all-matching"]').text()).toContain("Select all 3");
        });
    },

    // ADR-0071's `maxSelectableRecords()`, built by that record's amendment.
    // Cap 2 over 3 rows, so every state the cap has is reachable in one mount.
    "nodes/table-selection-cap.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-selection-cap.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const boxes = () => wrapper.findAll('[data-slot="table-select-row"]');

        // The positive control, and it comes FIRST: below the cap every row is
        // tickable and named the ordinary way. Without it, the disabled
        // assertions below would pass on a checkbox that was simply broken.
        expect(boxes()[2]!.attributes("aria-label")).toBe("Select row");
        expect(boxes()[2]!.attributes("disabled")).toBeUndefined();

        // The select-all-on-page control is refused from first paint, because
        // this page holds more rows than the cap allows. v5 disables it the same
        // all-or-nothing way rather than ticking as many as fit.
        const page = wrapper.get('[data-slot="table-select-page"]');
        expect(page.attributes("disabled")).toBeDefined();
        expect(page.attributes("aria-label")).toBe("Selection limit reached, 2 maximum");

        return boxes()[0]!
            .trigger("click")
            .then(() => boxes()[1]!.trigger("click"))
            .then(() => {
                expect(wrapper.get('[data-slot="table-selection-count"]').text()).toContain("2 selected");

                // At the cap the third row's control stops working AND SAYS SO,
                // which is the deliberate divergence: v5 leaves it bare.
                const third = boxes()[2]!;
                expect(third.attributes("disabled")).toBeDefined();
                expect(third.attributes("aria-label")).toBe("Selection limit reached, 2 maximum");
                expect(third.attributes("title")).toBe("Selection limit reached, 2 maximum");

                // The two that ARE ticked stay tickable, because a click that
                // only removes cannot exceed a maximum.
                expect(boxes()[0]!.attributes("disabled")).toBeUndefined();

                // And the cross-page offer is withheld rather than truncated: a
                // "Select all 3" that could only select 2 would lie in its own
                // label.
                expect(wrapper.find('[data-slot="table-select-all-matching"]').exists()).toBe(false);
            });
    },

    // ADR-0071's `RecordActionsPosition` at `before-cells`, built by that
    // record's amendment. Rule 3(c) territory: the property under test is
    // PAINTED POSITION, meaning which index the actions cell occupies in each
    // row, so every assertion here reads an index rather than a presence.
    // Presence passed on the old renderer too — it just put the cell last.
    "nodes/table-record-actions-position.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-record-actions-position.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The header: the actions <th> is index 0, ahead of the select-all cell.
        const heads = wrapper.get("thead").findAll("th");
        expect(heads[0]!.attributes("data-oriel-actions-header")).toBe("");
        expect(heads[1]!.find('[data-slot="table-select-page"]').exists()).toBe(true);

        // The body: same index, on every row, ahead of the row checkbox.
        for (const row of wrapper.findAll("tbody tr")) {
            const cells = row.findAll("td");
            expect(cells[0]!.attributes("data-slot")).toBe("table-row-actions");
            expect(cells[1]!.find('[data-slot="table-select-row"]').exists()).toBe(true);
        }

        // The footer, which is where the two spacers sit on OPPOSITE edges and
        // so is the row a position change is most likely to break: the actions
        // spacer led, the selection spacer followed, and NOTHING trails the
        // summary values. Three data columns' worth of cells, not four.
        const footerCells = wrapper.get("tfoot").findAll("td");
        expect(footerCells).toHaveLength(4);
        expect(footerCells[3]!.attributes("data-oriel-summary-key")).toBe("hours");

        // Every row in the table carries the same cell count, which is the
        // invariant a moved cell breaks by being added on one edge and not
        // removed from the other.
        const bodyCells = wrapper.findAll("tbody tr")[0]!.findAll("td").length;
        expect(bodyCells).toBe(footerCells.length);
        expect(heads).toHaveLength(footerCells.length);

        // THE SHRINK'S GATE, first half (the tenth election's bundle 3). This
        // fixture declares NO alignment, so the cell is worth its content. The
        // gate reads the alignment rather than the position, so this holds for
        // a leading cell and a trailing one alike.
        //
        // A class assertion cannot see a broken layout, which is why the
        // PAINTED geometry is asserted in the playground browser suite against
        // two real tables. What this pins is the CONDITION, cheaply, and the
        // alignment fixture below pins the other side of it.
        for (const row of wrapper.findAll("tbody tr")) {
            const cell = row.findAll("td")[0]!;

            // `w-0` is the DISCRIMINATOR and `whitespace-nowrap` is not:
            // the vendored TableCell already carries nowrap unconditionally
            // (`ui/table/TableCell.vue:13`), so ADR-0071's second class has
            // been redundant since it was written and is present on a cell
            // that did not ask for it. It is kept rather than deleted, because
            // redundancy that states the intent and survives a re-vendoring is
            // cheap where an inert class is a lie, and it is asserted here so
            // the property holds however it is supplied.
            expect(cell.classes()).toContain("w-0");
            expect(cell.classes()).toContain("whitespace-nowrap");
            // The class ADR-0071 measured INERT against the flex row, deleted
            // rather than moved. Asserting its absence is what stops it being
            // reintroduced as a no-op.
            expect(cell.classes()).not.toContain("text-right");
        }
    },

    // ADR-0071 amendment 2's `recordActionsAlignment()`, v5's separate setter
    // for how the actions justify WITHIN their cell. The wire value has to
    // reach the flex row rather than the <td>: a measured pass proved
    // `text-align` on the cell is inert against the flex container inside it,
    // so an assertion on the cell would pass while the buttons did not move.
    // The PAINTED position is asserted in the playground browser suite, where
    // a real layout exists; this asserts the mechanism reaches the right
    // element, which is what a unit layer can honestly answer.
    "nodes/table-record-actions-alignment.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-record-actions-alignment.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const cells = wrapper.findAll('[data-slot="table-row-actions"]');
        expect(cells.length).toBeGreaterThan(0);

        for (const cell of cells) {
            const row = cell.get("div.flex");

            expect(row.classes()).toContain("justify-center");
            // The positional default this REPLACED. Without asserting its
            // absence the test would pass on a row carrying both, which is the
            // shape a naive class append produces.
            expect(row.classes()).not.toContain("justify-end");
            // And it stays off the cell, where it would be inert.
            expect(cell.classes()).not.toContain("justify-center");

            // THE SHRINK'S GATE, second half, and it is the half that makes
            // this alignment mean anything at all. A shrunk cell has no free
            // track, so every justification inside it paints identically; a
            // declared alignment is a claim ABOUT a track, so the cell keeps
            // one. Measured rather than reasoned: the playground's already
            // shrunk leading cell is 151px holding 135px of buttons, with
            // nothing to justify within.
            expect(cell.classes()).not.toContain("w-0");
            // nowrap is NOT asserted absent here, and that is the finding
            // above rather than a gap: the vendored cell supplies it to every
            // actions cell regardless of the gate, so only `w-0` distinguishes
            // a shrunk cell from a tracked one.
            expect(cell.classes()).toContain("whitespace-nowrap");
        }
    },

    // ADR-0071 D2's `reorderRecordsTriggerAction()`, built by that record's
    // amendment. The split is the thing: the LABEL arrives through the
    // translations block it already lived in, the ICON through the reorder
    // block, which had no icon key before.
    "nodes/table-reorder-trigger.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-reorder-trigger.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const toggle = wrapper.get('[data-slot="table-reorder-toggle"]');

        // The author's label, and the pressed state Oriel keeps and v5 has
        // nowhere in its own rendering chain.
        expect(toggle.text()).toContain("Rearrange chapters");
        expect(toggle.attributes("aria-pressed")).toBe("false");

        // The author's idle icon, and its own positive control: the DEFAULT
        // idle glyph is absent, so this is the wire's answer rather than the
        // renderer's.
        expect(toggle.find(".lucide-chevrons-up-down").exists()).toBe(true);
        expect(toggle.find(".lucide-arrow-up-down").exists()).toBe(false);
    },

    "nodes/table-editable.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-editable.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // One control per editable-TYPE column, per row (two rows): done,
        // locked, and archived are all toggles even though only two of them
        // are writable.
        expect(wrapper.findAll('[data-slot="table-edit-toggle"]')).toHaveLength(6);
        expect(wrapper.findAll('[data-slot="table-edit-select"]')).toHaveLength(2);
        expect(wrapper.findAll('[data-slot="table-edit-input"]')).toHaveLength(2);

        // The composed accessible name (ADR-0033 C1): the column label plus the
        // row's identity, so a table of switches is not fifteen identical ones.
        const toggles = wrapper.findAll('[data-slot="table-edit-toggle"]');
        expect(toggles[0]!.attributes("aria-label")).toBe("Done for Ship the wire");

        // `archived` is a ToggleColumn with NO endpoint: an editable type is
        // not a grant of write access, so it renders inert (ADR-0033 D2).
        const archived = toggles.find((t) => t.attributes("aria-label") === "Archived for Ship the wire")!;
        expect(archived.attributes("disabled")).toBeDefined();

        // `locked` has an endpoint but is disabled() by the author.
        const lockedToggle = toggles.find((t) => t.attributes("aria-label") === "Locked for Ship the wire")!;
        expect(lockedToggle.attributes("disabled")).toBeDefined();

        // `done` is writable, so its control is live.
        const done = toggles.find((t) => t.attributes("aria-label") === "Done for Ship the wire")!;
        expect(done.attributes("disabled")).toBeUndefined();

        // The text input carries its bounded type and placeholder.
        const input = wrapper.get('[data-slot="table-edit-input"]');
        expect(input.attributes("type")).toBe("number");
        expect(input.attributes("placeholder")).toBe("Hours");
    },

    "nodes/table-editable-async.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-editable-async.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // Three select columns, two rows.
        expect(wrapper.findAll('[data-slot="table-edit-select"]')).toHaveLength(6);

        // The per-row EAGER column reads its list off the cell, so the two rows
        // show different current labels resolved from different lists.
        const triggers = wrapper.findAll('[data-slot="table-edit-select"]');
        const statusRowOne = triggers.find((t) => t.attributes("aria-label") === "Status for Ship the wire")!;
        const statusRowTwo = triggers.find((t) => t.attributes("aria-label") === "Status for Write the guide")!;
        expect(statusRowOne.text()).toBe("To do");
        expect(statusRowTwo.text()).toBe("Doing");

        // The LAZY column has no list at all until it is opened, and still names
        // the value it holds, from the cell's own pair (ADR-0031 D5 at cell
        // scale). Row 2 holds nothing, so it shows the placeholder.
        const ownerRowOne = triggers.find((t) => t.attributes("aria-label") === "Owner for Ship the wire")!;
        const ownerRowTwo = triggers.find((t) => t.attributes("aria-label") === "Owner for Write the guide")!;
        expect(ownerRowOne.text()).toBe("Ada Lovelace");
        expect(ownerRowTwo.text()).toBe("Unassigned");

        // Nothing was fetched to render any of that: the lazy request happens on
        // open, and this is the mounted state.
        expect(wrapper.html()).not.toContain("Grace Hopper");
    },

    "nodes/builder-add-between.json": () => {
        const node = loadFixture<OrielNode>("nodes/builder-add-between.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // TWO blocks and ONE gap, which is the whole geometry of the member: the
        // slot after the LAST block is the bottom add control, and drawing both
        // would offer one position twice.
        expect(wrapper.findAll('[data-slot="oriel-builder-item"]')).toHaveLength(2);
        expect(wrapper.findAll('[data-slot="oriel-builder-add-between"]')).toHaveLength(1);
        expect(wrapper.findAll('[data-slot="oriel-builder-add"]')).toHaveLength(1);

        // The trigger NAMES the block it sits under, where v5 gives every slot
        // one shared word. N identical accessible names is a list a screen reader
        // cannot navigate, and this is the same vocabulary the controls on the
        // row above already use.
        expect(wrapper.get('[data-slot="oriel-builder-add-between"]').attributes("aria-label")).toBe(
            "Add a block after block 1",
        );
    },
    "nodes/table-editable-searchable.json": async () => {
        const node = loadFixture<OrielNode>("nodes/table-editable-searchable.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The cell seeds its input on MOUNT, because reka re-runs displayValue
        // only from resetSearchTerm and so paints nothing at first render.
        await nextTick();

        // Two searchable select columns, two rows: every cell is a combobox and
        // none is a listbox. The absence below is the assertion the flag is doing
        // something, and the presence beside it is its positive control.
        expect(wrapper.findAll('[data-slot="table-edit-select-search"]')).toHaveLength(4);
        expect(wrapper.findAll('[data-slot="table-edit-select"]')).toHaveLength(0);

        const inputs = wrapper.findAll('[data-slot="table-edit-select-search"]');
        const named = (label: string) => inputs.find((i) => i.attributes("aria-label") === label)!;

        // The composed ADR-0033 C1 name moved onto the input, which is the control
        // a reader focuses in this mode.
        expect(named("Status for Ship the wire")).toBeDefined();

        // A table-wide list still names the value it holds, and the LAZY column
        // still does so from the cell's own pair with nothing fetched. Row 2 holds
        // nothing, so its input is empty and the placeholder speaks.
        expect((named("Status for Ship the wire").element as HTMLInputElement).value).toBe("To do");
        expect((named("Owner for Ship the wire").element as HTMLInputElement).value).toBe("Ada Lovelace");
        expect((named("Owner for Write the guide").element as HTMLInputElement).value).toBe("");
        expect(named("Owner for Write the guide").attributes("placeholder")).toBe("Unassigned");

        // Nothing was fetched to render any of it: the lazy request happens on
        // open, and this is the mounted state.
        expect(wrapper.html()).not.toContain("Grace Hopper");
    },
    "nodes/table-cell-links.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-cell-links.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const rows = wrapper.findAll('[data-slot="table-row"]');
        const firstDataRow = rows[1]!;

        // The cell link wins for its own column, with {key} substituted.
        const cellLink = firstDataRow.get('[data-slot="table-cell-link"]');
        expect(cellLink.attributes("href")).toBe("/docs/1");
        expect(cellLink.attributes("target")).toBe("_blank");
        expect(cellLink.text()).toBe("Wire protocol");

        // The row anchor HOPPED off title (which claimed its own url) onto
        // summary, the next eligible column (ADR-0033 L1).
        const anchors = firstDataRow.findAll("a");
        const rowLink = anchors.find((a) => a.attributes("href") === "/docs/1" && a.text() === "How a node serializes");
        expect(rowLink).toBeDefined();

        // THE INVARIANT: no anchor anywhere in the row contains another anchor,
        // and none contains a button. Filament v5 emits exactly this nesting.
        for (const anchor of anchors) {
            expect(anchor.element.querySelector("a")).toBeNull();
            expect(anchor.element.querySelector("button")).toBeNull();
        }

        // The per-record url resolved for row 1 and not for row 2.
        expect(anchors.some((a) => a.attributes("href") === "/people/1")).toBe(true);
        expect(rows[2]!.findAll("a").some((a) => a.attributes("href")?.startsWith("/people"))).toBe(false);

        // The cell action is a real <button> showing the CELL's content, named
        // by the action's label (ADR-0033 L2).
        const actionButton = firstDataRow.findAll("button").find((b) => b.text() === "Archive")!;
        expect(actionButton.attributes("aria-label")).toBe("Archive this document");
    },

    "pages/contact-form.json": () => {
        const envelope = loadFixture<OrielEnvelope>("pages/contact-form.json");
        const wrapper = mount(OrielRenderer, { props: { envelope } });

        expect(wrapper.find('[data-slot="card-header"]').find("h2").text()).toBe("Contact us");
        expect(wrapper.find("form").exists()).toBe(true);
        expect(wrapper.find('[data-slot="button"]').text()).toBe("Send message");
        expect(wrapper.findAll('[data-slot="input"]')).toHaveLength(2);
        expect(wrapper.find('[data-slot="select-trigger"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="textarea"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="checkbox"]').exists()).toBe(true);
    },

    "nodes/action-modal.json": () => {
        const node = loadFixture<OrielNode>("nodes/action-modal.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // A form-modal action renders only its trigger button; the modal opens
        // through the host on click (ADR-0018 D2), so its fields are not inline.
        const button = wrapper.get("button");
        expect(button.text()).toBe("Edit");
        expect(wrapper.find("form").exists()).toBe(false);
    },

    "nodes/action-modal-reactive.json": () => {
        const node = loadFixture<OrielNode>("nodes/action-modal-reactive.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // ADR-0102: the page's endpoint rides the action node and is consumed by
        // the modal it opens, never drawn: the trigger is an ordinary button, the
        // fields stay in the children until the host opens the modal, and the
        // endpoint does not leak onto the DOM.
        const button = wrapper.get("button");

        expect(button.text()).toBe("Estimate delivery");
        expect(button.attributes("reactive")).toBeUndefined();
        expect(wrapper.find("form").exists()).toBe(false);
    },

    "nodes/attach-action.json": () => {
        const node = loadFixture<OrielNode>("nodes/attach-action.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // ADR-0047: an attach action is the SHIPPED modal-form action, so this
        // asserts reuse rather than a new adapter. Like every form-modal action
        // (ADR-0018 D2) it renders its trigger only, and the record select plus
        // the pivot fields stay in the children until the host opens the modal.
        const button = wrapper.get("button");

        expect(button.text()).toBe("Attach");
        expect(wrapper.find("form").exists()).toBe(false);
        expect(wrapper.find("[data-oriel-select-combobox]").exists()).toBe(false);
    },

    "nodes/table-soft-delete.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-soft-delete.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const rows = wrapper.findAll("tbody tr");
        expect(rows).toHaveLength(2);

        // ADR-0080 D1. The fixture's whole point is that the SAME three
        // serialized row actions draw differently per row: the live row hides
        // the two trash-only ones, the trashed row hides delete. Both
        // directions, because "the button is gone" passes on a broken button.
        const labels = (index: number): string[] =>
            rows[index]!
                .findAll("button")
                .map((el) => el.text().trim())
                .filter((text) => text !== "");

        expect(labels(0)).toEqual(["Delete"]);
        expect(labels(1)).toEqual(["Restore", "Force delete"]);

        // The trashed filter rides as an ordinary ternary, so the toolbar draws
        // its trigger; the filter's own v5 wording is pinned server-side in
        // ../oriel/tests/SoftDeleteTest.php rather than re-asserted through a
        // popover this test would have to open.
        expect(wrapper.find('[data-slot="table-filters-trigger"]').exists()).toBe(true);
    },

    "nodes/table-bulk-actions.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-bulk-actions.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="table"]').exists()).toBe(true);

        // The selection checkbox column is renderer injected when a bulk action
        // exists (ADR-0019 D2): a header select-all and one checkbox per row.
        expect(wrapper.find('[data-slot="table-select-page"]').exists()).toBe(true);
        expect(wrapper.findAll('[data-slot="table-select-row"]')).toHaveLength(3);

        // A plain toolbar action is always visible; the bulk affordances stay
        // hidden until a row is selected (ADR-0019 D4).
        expect(wrapper.text()).toContain("New member");
        expect(wrapper.find('[data-slot="bulk-action"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="table-selection-count"]').exists()).toBe(false);
    },

    "nodes/table-header.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-header.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // ADR-0044 H1: the region, its two action shapes, and the position flag.
        expect(wrapper.find('[data-slot="table-heading"]').text()).toBe("Team members");
        expect(wrapper.find('[data-slot="table-description"]').text()).toBe("Everyone with access to this workspace.");
        expect(wrapper.find('[data-slot="table-header-actions"]').text()).toContain("New member");
        expect(wrapper.find('[data-slot="table-header-region"]').attributes("data-actions-position")).toBe("bottom");

        // The region precedes the body in the DOM, which is the order v5
        // renders and the only thing "above the table" can mean. The painted
        // geometry is asserted in the playground browser suite (rule 3(c));
        // this is the ordering half, which a DOM test can answer outright.
        const header = wrapper.find('[data-slot="table-header-region"]').element;
        const body = wrapper.find('[data-slot="table"]').element;

        expect(header.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    },

    "nodes/table-reconciled-selection.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-reconciled-selection.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // ADR-0026 D4: the survivors arrive as the table's own selection, so
        // the banner reports two of the three rows without a click.
        expect(wrapper.find('[data-slot="table-selection-count"]').text()).toContain("2 selected");
        expect(wrapper.findAll('[data-slot="table-select-row"][data-state="checked"]')).toHaveLength(2);
    },

    "nodes/repeatable-entry-table.json": () => {
        const node = loadFixture<OrielNode>("nodes/repeatable-entry-table.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // ADR-0036 amendment: headings from the declared columns, one row per
        // item, and the cells are the same expanded entries as ever.
        const headings = wrapper.findAll('[data-slot="repeatable-entry-table-heading"]');

        expect(headings).toHaveLength(2);
        expect(headings[0]!.text()).toBe("Milestone");
        expect(headings[1]!.text()).toBe("Owner");

        const rows = wrapper.find('[data-slot="repeatable-entry-table"]').findAll('[data-slot="stack"]');

        expect(rows).toHaveLength(2);
        expect(rows[0]!.text()).toContain("Ada");
        // The second item has no owner, so its cell draws that entry's own
        // placeholder rather than disappearing and shifting the row.
        expect(rows[1]!.findAll('[data-slot="entry"]')).toHaveLength(2);
        expect(rows[1]!.text()).toContain("Unassigned");
    },

    "nodes/table-group-summaries.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-group-summaries.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });
        const bodyRows = wrapper.findAll("tbody tr");

        // ADR-0097 D3: each run's summary row sits INSIDE the body, directly
        // after the run's last record, rather than in the footer.
        expect(bodyRows.map((row) => row.attributes("data-slot"))).toEqual([
            "table-group-header", "table-row", "table-row", "table-group-summary",
            "table-group-header", "table-row", "table-group-summary",
            "table-group-header", "table-row", "table-group-summary",
        ]);

        const summaries = wrapper.findAll('[data-slot="table-group-summary"]');

        expect(summaries.map((row) => row.attributes("data-oriel-group-summary"))).toEqual(["owner", "member", ""]);
        expect(summaries[0]!.get("[data-oriel-summary-heading]").text()).toBe("Role: owner summary");
        expect(summaries[0]!.get('[data-oriel-summary-key="hours"]').text()).toBe("20Range8 - 12");

        // The same cell count as a record row, so the values line up under
        // their columns: the heading spans the two unsummarized columns.
        const cellsOf = (row: (typeof bodyRows)[number]) => row.findAll("td").reduce((total, cell) => total + Number(cell.attributes("colspan") ?? 1), 0);

        expect(cellsOf(summaries[0]!)).toBe(cellsOf(bodyRows[1]!));

        // The footer keeps the table's own total beside them.
        expect(wrapper.get('[data-slot="table-summary"]').text()).toContain("28");
    },
    "nodes/table-groups-only.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-groups-only.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });
        const bodyRows = wrapper.findAll("tbody tr");

        // ADR-0098: a groupsOnly() report is one summary row per group and
        // nothing else, each headed by the group as the row's own header.
        expect(bodyRows.map((row) => row.attributes("data-slot"))).toEqual(["table-group-summary", "table-group-summary", "table-group-summary"]);
        expect(bodyRows.map((row) => row.get('th[scope="row"]').text())).toEqual(["Role: owner", "Role: member", "Role: None"]);
        expect(bodyRows[0]!.get('[data-oriel-summary-key="hours"]').text()).toBe("20Range8 - 12");

        // The fixture declares a bulk action, and still no checkbox column,
        // sort control, group header or pager draws.
        expect(wrapper.find('[data-slot="table-select-page"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="table-group-header"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="table-pagination-summary"]').exists()).toBe(false);
        expect(wrapper.get('[data-slot="table-summary"]').text()).toContain("28");
    },
    "nodes/table-select-groups-only.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-select-groups-only.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // ADR-0098: no page checkbox, and a group checkbox on every heading. The
        // fixture folds its groups by default, so no row renders to carry one.
        expect(wrapper.findAll('[data-slot="table-group-select"]')).toHaveLength(3);
        expect(wrapper.find('[data-slot="table-select-page"]').exists()).toBe(false);
    },
    "nodes/table-record-groups.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-record-groups.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // ADR-0058 D1: one header row per server-declared run, rendered where the
        // descriptors say and nowhere else.
        const headers = wrapper.findAll('[data-slot="table-group-header"]');
        expect(headers).toHaveLength(3);

        // This fixture also declares collapsedGroupsByDefault(), so every run
        // starts folded and the four records are REMOVED from the DOM rather than
        // hidden with display:none as v5's .fi-collapsed does. Both leave the
        // accessibility tree; removing also stops a folded row holding state.
        expect(wrapper.findAll("tbody tr")).toHaveLength(3);

        // The finished title travels, prefix included: derivation is server work
        // because a getTitleFromRecordUsing() closure cannot ride a wire.
        expect(headers.map((header) => header.get('[data-slot="table-group-heading"]').text())).toEqual([
            "Role: owner",
            "Role: member",
            "Role: None",
        ]);

        // The description rides the descriptor that has one, and the blank group's
        // closure returned null, so its descriptor omits the key entirely.
        expect(headers[0]!.get('[data-slot="table-group-description"]').text()).toBe(
            "Everyone whose role is owner",
        );
        expect(headers[2]!.find('[data-slot="table-group-description"]').exists()).toBe(false);

        // The heading is a real heading element one level below the table's own
        // h3, so the grouping is navigable rather than only visible.
        expect(headers[0]!.get('[data-slot="table-group-heading"]').element.tagName).toBe("H4");

        // ADR-0058 D5: collapsible() plus collapsedGroupsByDefault() means every
        // run starts folded, so no body row renders under the headers, and the
        // toggle says so through aria-expanded rather than through a label.
        const toggles = wrapper.findAll('[data-slot="table-group-toggle"]');
        expect(toggles).toHaveLength(3);
        expect(toggles[0]!.attributes("aria-expanded")).toBe("false");
        expect(toggles[0]!.attributes("aria-label")).toBe("Toggle Role: owner");
    },

    "nodes/table-selection.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-selection.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // ADR-0040 S1: the checkbox column exists with no bulk action in sight,
        // because the table asked for one.
        expect(wrapper.find('[data-slot="table-select-page"]').exists()).toBe(true);

        // ADR-0040 S2: three rows, and the one the predicate refused renders no
        // checkbox at all rather than a disabled one, matching v5.
        expect(wrapper.findAll("tbody tr")).toHaveLength(3);
        expect(wrapper.findAll('[data-slot="table-select-row"]')).toHaveLength(2);

        // ADR-0040 S1: the selection-carrying plain action stays mounted and
        // disables itself while nothing is selected.
        const action = wrapper.get('[data-slot="bulk-action"]');
        expect(action.text()).toContain("Archive selected");
        expect(action.attributes("disabled")).toBeDefined();
    },

    "nodes/action-modal-content.json": () => {
        const node = loadFixture<OrielNode>("nodes/action-modal-content.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // Like every modal action, only the trigger renders inline; the content
        // and footer slots travel with the node and are drawn by the host.
        expect(wrapper.get("button").text()).toBe("Edit user");
        expect(node.slots?.["modal-content"]).toHaveLength(1);
        expect(node.slots?.["modal-content-footer"]).toHaveLength(1);
    },

    "nodes/action-modal-footer-actions.json": () => {
        const node = loadFixture<OrielNode>("nodes/action-modal-footer-actions.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.get("button").text()).toBe("Publish");
        expect(node.slots?.["modal-footer-actions"]).toHaveLength(1);
    },

    "nodes/action-slide-over.json": () => {
        const node = loadFixture<OrielNode>("nodes/action-slide-over.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.get("button").text()).toBe("Edit settings");
        expect((node.props?.modal as { slideOver?: boolean }).slideOver).toBe(true);
    },

    "nodes/date-picker.json": () => {
        const node = loadFixture<OrielNode>("nodes/date-picker.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // native false elects the vendored calendar: no native date input, a
        // popover trigger showing the placeholder.
        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Birthday");
        expect(wrapper.find('input[type="date"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="popover-trigger"]').exists()).toBe(true);
        expect(wrapper.text()).toContain("Select a date");
    },

    "nodes/radio.json": () => {
        const node = loadFixture<OrielNode>("nodes/radio.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Plan");
        expect(wrapper.findAll('[data-slot="radio-group-item"]')).toHaveLength(2);
        expect(wrapper.text()).toContain("For power users");
    },

    "nodes/select-create-another.json": () => {
        const node = loadFixture<OrielNode>("nodes/select-create-another.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // ADR-0093. The affordance the reader sees first is unchanged; the
        // second submit lives inside the modal, which opens from this trigger.
        expect(wrapper.find("[data-oriel-select-create]").exists()).toBe(true);
        expect((node.props?.createOption as { createAnotherLabel?: string }).createAnotherLabel).toBe("Create & create another");
    },

    "nodes/morph-to-select.json": () => {
        const node = loadFixture<OrielNode>("nodes/morph-to-select.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // ADR-0092: the builder adds no node type, so what this asserts is that
        // two SHIPPED types draw it — a fieldset with two selects inside.
        const fieldset = wrapper.get("fieldset");
        expect(fieldset.text()).toContain("Assigned to");
        expect(wrapper.findAll('[data-oriel-select]')).toHaveLength(2);
        // The empty state: no type chosen, so the record selector is disabled.
        expect(wrapper.get('[data-oriel-select="assignable_id"]').attributes("disabled")).toBeDefined();
        expect(wrapper.get('[data-oriel-select="assignable_type"]').attributes("disabled")).toBeUndefined();
    },

    "nodes/toggle-buttons.json": () => {
        const node = loadFixture<OrielNode>("nodes/toggle-buttons.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // Single-select, so the container is a radiogroup and the controls are
        // real radios, which is what separates this from a row of toggles.
        const group = wrapper.get('[data-slot="toggle-buttons"]');
        expect(group.attributes("role")).toBe("radiogroup");
        expect(wrapper.findAll('input[type="radio"]')).toHaveLength(3);
        expect((wrapper.get('[data-oriel-toggle-button="draft"]').element as HTMLElement).dataset.state).toBe("on");
        expect((wrapper.get('[data-oriel-toggle-button="published"]').element as HTMLElement).dataset.state).toBe("off");
        expect(wrapper.text()).toContain("In review");
    },

    "nodes/toggle-buttons-multiple.json": () => {
        const node = loadFixture<OrielNode>("nodes/toggle-buttons-multiple.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // multiple() moves the container off radiogroup, because a group of
        // independent choices is not a radio group.
        expect(wrapper.get('[data-slot="toggle-buttons"]').attributes("role")).toBe("group");
        expect(wrapper.findAll('input[type="checkbox"]')).toHaveLength(3);
        expect((wrapper.get('[data-oriel-toggle-button="email"]').element as HTMLElement).dataset.state).toBe("on");
    },

    "nodes/checkbox-list.json": () => {
        const node = loadFixture<OrielNode>("nodes/checkbox-list.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Interests");
        const boxes = wrapper.findAll('[data-slot="checkbox"]');
        expect(boxes).toHaveLength(3);
        // default ["news"] seeds the first option checked.
        expect(boxes[0]!.attributes("aria-checked")).toBe("true");
    },

    // ADR-0027 D6. searchable() and bulkToggleable() land together because
    // toggleAllCheckboxes() operates over the same filtered view a reader sees.
    "nodes/checkbox-list-searchable.json": async () => {
        const node = loadFixture<OrielNode>("nodes/checkbox-list-searchable.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // searchable: the filter box carries the wire's own accessible name.
        // The positive control for the narrowing assertion below is right
        // here: every option renders before a query is typed.
        const search = wrapper.find('input[aria-label="Start typing to search…"]');
        expect(search.exists()).toBe(true);
        expect(wrapper.findAll('[data-slot="checkbox"]')).toHaveLength(3);

        // bulkToggleable: the pair renders, labelled from the wire's translations.
        const buttonText = () => wrapper.findAll("button").map((button) => button.text());
        expect(buttonText()).toContain("Select all");
        expect(buttonText()).toContain("Deselect all");

        // Typing narrows the rendered options to the ones matching the label,
        // case-insensitively. The options are already on the wire, so this is
        // client-side filtering with no request involved.
        await search.setValue("vu");
        expect(wrapper.findAll('[data-slot="checkbox"]')).toHaveLength(1);
        expect(wrapper.text()).toContain("Vue");
        expect(wrapper.text()).not.toContain("PHP");

        // *** THE LOAD-BEARING ASSERTION ***: select-all under this filter
        // reaches only the option the reader can see. A naive "select every
        // option" implementation looks identical until this exact moment: PHP
        // and Rust would come back checked once the filter clears. (The full
        // scoping matrix, including a pre-existing selection the filter hides,
        // is driven directly in tests/checkboxListBulkToggle.test.ts.)
        const selectAll = wrapper.findAll("button").find((button) => button.text() === "Select all");
        await selectAll!.trigger("click");
        await search.setValue("");
        const boxes = wrapper.findAll('[data-slot="checkbox"]');
        expect(boxes).toHaveLength(3);
        expect(boxes.map((box) => box.attributes("aria-checked"))).toEqual(["false", "true", "false"]);

        // A query matching nothing shows the wire's own no-results translation
        // instead of an empty grid with no explanation.
        await search.setValue("golang");
        expect(wrapper.findAll('[data-slot="checkbox"]')).toHaveLength(0);
        expect(wrapper.text()).toContain("No results found");
    },

    "nodes/tags-input.json": () => {
        const node = loadFixture<OrielNode>("nodes/tags-input.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Skills");
        // The suggestions ride a listbox that reka opens on focus, so a static
        // mount shows the input rather than the options; assert the input renders.
        // Filtering and commit behaviour are covered by the useTagsCombobox unit
        // tests and the playground browser suite.
        expect(wrapper.find('input[placeholder="Add a skill"]').exists()).toBe(true);
    },

    "nodes/file-upload.json": () => {
        const node = loadFixture<OrielNode>("nodes/file-upload.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });
        const input = wrapper.find("input[type=file]");

        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Avatar");
        // The real input is the control, not an ornament: it is present, it is
        // not multiple, and the wire's accepted types narrow the picker.
        expect(input.exists()).toBe(true);
        expect(input.attributes("multiple")).toBeUndefined();
        expect(input.attributes("accept")).toBe("image/png,image/jpeg");
        expect(wrapper.find('[data-slot="oriel-file-drop"]').exists()).toBe(true);
    },

    "nodes/file-upload-multiple.json": () => {
        const node = loadFixture<OrielNode>("nodes/file-upload-multiple.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find("input[type=file]").attributes("multiple")).toBeDefined();
    },

    "nodes/key-value.json": () => {
        const node = loadFixture<OrielNode>("nodes/key-value.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Metadata");
        const keys = wrapper.findAll('[aria-label="Property"]');
        expect(keys).toHaveLength(1);
        expect((keys[0]!.element as HTMLInputElement).value).toBe("role");
        // reorderable adds the grip.
        expect(wrapper.find('[aria-label="Reorder row"]').exists()).toBe(true);

        // editableKeys, editableValues, addable, and deletable are all ABSENT
        // here and must read TRUE, their v5 default: the row's key and value
        // stay editable (never readonly), the add button renders with the
        // wire's own label, and the remove button renders too. This is the
        // positive control the "nodes/key-value-locked.json" suppressions
        // below need: both buttons DO appear under the true default.
        expect(keys[0]!.attributes("readonly")).toBeUndefined();
        expect(wrapper.find('[aria-label="Detail"]').attributes("readonly")).toBeUndefined();
        expect(wrapper.findAll("button").map((button) => button.text())).toContain("Add property");
        expect(wrapper.find('[aria-label="Remove row"]').exists()).toBe(true);
    },

    // ADR-0027 D8 amendment. editableKeys(false) renders the key input
    // READONLY rather than disabled, so a keyboard reader stays able to reach
    // and hear it; addable(false)/deletable(false) drop their buttons
    // entirely. This fixture seeds no rows and offers no way to add one (the
    // wire's own "permanently empty, fully locked" shape), so what is
    // observable here is addable's suppression; editableKeys/editableValues/
    // deletable's effect on an actual row is asserted directly against the
    // adapter (with a seeded row) in tests/form-field-wave.test.ts, where the
    // positive control (the true default leaves a row editable) sits beside it.
    "nodes/key-value-locked.json": () => {
        const node = loadFixture<OrielNode>("nodes/key-value-locked.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Limits");

        // No default rows and addable: false, so there is no button at all:
        // nothing to add. The positive control (the button DOES render under
        // its true default) is the "nodes/key-value.json" case above.
        expect(wrapper.findAll("button")).toHaveLength(0);
        expect(wrapper.findAll("input")).toHaveLength(0);
    },

    "nodes/rule-builder.json": () => {
        const node = loadFixture<OrielNode>("nodes/rule-builder.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // An empty tree says so, and offers both ways to start one. The
        // fixture's maxNestingDepth is 2, so the root list (level 1) may hold an
        // `or` node and the groups inside it may not — the add-group affordance
        // exists here for exactly that reason.
        expect(wrapper.find('[data-slot="oriel-rule-builder-empty"]').text()).toBe("No rules yet.");
        expect(wrapper.find('[data-slot="oriel-rule-add"]').text()).toContain("Add rule");
        expect(wrapper.find('[data-slot="oriel-rule-add-group"]').text()).toContain("Add rule group");

        // Nothing incomplete yet, which is the positive control's other half:
        // the marker below only means something because it is absent here.
        expect(wrapper.find('[data-slot="oriel-rule-builder-incomplete"]').exists()).toBe(false);

        // The constraint picker's layout levers reach the menu. The fixture
        // declares columns only; the width on the wire is the SERVER's
        // derivation from that count, which is the half a client-side default
        // would hide (tests/ruleBuilderPicker.test.ts owns the rest).
        expect(node.props?.constraintPickerColumns).toBe(2);
        expect(node.props?.constraintPickerWidth).toBe("md");
    },

    "nodes/builder.json": () => {
        const node = loadFixture<OrielNode>("nodes/builder.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Page content");

        // Two stored blocks of DIFFERENT types, each rendering its own type's
        // field subtree with the defaults the server resolved for it.
        const items = wrapper.findAll('[data-slot="oriel-builder-item"]');
        expect(items).toHaveLength(2);
        expect(items.map((item) => item.attributes("data-block-type"))).toEqual(["heading", "paragraph"]);
        expect((items[0]!.find("input").element as HTMLInputElement).value).toBe("Welcome aboard");
        expect((items[1]!.find("textarea").element as HTMLTextAreaElement).value).toBe(
            "Everything you need is on this page.",
        );

        // The heading is the block's label plus its position, v5's shape.
        expect(wrapper.findAll('[data-slot="oriel-builder-item-label"]').map((label) => label.text())).toEqual([
            "Heading 1",
            "Paragraph 2",
        ]);

        // The templates are blueprints, not content: two of them, and neither
        // renders as a third block.
        expect(wrapper.find('[data-slot="oriel-builder-add"]').exists()).toBe(true);
    },

    "nodes/builder-chrome.json": () => {
        const node = loadFixture<OrielNode>("nodes/builder-chrome.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // Each opted-in control is present and named from the translations bag.
        expect(wrapper.find('[aria-label="Reorder block 1"]').exists()).toBe(true);
        expect(wrapper.find('[aria-label="Duplicate block 1"]').exists()).toBe(true);
        expect(wrapper.find('[aria-label="Collapse block 1"]').exists()).toBe(true);
        expect(wrapper.find('[aria-label="Remove block 2"]').exists()).toBe(true);

        // A derived label (Str::headline over the block name) and an authored one
        // sit side by side.
        expect(wrapper.findAll('[data-slot="oriel-builder-item-label"]').map((label) => label.text())).toEqual([
            "Hero banner 1",
            "Pull Quote 2",
        ]);

        // Per-block columns() reaches the block's own field container.
        expect(wrapper.findAll('[data-slot="oriel-builder-item"]')[0]!.html()).toContain("grid");
    },

    "nodes/builder-picker.json": () => {
        // ADR-0063 V2. The class half only: the picker's menu is portalled and
        // opens on interaction, so what a fixture render pins is that the node
        // mounts, the trigger exists, and the levers rode the wire in the shape
        // the adapter reads (builder.test.ts covers the opened menu's classes,
        // and the browser layer owns the painted geometry).
        const node = loadFixture<OrielNode>("nodes/builder-picker.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(node.props?.blockPickerColumns).toEqual({ default: 2, lg: 3 });
        expect(node.props?.blockPickerWidth).toBe("2xl");
        expect(wrapper.find('[data-slot="oriel-builder-add"]').exists()).toBe(true);
    },

    "nodes/builder-unknown-type.json": () => {
        // The dev warning is part of BD5's contract, not noise: the reader is told
        // by the placeholder, and whoever wrote the schema is told here. Asserted
        // rather than silenced.
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

        const node = loadFixture<OrielNode>("nodes/builder-unknown-type.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn.mock.calls[0]![0]).toContain("marquee");
        warn.mockRestore();

        const items = wrapper.findAll('[data-slot="oriel-builder-item"]');
        expect(items).toHaveLength(2);

        // The declared block renders as itself. This is the positive control for
        // the assertion below: "the unknown one is a placeholder" would pass just
        // as happily if the whole field had failed to render.
        expect(items[0]!.attributes("data-unknown-block")).toBeUndefined();
        expect((items[0]!.find("input").element as HTMLInputElement).value).toBe("Still a heading");

        // The stored type this schema no longer declares is NAMED rather than
        // dropped (BD5), read-only, and carries no fields.
        expect(items[1]!.attributes("data-unknown-block")).toBe("true");
        expect(items[1]!.attributes("data-block-type")).toBe("marquee");
        expect(items[1]!.find('[data-slot="oriel-builder-unknown"]').text()).toContain("marquee");
        expect(items[1]!.findAll("input")).toHaveLength(0);
    },

    "nodes/repeater.json": () => {
        const node = loadFixture<OrielNode>("nodes/repeater.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Line items");

        // Two server-expanded items, each rendering its own field subtree with
        // the defaults the server resolved for it.
        const items = wrapper.findAll('[data-slot="oriel-repeater-item"]');
        expect(items).toHaveLength(2);
        expect((items[0]!.find("input").element as HTMLInputElement).value).toBe("Discovery workshop");
        expect((items[1]!.find("input").element as HTMLInputElement).value).toBe("Design sprint");

        // The template is a blueprint, not content: it must not render as a
        // third item, or the reader would see an empty row nobody added.
        expect(wrapper.find('[data-slot="oriel-repeater-add"]').exists()).toBe(true);
    },

    "nodes/repeater-chrome.json": () => {
        const node = loadFixture<OrielNode>("nodes/repeater-chrome.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // itemLabel() resolved per item, server side, against that item's row.
        expect(wrapper.findAll('[data-slot="oriel-repeater-item-label"]').map((label) => label.text()))
            .toEqual(["Kick-off", "Handover"]);

        // Each opted-in control is present and named from the translations bag.
        expect(wrapper.find('[aria-label="Reorder item 1"]').exists()).toBe(true);
        expect(wrapper.find('[aria-label="Duplicate item 1"]').exists()).toBe(true);
        expect(wrapper.find('[aria-label="Collapse item 1"]').exists()).toBe(true);
        expect(wrapper.find('[aria-label="Remove item 2"]').exists()).toBe(true);

        // A field nested inside the item's Grid still renders, which is the
        // nested-prefix case this fixture exists to cover.
        expect(wrapper.findAll("input")).not.toHaveLength(0);
    },

    "nodes/repeater-relationship.json": () => {
        const node = loadFixture<OrielNode>("nodes/repeater-relationship.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The identity is INERT to the rendering, which is the point: two rows
        // that look exactly like a plain repeater's, with the record key riding
        // as data rather than as anything the reader can see (ADR-0067 D1).
        const items = wrapper.findAll('[data-slot="oriel-repeater-item"]');
        expect(items).toHaveLength(2);
        expect((items[0]!.find("input").element as HTMLInputElement).value).toBe("Draft the brief");
        expect((items[1]!.find("input").element as HTMLInputElement).value).toBe("Book the room");

        // The key is DATA, never chrome: it appears nowhere in what the reader
        // sees. The submitted payload is where it does appear, and that is
        // asserted in repeater.test.ts against a real form context.
        expect(wrapper.text()).not.toContain("7");
        expect(wrapper.text()).not.toContain("12");

        // Reordering is drawn, because the fixture declares an order column for
        // it to persist to. Read off the grip's accessible name, which is the
        // control's own identity rather than a wrapper's slot.
        expect(wrapper.findAll('[aria-label^="Reorder item"]')).toHaveLength(2);
    },

    "nodes/repeater-simple.json": () => {
        const node = loadFixture<OrielNode>("nodes/repeater-simple.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // Two bare-value rows, each rendering the ONE field with the value the
        // server resolved for it (ADR-0064 D1).
        const items = wrapper.findAll('[data-slot="oriel-repeater-item"]');
        expect(items).toHaveLength(2);
        expect((items[0]!.find("input").element as HTMLInputElement).value).toBe("ada@example.com");
        expect((items[1]!.find("input").element as HTMLInputElement).value).toBe("grace@example.com");

        // No item header at all — v5's own simple shape — and the field's label
        // rendered sr-only so each row's control keeps its accessible name,
        // which is the half v5 drops.
        expect(wrapper.find('[data-slot="oriel-repeater-item-header"]').exists()).toBe(false);
        const rowLabel = items[0]!.find('[data-slot="field-label"]');
        expect(rowLabel.text()).toContain("Email address");
        expect(rowLabel.classes()).toContain("sr-only");

        expect(wrapper.find('[data-slot="oriel-repeater-add"]').exists()).toBe(true);
    },

    "nodes/repeater-table.json": () => {
        const node = loadFixture<OrielNode>("nodes/repeater-table.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // A semantic table: real th cells under scope=col, one per declared
        // column plus the reorder and actions cells (ADR-0064 D2).
        const headers = wrapper.findAll("th");
        expect(headers).toHaveLength(4);
        expect(headers.every((header) => header.attributes("scope") === "col")).toBe(true);
        expect(headers[1]!.text()).toContain("Item");
        expect(headers[2]!.text()).toContain("Amount");

        // The header asterisk DERIVES from the paired field's own required
        // prop, where v5's markAsRequired() is a second unsynced flag.
        expect(headers[1]!.text()).toContain("*");
        expect(headers[2]!.text()).not.toContain("*");

        // The declared width and alignment land on the header cell.
        expect(headers[2]!.attributes("style")).toContain("width: 8rem");
        expect(headers[2]!.classes()).toContain("text-end");

        // One row per item, each cell rendering its paired field with the
        // server-resolved value and its own label sr-only.
        const rows = wrapper.findAll("tbody tr");
        expect(rows).toHaveLength(2);
        expect((rows[0]!.findAll("td input")[0]!.element as HTMLInputElement).value).toBe("Venue");
        expect((rows[1]!.findAll("td input")[1]!.element as HTMLInputElement).value).toBe("800");
        const cellLabel = rows[0]!.find('[data-slot="field-label"]');
        expect(cellLabel.classes()).toContain("sr-only");

        // reorderable() in table mode: a grip per row, plus the sr-only
        // reorder column heading the chrome bag carries only in this mode.
        expect(rows[0]!.find("[data-oriel-repeater-grip]").exists()).toBe(true);
        expect(headers[0]!.text()).toContain("Reorder");
        expect(headers[3]!.text()).toContain("Actions");
    },

    "pages/profile-form.json": () => {
        const envelope = loadFixture<OrielEnvelope>("pages/profile-form.json");
        const wrapper = mount(OrielRenderer, { props: { envelope } });

        expect(wrapper.find('[data-slot="card-header"]').find("h2").text()).toBe("Your profile");
        expect(wrapper.find("form").exists()).toBe(true);
        expect(wrapper.find('button[type="submit"]').text()).toBe("Save profile");
        // birthday is native (no native flag on the wire), so a native date input renders.
        expect(wrapper.find('input[type="date"]').exists()).toBe(true);
        expect(wrapper.findAll('[data-slot="radio-group-item"]')).toHaveLength(3);
        expect(wrapper.findAll('[data-slot="checkbox"]')).toHaveLength(3);
    },

    "nodes/text-column-tuners.json": () => {
        const node = loadFixture<OrielNode>("nodes/text-column-tuners.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // ADR-0049: weight and size are LITERAL classes, and md would have been
        // text-base; this column asks for lg.
        const name = wrapper.findAll('[data-slot="table-cell-text"]')[0]!;

        expect(name.classes()).toContain("font-semibold");
        expect(name.classes()).toContain("text-lg");

        // The affix icon is decorative: the address beside it is the content.
        const icon = wrapper.find("svg");

        expect(icon.attributes("aria-hidden")).toBe("true");
        expect(icon.classes()).toContain("text-muted-foreground");

        // words() truncates in the renderer, so the full value stays on the wire.
        expect(wrapper.text()).toContain("A long running…");
        expect(wrapper.text()).toContain("Short brief");

        // Two copyable columns, each a real button named from the translation.
        const copyLabels = wrapper.findAll("button")
            .map((button) => button.attributes("aria-label"))
            .filter((label) => label !== undefined && label.startsWith("Copy "));

        expect(copyLabels).toEqual(["Copy Name", "Copy Email", "Copy Name", "Copy Email"]);

        // since: the server's phrase verbatim on first paint (ADR-0049 D1).
        expect(wrapper.text()).toContain("2 hours ago");
        expect(wrapper.text()).toContain("2 days ago");

        // The per-record tooltip is the reka trigger now, never a title.
        const tooltips = wrapper.findAll('[data-slot="table-cell-tooltip"]');

        expect(tooltips).toHaveLength(2);
        expect(tooltips[0]!.attributes("tabindex")).toBe("0");
        expect(tooltips[0]!.attributes("title")).toBeUndefined();

        wrapper.unmount();
    },

    "nodes/text-entry-tuners.json": () => {
        const node = loadFixture<OrielNode>("nodes/text-entry-tuners.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The same tuners on an entry as on a column, through the same cell.
        const bodies = wrapper.findAll('[data-slot="table-cell-text"]');

        expect(bodies[0]!.classes()).toContain("font-semibold");
        expect(bodies[0]!.classes()).toContain("text-lg");
        expect(wrapper.find("svg").exists()).toBe(true);
        expect(wrapper.find("button").attributes("aria-label")).toBe("Copy Email");
        expect(wrapper.text()).toContain("A long running…");
        expect(wrapper.text()).toContain("2 hours ago");

        wrapper.unmount();
    },

    "nodes/image-stacked.json": () => {
        const node = loadFixture<OrielNode>("nodes/image-stacked.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const stacks = wrapper.findAll('[data-slot="table-image-stack"]');

        expect(stacks).toHaveLength(2);
        expect(stacks[0]!.classes()).toContain("-space-x-2");

        const avatars = stacks[0]!.findAll("img");

        expect(avatars).toHaveLength(3);
        // Every image keeps its OWN alt, and the ring is the app surface colour
        // so the overlap reads in both light and dark.
        expect(avatars.map((image) => image.attributes("alt")))
            .toEqual(["Member ana", "Member ben", "Member cleo"]);
        expect(avatars[0]!.classes()).toContain("ring-2");
        expect(avatars[0]!.classes()).toContain("ring-background");

        // The "+N" is the last sibling of the same row, so it overlaps too.
        const overflow = stacks[0]!.find('[data-slot="table-image-stack-overflow"]');

        expect(overflow.text()).toBe("+2");
        expect(stacks[0]!.element.lastElementChild).toBe(overflow.element);

        // The second team had no overflow, and the unstacked logo column still
        // renders one plain img.
        expect(stacks[1]!.find('[data-slot="table-image-stack-overflow"]').exists()).toBe(false);
        expect(wrapper.findAll('img[alt="Logo"]')).toHaveLength(2);
    },

    "nodes/repeatable-entry-grid.json": () => {
        const node = loadFixture<OrielNode>("nodes/repeatable-entry-grid.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const groups = wrapper.findAll('[data-slot="repeatable-entry-items"]');

        expect(groups).toHaveLength(2);

        // grid: 2 tracks from sm up, stacked below it. contained is ABSENT here
        // and must still read as TRUE (the ADR-0049 breaking default), so the
        // items are cards.
        expect(groups[0]!.classes()).toContain("sm:grid-cols-2");
        expect(groups[0]!.classes()).toContain("[&>*]:rounded-xl");
        expect(groups[0]!.findAll('[data-slot="stack"]')).toHaveLength(3);

        // contained: false is the only way to reach the plain divided rows.
        expect(groups[1]!.classes()).not.toContain("[&>*]:rounded-xl");
        expect(groups[1]!.classes()).toContain("divide-y");
    },

    "nodes/date-time-picker.json": () => {
        const node = loadFixture<OrielNode>("nodes/date-time-picker.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // native false elects the vendored calendar: no native datetime input, a
        // popover trigger showing the placeholder and named by the label. The
        // panel itself (calendar plus time units) is portalled and only exists
        // once open, so its composition is asserted in datetime-color-hidden.
        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Appointment");
        expect(wrapper.find('input[type="datetime-local"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="popover-trigger"]').attributes("aria-label")).toBe("Appointment");
        expect(wrapper.text()).toContain("Select a date and time");
    },

    "nodes/time-picker.json": () => {
        const node = loadFixture<OrielNode>("nodes/time-picker.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Time slot");
        // native is ABSENT here and must read TRUE, which is v5's own default for
        // this field: the native control renders, and the vendored unit inputs do
        // not.
        const input = wrapper.find('input[type="time"]');
        expect(input.exists()).toBe(true);
        expect(wrapper.findAll('input[type="number"]')).toHaveLength(0);
        // minutesStep 15 with the seconds hidden is step="900" seconds, v5's own
        // derivation.
        expect(input.attributes("step")).toBe("900");
    },

    "nodes/color-picker.json": () => {
        const node = loadFixture<OrielNode>("nodes/color-picker.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Brand color");
        // The declared rgba default rides the text input verbatim, while the
        // native swatch shows the same colour as the hex it can speak.
        expect((wrapper.find('input[data-slot="input"]').element as HTMLInputElement).value).toBe("rgba(15, 23, 42, 0.9)");
        const swatch = wrapper.find('[data-slot="color-swatch"]');
        expect(swatch.attributes("type")).toBe("color");
        expect(swatch.attributes("value")).toBe("#0f172a");
        // The swatch is a second control in one field, so it carries its own
        // accessible name (an unnamed colour input fails axe).
        expect(swatch.attributes("aria-label")).toBe("Brand color picker");
    },

    // ADR-0076. Country carries NO node of its own: the fixture's type is
    // `select`, which is the record's own claim made checkable — if a country
    // node ever appeared, this test would be looking at the wrong component.
    "nodes/country.json": () => {
        const node = loadFixture<OrielNode>("nodes/country.json");
        expect(node.type).toBe("select");

        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Country");

        // The contract this fixture exists to pin: uppercase ISO 3166-1 alpha-2
        // codes as VALUES with localized names as labels, ordered by label
        // rather than by code. The value is what the FormRequest writes its
        // Rule::in() against, so it is the half that must not drift.
        expect(node.props?.options).toEqual([
            { value: "AU", label: "Australia" },
            { value: "NZ", label: "New Zealand" },
            { value: "GB", label: "United Kingdom" },
        ]);

        // And it renders through the Select adapter, combobox and all, rather
        // than through anything country-shaped.
        expect(wrapper.find('[data-slot="field"]').exists()).toBe(true);
        expect(wrapper.html()).toContain("Select a country");
    },

    "nodes/currency.json": () => {
        const node = loadFixture<OrielNode>("nodes/currency.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Amount");
        // The library is an optional peer loaded through an async chunk, so what
        // renders synchronously here is the Suspense fallback. The assertion that
        // matters at this layer is that the DECIMAL STRING is what the field
        // holds — never the formatted display string the wire never carries.
        const input = wrapper.find("input");
        expect((input.element as HTMLInputElement).value).toBe("1234.50");
        expect(input.attributes("inputmode")).toBe("decimal");
    },

    "nodes/phone.json": () => {
        const node = loadFixture<OrielNode>("nodes/phone.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Phone");

        // The picker is the platform's own select (ADR-0049 ColorPicker
        // precedent), carrying its own accessible name because the field label
        // already names the number input.
        // The vendored NativeSelect sets its own data-slot on the element
        // AFTER spreading $attrs, so it wins over one passed in; the vendored
        // name is what is stable to select on.
        const picker = wrapper.find('select[data-slot="native-select"]');
        expect(picker.attributes("aria-label")).toBe("Phone country calling code");
        expect(picker.findAll("option")).toHaveLength(3);
        expect(picker.findAll("option")[1]?.text()).toBe("New Zealand (+64)");

        // defaultCountry selects NZ even with no value present.
        expect((picker.element as HTMLSelectElement).value).toBe("NZ");

        const national = wrapper.find('input[data-slot="phone-national"]');
        expect(national.attributes("type")).toBe("tel");
        expect(national.attributes("inputmode")).toBe("tel");
    },

    "nodes/hidden.json": () => {
        const node = loadFixture<OrielNode>("nodes/hidden.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const input = wrapper.find('input[type="hidden"]');
        expect(input.attributes("name")).toBe("token");
        expect((input.element as HTMLInputElement).value).toBe("csrf-abc123");
        // No field wrapper, no label, no helper text: core refuses label() and
        // helperText() on this field, so there is nothing here to draw.
        expect(wrapper.find('[data-slot="field"]').exists()).toBe(false);
        expect(wrapper.find("label").exists()).toBe(false);
    },
};

describe("fixture rendering", () => {
    for (const [fixture, assertion] of Object.entries(fixtureAssertions)) {
        it(`renders ${fixture}`, assertion);
    }


    it("keeps a fold per group when one is unfolded", async () => {
        // The positive control the doctrine requires beside the suppression
        // above: "no rows render" passes just as happily on a table that renders
        // nothing at all, so unfolding one group has to bring its own rows back
        // and only its own.
        const node = loadFixture<OrielNode>("nodes/table-record-groups.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        await wrapper.findAll('[data-slot="table-group-toggle"]')[0]!.trigger("click");

        // The two owner rows join the three headers, and the other two runs stay
        // folded, so the fold is per group rather than global.
        expect(wrapper.findAll("tbody tr")).toHaveLength(5);
        expect(wrapper.text()).toContain("Ada Lovelace");
        expect(wrapper.text()).toContain("Grace Hopper");
        expect(wrapper.text()).not.toContain("Alan Turing");

        const toggles = wrapper.findAll('[data-slot="table-group-toggle"]');
        expect(toggles[0]!.attributes("aria-expanded")).toBe("true");
        expect(toggles[1]!.attributes("aria-expanded")).toBe("false");
    });

    it("has a rendering test for every fixture", () => {
        const missing = fixtureFiles().filter(
            (fixture) => !(fixture in fixtureAssertions),
        );

        expect(missing, "fixtures without a rendering test").toEqual([]);
    });
});
