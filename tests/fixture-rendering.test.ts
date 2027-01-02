import { flushPromises, mount } from "@vue/test-utils";
import { Check, CircleX } from "@lucide/vue";
import { computed, defineComponent, h, nextTick, type PropType } from "vue";
import { expect, it, vi } from "vitest";
import { resetViewport } from "@/composables/orielViewport";

// Stubbed so fixture rendering stays hermetic: OrielForm builds an Inertia form. The
// custom-field assertion reads the form the field wrote into, so each stub is captured.
const hoisted = vi.hoisted(() => ({ forms: [] as unknown[], visit: vi.fn(), post: vi.fn() }));

// chart.js needs a 2D canvas context, which happy-dom lacks, so an imported chart would log
// "Failed to create chart" into whichever test was running. These tests assert everything
// around the canvas, so the library is held back.
vi.mock("@/lib/chart", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/chart")>()),
    loadChart: () => new Promise(() => {}),
}));

vi.mock("@inertiajs/vue3", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@inertiajs/vue3")>();
    const { makeStubForm } = await import("./oriel-form-stub");

    return {
        // The real Deferred and WhenVisible, not stubs: their arrival logic is not this repo's.
        // Both mount hermetically because `usePage()` reads a module-level ref that is undefined
        // with no Inertia app, the not-arrived state of a first paint.
        Deferred: actual.Deferred,
        WhenVisible: actual.WhenVisible,
        // The real Link: a sub navigation's items are anchors it draws.
        Link: actual.Link,
        useForm: (method: string, url: string, data: Record<string, unknown>) => {
            const form = makeStubForm(method, url, data);
            hoisted.forms.push(form);

            return form;
        },
        // A select with an optionsUrl makes the non-visit GET, and components reading the shared
        // bag reach usePage; both stay hermetic.
        http: { getClient: () => ({ request: () => Promise.resolve({ status: 200, data: "[]", headers: {} }) }) },
        usePage: () => ({ props: {} }),
        // A row action's click visits; the per-row url fixture reads the visit it makes.
        router: { visit: hoisted.visit, post: hoisted.post, on: () => () => undefined },
    };
});

import type { OrielEnvelope, OrielNode } from "@/index";
import { OrielNodeRenderer, OrielRenderer } from "@/index";
import OrielToastActions from "@/components/toast/OrielToastActions.vue";
import { Card } from "@/components/ui/card";
import { orielEnvelopePropKey, orielRegionNameKey, orielRegionsKey } from "@/composables/orielPage";
import { orielDeferredKey, type OrielDeferredRegistry } from "@/composables/orielDeferred";
import { ref as vueRef } from "vue";
import { createDefaultRegistry, registryKey } from "@/registry";
import { useOrielField, useOrielModals } from "@/index";
import type { StubForm } from "./oriel-form-stub";
import { activeOrielPolls } from "@/composables/orielPoll";
import { type RowActionNode, substituteRowActionKey } from "@/lib/rowActions";
import { accessibleName, visibleText } from "./accessible-name";
import { consoleSpies } from "./console-guard";
import { describeWithFixtures, fixtureFiles, loadFixture } from "./fixtures";
import { supportCssSupports } from "./slider-support";



/**
 * A recording stand-in for the page's deferred-loading registry, so a withheld fixture mounts as
 * inside OrielPage and its ask is visible.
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

/** The tasks table a page serves under `regions.tasks`. Hand-built: no envelope carries it. */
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
 * One assertion per fixture, keyed by path under the fixtures dir. The coverage guard below
 * fails when a fixture has no entry here.
 */
const fixtureAssertions: Record<string, () => void | Promise<void>> = {
    // An application-owned type: Oriel owns the fixture because the holder is Oriel's class, and
    // no core registry resolves the type. Both halves: the shipped registry lands the node on the
    // tolerant fallback (pinning the notice composition); with the application's component
    // registered the props arrive verbatim.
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

    // The table cell twin of the hatch: each custom column draws its application component with
    // the cell state as `value`, the row's key as `rowKey` and the per record props beside them,
    // and an unregistered name lands on the same loud notice as a custom node.
    "nodes/custom-column.json": async () => {
        const node = loadFixture<OrielNode>("nodes/custom-column.json");

        const unregistered = mount(OrielNodeRenderer, { props: { node } });
        await flushPromises();

        expect(unregistered.findAll("[data-oriel-unknown-type]").map((notice) => notice.attributes("data-oriel-unknown-type")))
            .toEqual(["acme:progress-bar", "acme:level-dots", "acme:progress-bar", "acme:level-dots"]);
        expect(consoleSpies.warn).toHaveBeenCalledWith('[oriel] Unknown component type "acme:progress-bar".');
        consoleSpies.warn.mockClear();

        const ProgressBar = defineComponent({
            name: "ProgressBar",
            props: {
                value: { type: Number, default: 0 },
                rowKey: { type: String, default: "" },
                max: { type: Number, default: 100 },
            },
            setup: (props) => () =>
                h("progress", { "data-slot": "acme-progress", "data-row": props.rowKey, value: props.value, max: props.max }),
        });
        const LevelDots = defineComponent({
            name: "LevelDots",
            props: {
                value: { type: Number, default: 0 },
                rowKey: { type: String, default: "" },
                label: { type: String, default: "" },
                of: { type: Number, default: 0 },
            },
            setup: (props) => () =>
                h("span", { "data-slot": "acme-dots", "data-row": props.rowKey }, `${props.label}: ${props.value}/${props.of}`),
        });

        const registered = mount(OrielNodeRenderer, {
            props: { node },
            global: {
                provide: {
                    [registryKey as symbol]: computed(() =>
                        createDefaultRegistry({ "acme:progress-bar": ProgressBar, "acme:level-dots": LevelDots }),
                    ),
                },
            },
        });

        const bars = registered.findAll('[data-slot="acme-progress"]');
        expect(bars.map((bar) => [bar.attributes("data-row"), bar.attributes("value"), bar.attributes("max")]))
            .toEqual([["1", "40", "100"], ["2", "100", "100"]]);

        const dots = registered.findAll('[data-slot="acme-dots"]');
        expect(dots.map((cell) => [cell.attributes("data-row"), cell.text()])).toEqual([["1", "Slate stock: 2/5"], ["2", "Amber stock: 5/5"]]);

        // The per record tooltip rides a focusable trigger around the component.
        expect(registered.findAll('[data-slot="table-cell-tooltip"]').length).toBe(2);
        expect(registered.find("[data-oriel-unknown-type]").exists()).toBe(false);
    },

    // The field half of the hatch. A display node only has to arrive; a field has to bind, so it
    // is mounted inside a real OrielForm under an application component that calls
    // `useOrielField()`. Three halves of the leaf contract: the structured default seeds the
    // form under the field's one name, a write reaches the same key, and the form's error for
    // that key surfaces on the component.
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
                    // The resolver reads the node, as every core field's does. One that ignores its
                    // argument seeds the empty value over the one the server sent.
                    "acme:address": {
                        component: AddressField,
                        fieldDefault: (node) => (node.props?.default as Record<string, string> | undefined) ?? {},
                    },
                }),
            },
        });

        // Positive control for everything below: the application's component rendered, not the
        // tolerant fallback.
        expect(wrapper.find('[data-slot="acme-address"]').exists()).toBe(true);
        expect(wrapper.find("label").text()).toBe("Postal address");

        // The default reached the form under ONE name: `address` holds the whole object and no
        // `address.city` key exists in the form's state.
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
        expect(badge.text()).toBe("Rendered by @orielphp/vue3");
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

    // A Grid of tiles and nothing more: three cards in one grid, no container node between.
    "nodes/stat.json": () => {
        const node = loadFixture<OrielNode>("nodes/stat.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const tiles = wrapper.findAll('[data-slot="stat"]');
        expect(tiles).toHaveLength(3);
        // A bare columns(3) means three from lg up, one below, so a stats row stacks on a phone.
        expect(wrapper.find(".grid").classes()).toEqual(expect.arrayContaining(["grid", "grid-cols-1", "lg:grid-cols-3"]));

        expect(tiles[0]?.find('[data-slot="stat-label"]').text()).toBe("Open projects");
        expect(tiles[0]?.find('[data-slot="stat-value"]').text()).toBe("42");
        expect(tiles[0]?.find('[data-slot="stat-description"]').text()).toBe("7% more than last month");

        // A url wraps the VALUE rather than the card, so a tile that also
        // carried an action would not nest two interactive controls.
        const linked = tiles[0]?.find('[data-slot="stat-value"]');
        expect(linked?.element.tagName).toBe("A");
        expect(linked?.attributes("href")).toBe("/projects?status=active");

        // The sparkline canvas is decorative, as in v5.
        expect(tiles[0]?.find('[data-slot="stat-chart"] canvas').attributes("aria-hidden")).toBe("true");

        // The third tile carries neither, so the optional chrome is omitted, not rendered empty.
        expect(tiles[2]?.find('[data-slot="stat-description"]').exists()).toBe(false);
        expect(tiles[2]?.find('[data-slot="stat-chart"]').exists()).toBe(false);
        expect(tiles[2]?.find('[data-slot="stat-value"]').element.tagName).toBe("P");
    },

    // The canvas carries the short description and the disclosure the long one. The table is
    // asserted, not the canvas, which has no assertable content.
    "nodes/chart.json": () => {
        const node = loadFixture<OrielNode>("nodes/chart.json");

        // Mounted inside a region, the only place a polling widget is legal (the server refuses
        // one elsewhere). The unmount at the end stops its timer, the disposal path the poll
        // relies on.
        const wrapper = mount(OrielNodeRenderer, {
            props: { node },
            global: { provide: { [orielRegionNameKey as symbol]: "live" } },
        });

        expect(wrapper.find('[data-slot="chart-heading"]').text()).toBe("Projects created");

        const canvas = wrapper.find("canvas");
        expect(canvas.attributes("role")).toBe("img");
        expect(canvas.attributes("aria-label")).toBe("Projects created. The last six months.");

        const rows = wrapper.findAll('[data-slot="chart-table"] tbody tr');
        expect(rows).toHaveLength(6);
        expect(rows[0]?.text()).toContain("March");
        expect(rows.map((row) => row.findAll("td")[0]?.text())).toEqual(["4", "9", "7", "12", "11", "15"]);
        expect(rows.map((row) => row.findAll("td")[1]?.text())).toEqual(["1", "2", "2", "3", "5", "4"]);

        const heads = wrapper.findAll('[data-slot="chart-table"] thead th');
        expect(heads.map((head) => head.text())).toEqual(["Label", "Created", "Archived"]);

        expect(activeOrielPolls()).toEqual({ "regions.live": 30000 });
        wrapper.unmount();
        expect(activeOrielPolls()).toEqual({});
    },

    // The same withheld section inside a page form: the form holds its submit and asks for the
    // section rather than posting without it.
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

    // A section bound to a relation draws as any section; its field is named under the relation,
    // which is the form's key for it.
    "nodes/section-relationship.json": () => {
        const node = loadFixture<OrielNode>("nodes/section-relationship.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });

        expect(wrapper.find('form [data-slot="card-title"]').text()).toContain("Team");
        expect(wrapper.findAll("label").map((label) => label.text().trim())).toEqual(["Name", "Team name"]);
        expect(currentStubForm().data()).toEqual({ name: "", "team.name": "" });
        wrapper.unmount();
    },

    // A withheld section keeps its header and slots and draws the region skeleton where its
    // content will land.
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

        // A bare icon is the only content, so it is named rather than hidden, unlike every icon
        // beside words.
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
        // As in v5: CSS multi-column from the sm breakpoint up, which flows column-major without a
        // row count.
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

        // As in v5, the icon rides the shared container chrome in a tinted disc.
        const disc = wrapper.find("[data-oriel-empty-state-icon]");
        expect(disc.classes()).toContain("rounded-full");
        expect(disc.find("svg").attributes("aria-hidden")).toBe("true");
        expect(disc.find("svg").classes()).toContain("text-info!");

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
        expect(icon.classes()).toContain("text-warning-text!");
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

    "nodes/section-chrome.json": () => {
        const node = loadFixture<OrielNode>("nodes/section-chrome.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // compact is the vendored card's own size, not a second padding scale.
        const card = wrapper.find('[data-slot="card"]');
        expect(card.attributes("data-size")).toBe("sm");
        expect(card.classes()).toContain("bg-muted/40");
        expect(card.classes()).toContain("rounded-lg");
        // secondary REPLACES the card's own fill rather than layering over it: the class merge
        // resolves the background conflict in the override's favour, so the muted surface shows.
        expect(card.classes()).not.toContain("bg-card");

        // The header icon is decorative and sized from the wire.
        const icon = wrapper.find('[data-slot="card-header"] svg[aria-hidden="true"]');
        expect(icon.exists()).toBe(true);
        expect(icon.classes()).toContain("text-info!");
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

    "nodes/sub-navigation.json": () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: loadFixture<OrielNode>("nodes/sub-navigation.json") } });

        expect(wrapper.find('[data-slot="sub-navigation"]').attributes("data-position")).toBe("start");
        expect(wrapper.findAll('[data-slot="sub-navigation-item"]')).toHaveLength(3);
        expect(wrapper.findAll('[aria-current="page"]').map((link) => link.text())).toEqual(["Edit"]);
    },
    "nodes/sub-navigation-top.json": () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: loadFixture<OrielNode>("nodes/sub-navigation-top.json") } });

        expect(wrapper.find('[data-slot="sub-navigation"]').attributes("data-position")).toBe("top");
        expect(wrapper.findAll('[data-slot="sub-navigation-item"]')).toHaveLength(3);
        expect(wrapper.findAll('[aria-current="page"]').map((link) => link.text())).toEqual(["Edit"]);
    },
    "nodes/sub-navigation-end.json": () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: loadFixture<OrielNode>("nodes/sub-navigation-end.json") } });

        expect(wrapper.find('[data-slot="sub-navigation"]').attributes("data-position")).toBe("end");
        expect(wrapper.findAll('[data-slot="sub-navigation-item"]')).toHaveLength(3);
        expect(wrapper.findAll('[aria-current="page"]').map((link) => link.text())).toEqual(["Edit"]);
    },
    "nodes/repeater-live-items.json": () => {
        // liveItems changes no drawing: the add, delete, clone and reorder send the field's own
        // round trip, asserted in form-scope.test.ts.
        const wrapper = mount(OrielNodeRenderer, { props: { node: { type: "form", props: { action: "/x" }, children: [loadFixture<OrielNode>("nodes/repeater-live-items.json")] } } });

        expect(wrapper.findAll("button").some((button) => button.text() === "Add item")).toBe(true);
    },
    "nodes/section-uncontained.json": () => {
        const node = loadFixture<OrielNode>("nodes/section-uncontained.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const card = wrapper.find('[data-slot="card"]');
        expect(card.classes()).toContain("bg-transparent");
        expect(card.classes()).not.toContain("bg-card");
        expect(card.classes()).toContain("ring-0");

        // The inline padding goes with the surface, so the heading lines up with whatever sits
        // above the section.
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

        // The strip is gone and every panel names itself instead, which a presence check would
        // miss.
        expect(wrapper.find('[data-slot="wizard-steps"]').exists()).toBe(false);
        const panel = wrapper.get('[data-oriel-wizard-panel="upload"]');
        expect(panel.attributes("aria-labelledby")).toBeUndefined();
        expect(panel.attributes("aria-label")).toBe("Upload");
        expect(wrapper.text()).toContain("Choose the file to read.");
    },

    "nodes/table-editable-boolean-pair.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-editable-boolean-pair.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The two boolean cells side by side, announcing different roles off one cell shape, each
        // posting a native input because a name reached it.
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

        // The two replaced words arrive through translations, the icon rides its own key because
        // it has no string home, and the chip row is gone.
        expect(wrapper.get('[data-slot="table-filters-trigger"]').attributes("aria-label")).toBe("Narrow this down");
        expect(node.props?.filtersTriggerIcon).toBe("funnel");
        expect(wrapper.findAll('[data-slot="table-filter-chip"]')).toHaveLength(0);
    },

    "nodes/builder-block-headings.json": () => {
        const node = loadFixture<OrielNode>("nodes/builder-block-headings.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The header row survives with both flags off; only the words leave. The picker and the
        // add control show the field is otherwise intact.
        expect(node.props?.blockLabels).toBe(false);
        expect(node.props?.blockNumbers).toBe(false);
        expect(wrapper.find('[data-slot="oriel-builder-item-label"]').exists()).toBe(false);
        expect(wrapper.text()).toContain("Add block");
    },

    "nodes/wizard-hidden-label.json": () => {
        const node = loadFixture<OrielNode>("nodes/wizard-hidden-label.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The strip is still there and so is the word, as the button's accessible name rather than
        // a visible label. The unflagged sibling is the control.
        const hidden = wrapper.get('[data-oriel-wizard-step="upload"]');
        expect(hidden.get("span.sr-only").text()).toBe("Upload");
        expect(wrapper.get('[data-oriel-wizard-panel="upload"]').attributes("aria-labelledby")).toBe(hidden.attributes("id"));
        expect(wrapper.get('[data-oriel-wizard-step="map-the-columns"]').find("span.sr-only").text()).not.toBe("Map the columns");
    },

    // A withheld step keeps its strip entry (label, description, icon) and draws the announced
    // skeleton in its panel where its fields will land; the step ahead of it keeps its own.
    "nodes/wizard-step-withheld.json": () => {
        const node = loadFixture<OrielNode>("nodes/wizard-step-withheld.json");
        const registry = recordingDeferredRegistry();
        const wrapper = mount(OrielNodeRenderer, {
            props: { node },
            global: { provide: { [orielDeferredKey as symbol]: registry, [orielEnvelopePropKey as symbol]: "envelope" } },
        });

        const strip = wrapper.get('[data-oriel-wizard-step="billing"]');
        expect(strip.text()).toContain("Billing");
        expect(strip.text()).toContain("Card and VAT");

        const placeholder = wrapper.get('[data-oriel-wizard-panel="billing"]').get("[data-oriel-withheld]");
        expect(placeholder.attributes("role")).toBe("status");
        expect(placeholder.attributes("aria-busy")).toBe("true");
        expect(wrapper.get('[data-oriel-wizard-panel="account"]').find("[data-oriel-withheld]").exists()).toBe(false);
        expect(wrapper.get('[data-oriel-wizard-panel="account"]').find("input").exists()).toBe(true);
    },

    "nodes/morph-to-select-toggle-buttons.json": () => {
        const node = loadFixture<OrielNode>("nodes/morph-to-select-toggle-buttons.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // Only the type half changes drawing: the fieldset and the key select are the two nodes
        // the plain morph fixture pins.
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

        // No tags in the value, so what renders is the empty field. This pins that all five props
        // survived the wire; the behaviour is asserted in tags-breadth.test.ts.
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

        // The calendar lives behind the trigger, so this pins that every tuner survived the wire in
        // the shape the renderer derives from. The derivations are asserted in
        // calendar-tuners.test.ts.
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

        // The trigger only, as with action-steps: the wizard lives in the modal, where the two
        // words this fixture exists for are reachable. This pins that the node validates and the
        // props survive the wire.
        expect(wrapper.text()).toContain("Set up a project");

        const wizard = node.children?.[0];
        expect(wizard?.props?.submitLabel).toBe("Create it");
        expect(wizard?.props?.cancelLabel).toBe("Not now");
        // The modal's own word is still on the wire beside the wizard's, so the precedence in
        // wizard.test.ts is a real contest rather than a fallback that never fires.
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

        expect(wrapper.find('[data-slot="tabs"]').classes()).not.toContain("border");

        // Every panel stays mounted, so the toggle in the second tab and the text in the third both
        // render.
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

    "nodes/fused-group.json": () => {
        const node = loadFixture<OrielNode>("nodes/fused-group.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const group = wrapper.find('[data-slot="fused-group"]');
        expect(wrapper.find(`[id="${group.attributes("aria-labelledby")}"]`).text()).toContain("Location");
        // Required rides the group's own label, not the members' hidden ones.
        expect(wrapper.find(`[id="${group.attributes("aria-labelledby")}"]`).text()).toContain("*");
        expect(group.find('[data-slot="fused-grid"]').classes()).toEqual(
            expect.arrayContaining(["grid-cols-1", "lg:grid-cols-3"]),
        );
        const cells = group.find('[data-slot="fused-grid"]').element.children;
        expect(cells[0]?.className.split(" ")).toEqual(expect.arrayContaining(["col-span-1", "lg:col-span-2"]));
        expect(group.findAll("input,[role='combobox']").length).toBeGreaterThanOrEqual(2);
    },

    "nodes/fused-group-chrome.json": () => {
        const node = loadFixture<OrielNode>("nodes/fused-group-chrome.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="field-label-col"]').text()).toContain("Stay");
        expect(wrapper.find('[data-slot="field-label-col"]').text()).toContain("Nights are counted from the first date.");
        expect(wrapper.find('[data-slot="field"]').attributes("data-probe")).toBe("stay");
        expect(wrapper.find('[data-slot="fused-grid"]').classes()).toContain("md:grid-cols-2");
    },

    // The view page as ViewRecord composes it. The columnSpan on the second entry is the claim
    // under test: an entry is an ordinary Component, so the grid spans it with no entry-aware
    // code.
    "pages/view-record.json": () => {
        const envelope = loadFixture<OrielEnvelope>("pages/view-record.json");
        const wrapper = mount(OrielRenderer, { props: { envelope } });

        expect(wrapper.find("h1").text()).toBe("View project");
        expect(wrapper.find("[data-slot='infolist']").exists()).toBe(true);

        // The Edit action sits in the header row beside the heading, a flex that stacks below sm,
        // inside its own grow(false) item.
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

        expect(wrapper.find("[data-oriel-section-aside]").text()).toContain("next time this member signs in");
        expect(wrapper.find("[data-oriel-section-footer]").text()).toContain("Last edited by Ada Lovelace.");

        const triggers = wrapper.findAll('[role="tab"]');
        expect(triggers).toHaveLength(2);
        expect(triggers[0]?.attributes("aria-selected")).toBe("true");

        // Span, order and start ride the item wrappers, the point of the wrapper div. The tab panel
        // is itself a grid context, so the fixture's own grid is the nested one.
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
        expect(content.text()).toContain("Renderer (@orielphp/vue3): 0.0.0");

        const badge = wrapper.find('[data-slot="badge"]');
        expect(badge.exists()).toBe(true);
        expect(badge.text()).toBe("Rendered by @orielphp/vue3");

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

        // Positive control for the affix suppression below: this fixture carries no affix props,
        // so OrielAffixes must render the input bare rather than an empty wrapper.
        expect(wrapper.find('[data-slot="affixes"]').exists()).toBe(false);
    },

    // The hint family and the extra-content positions on one field, both asserted because they
    // differ: the hint travels as props (Oriel has no Icon node for v5's preset to compose),
    // while the positions are named slots carrying whole nodes, and a test naming one would let
    // the other drift.
    "nodes/field-extra-content.json": () => {
        const node = loadFixture<OrielNode>("nodes/field-extra-content.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const hint = wrapper.find('[data-slot="field-hint"]');
        expect(hint.exists()).toBe(true);
        expect(hint.text()).toContain("Optional");

        // The icon's accessible name is the tooltip, carried by a visually hidden span rather than
        // the aria-hidden glyph, as in v5.
        const hintIcon = wrapper.find('[data-slot="field-hint-icon"]');
        expect(hintIcon.exists()).toBe(true);
        expect(hintIcon.find("svg").attributes("aria-hidden")).toBe("true");
        expect(hintIcon.find(".sr-only").text()).toBe("We use this on invoices only.");

        expect(wrapper.text()).toContain("Billing");
        expect(wrapper.text()).toContain("EU only");
        expect(wrapper.text()).toContain("Format: two letters followed by up to twelve digits.");

        // The accessibility fix the frame exists for: the control is associated with its helper
        // text.
        const input = wrapper.find('[data-slot="input"]');
        const describedBy = input.attributes("aria-describedby");
        expect(describedBy).toBeTruthy();
        expect(wrapper.find(`#${describedBy}`).text()).toBe("Leave blank if you are not VAT registered.");
    },

    // The six shared affix props (prefix/suffix text and icon, plus icon colour), wired through
    // the one OrielAffixes child every affixable surface shares.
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

    // A field's own actions: the prefix actions before the control, the suffix actions after it,
    // and the hint action in the label row.
    "nodes/text-input-affix-actions.json": () => {
        const node = loadFixture<OrielNode>("nodes/text-input-affix-actions.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.get('[data-slot="affix-prefix-actions"]').text()).toBe("Scan");
        expect(wrapper.get('[data-slot="affix-suffix-actions"]').text()).toBe("Copy");

        const html = wrapper.html();
        expect(html.indexOf("Scan")).toBeLessThan(html.indexOf('data-slot="input"'));
        expect(html.indexOf('data-slot="input"')).toBeLessThan(html.indexOf("Copy"));
        expect(wrapper.get('[data-slot="field-label"]').element.parentElement?.textContent).toContain("Help");
    },

    "nodes/textarea.json": () => {
        const node = loadFixture<OrielNode>("nodes/textarea.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const textarea = wrapper.find('[data-slot="textarea"]');
        expect(textarea.exists()).toBe(true);
        expect(textarea.attributes("rows")).toBe("6");
        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Message");
    },

    // autosize grows the box with its content via CSS `field-sizing`, never a ResizeObserver or
    // a JS height calculation, so a DOM test can only assert that the class resolves and reaches
    // the element, plus the maxlength attribute riding alongside it.
    "nodes/textarea-autosize.json": () => {
        const node = loadFixture<OrielNode>("nodes/textarea-autosize.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const textarea = wrapper.find('[data-slot="textarea"]');
        expect(textarea.exists()).toBe(true);
        expect(textarea.classes()).toContain("field-sizing-content");
        expect(textarea.classes()).toContain("resize-none");
        expect(textarea.attributes("maxlength")).toBe("500");
    },

    // Unlike the two editors below, noUiSlider draws under happy-dom once `CSS.supports` exists,
    // so these assert the real handles: role, names and values against the wire.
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
        // Unset, the seed is the minimum, in v5's 0 to 100 range.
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

        // One name per handle: the field's label and its position.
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

    // EasyMDE is a dynamic import that never resolves under happy-dom, so these assert everything
    // around the editing surface: the toolbar Oriel owns, its ARIA contract and the
    // server-localized chrome. The editor itself is exercised at the browser layer.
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

        const buttons = wrapper.find('[role="toolbar"]').findAll("button");
        expect(buttons.length).toBe(7);
        expect(buttons.map((button) => button.attributes("aria-label"))).toContain("Attach a file");

        // A preview endpoint IS declared here, so the switch appears.
        expect(wrapper.text()).toContain("Preview");
        expect(wrapper.text()).toContain("Write");

        const input = wrapper.find('input[type="file"]');
        expect(input.exists()).toBe(true);
        expect(input.attributes("accept")).toBe("image/png,image/jpeg");
    },

    // Tiptap loads through a dynamic import in onMounted and no real ProseMirror exists under
    // happy-dom, so these assert everything around the editing surface, as the markdown pair does.
    // The editor itself is exercised at the browser layer.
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

        // The docked table toolbar exists only while the caret is inside a table, so a fresh editor
        // draws exactly one toolbar rather than an always-present row of inert controls.
        expect(wrapper.findAll('[role="toolbar"]').length).toBe(1);
    },

    "nodes/rich-editor-attachments.json": () => {
        const node = loadFixture<OrielNode>("nodes/rich-editor-attachments.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const buttons = wrapper.find('[role="toolbar"]').findAll("button");
        expect(buttons.length).toBe(8);
        expect(buttons.map((button) => button.attributes("aria-label"))).toContain("Attach a file");

        const input = wrapper.find('input[type="file"]');
        expect(input.exists()).toBe(true);
        expect(input.attributes("accept")).toBe("image/png,image/jpeg");
    },

    "nodes/rich-editor-merge-tags.json": () => {
        const node = loadFixture<OrielNode>("nodes/rich-editor-merge-tags.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The default toolbar carries the button, which reports the panel it shows.
        const button = wrapper.find('[role="toolbar"] button[aria-label="Merge tags"]');
        expect(button.attributes("aria-expanded")).toBe("true");

        // activePanel opens it on arrival, listing the labels, never the stored ids.
        const panel = wrapper.find('[data-slot="rich-merge-tags"]');
        expect(panel.attributes("role")).toBe("region");
        expect(panel.findAll("li button").map((chip) => chip.text())).toEqual(["Full name", "Today's date"]);
        expect(panel.find('button[aria-label="Close panel"]').exists()).toBe(true);
    },

    // The new tools, the colour and columns panels, the sticky wrappers and the server's
    // uploading line.
    "nodes/rich-editor-tail.json": async () => {
        const node = loadFixture<OrielNode>("nodes/rich-editor-tail.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });

        for (const label of ["Text colour", "Highlight", "Small text", "Heading 4", "Lead paragraph", "Collapsible details", "Columns", "Delete columns"]) {
            expect(wrapper.find(`[role="toolbar"] button[aria-label="${label}"]`).exists(), label).toBe(true);
        }

        // Panel openers report the panel with aria-expanded and never aria-pressed.
        const colour = wrapper.find('[role="toolbar"] button[aria-label="Text colour"]');
        expect(colour.attributes("aria-expanded")).toBe("false");
        expect(colour.attributes("aria-pressed")).toBeUndefined();

        // Deleting a layout from outside one stays focusable and says it has nothing to act on.
        expect(wrapper.find('button[aria-label="Delete columns"]').attributes("aria-disabled")).toBe("true");

        // The sticky wrapper holds the toolbar under the offset the server named.
        const sticky = wrapper.find('[data-slot="rich-toolbar-wrap"]');
        expect(sticky.classes()).toContain("sticky");
        expect(sticky.classes()).toContain("top-[var(--oriel-rich-sticky-offset,0px)]");
        expect(wrapper.find(".oriel-rich-field").attributes("style")).toContain("--oriel-rich-sticky-offset: 4rem");

        await colour.trigger("click");

        const panel = wrapper.find('[data-slot="rich-text-color"]');
        expect(panel.attributes("role")).toBe("region");
        expect(colour.attributes("aria-expanded")).toBe("true");

        // The palette is the one the server named, each swatch named and none pressed, and the
        // custom picker is there because the field asked for custom colours.
        expect(panel.findAll('[data-slot="rich-color-swatch"]').map((swatch) => swatch.attributes("aria-label"))).toEqual(["Brand", "Warning"]);
        expect(panel.findAll('[data-slot="rich-color-swatch"]').every((swatch) => swatch.attributes("aria-pressed") === "false")).toBe(true);
        expect(panel.find('[data-slot="rich-custom-color"]').exists()).toBe(true);
        expect(panel.findAll('[data-slot="rich-color-swatch"]')[0]?.attributes("style")).toContain("--dark-color: #38bdf8");

        // Opening the columns panel closes the colour one: one panel at a time.
        await wrapper.find('[role="toolbar"] button[aria-label="Columns"]').trigger("click");

        expect(wrapper.find('[data-slot="rich-text-color"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="rich-grid"]').exists()).toBe(true);
        expect(wrapper.findAll('[data-slot="rich-grid"] select')[0]?.findAll("option")).toHaveLength(9);

        wrapper.unmount();
    },

    // The server wrote the colour span's style from its name and removed the reader's own,
    // dropped the grid's out-of-range count and the page-sized image's width, dropped a class
    // off its element, and kept the details block whole.
    "nodes/text-entry-html-text-colors.json": () => {
        const node = loadFixture<OrielNode>("nodes/text-entry-html-text-colors.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const prose = wrapper.find(".oriel-prose");
        const [brand, stray] = prose.findAll("span.oriel-color");

        expect(brand?.attributes("style")).toBe("--color: #0ea5e9; --dark-color: #38bdf8");
        expect(stray?.attributes("style")).toBeUndefined();
        expect(prose.html()).not.toContain("position");

        expect(prose.find("div.oriel-grid").attributes("data-cols")).toBeUndefined();
        expect(prose.find("div.oriel-grid").attributes("data-from-breakpoint")).toBe("md");
        expect(prose.find("img").attributes("width")).toBeUndefined();
        expect(prose.find("img").attributes("height")).toBe("320");
        expect(prose.find(".oriel-lead").exists()).toBe(false);
        expect(prose.find("details > summary").text()).toBe("More");
        expect(prose.find('details > div[data-type="detailsContent"]').exists()).toBe(true);
    },

    // The trust statement's wire shape: the server resolved every tag before it sanitized, so the
    // adapter receives finished markup and draws it as it draws any other.
    "nodes/text-entry-html-merge-tags.json": () => {
        const node = loadFixture<OrielNode>("nodes/text-entry-html-merge-tags.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const prose = wrapper.find(".oriel-prose");
        expect(prose.text()).toBe("Dear Ann <Lee>, see profile.");
        expect(prose.find("a").attributes("href")).toBe("/people/1");
        expect(prose.find("script").exists()).toBe(false);
        expect(prose.find("[data-type]").exists()).toBe(false);
    },

    // The read side. The fixture's record carried a <script> the server already removed, so this
    // asserts both that the adapter renders the markup as markup and that what it was handed
    // survived sanitisation.
    "nodes/text-entry-html.json": () => {
        const node = loadFixture<OrielNode>("nodes/text-entry-html.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const prose = wrapper.find(".oriel-prose");
        expect(prose.exists()).toBe(true);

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

        // Positive control: the wire omits `inline` at its true default, and Vue coerces an absent
        // boolean prop to false, so the same node with `inline` stripped must still resolve to
        // horizontal rather than inheriting the false reading above.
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

    // A reactive form renders as an ordinary form; the live() modifier shapes and the
    // re-evaluation endpoint are wire props the adapter consumes. The assertion is that they are
    // consumed and not leaked onto the element.
    "nodes/form-reactive.json": () => {
        const node = loadFixture<OrielNode>("nodes/form-reactive.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });
        const form = wrapper.find("form");

        expect(form.exists()).toBe(true);

        // The conditional field is REVEALED here (its condition resolved true against the seeded
        // default), so it renders like any other field.
        expect(wrapper.findAll('[data-slot="input"]').length).toBe(3);
        expect(wrapper.text()).toContain("Company name");

        for (const leaked of ["reactive", "live", "liveonblur", "livedebounce"]) {
            expect(form.attributes(leaked)).toBeUndefined();
        }
    },

    // A savable form renders as an ordinary form. The endpoint and both trigger shapes are
    // consumed, not leaked onto the DOM, as for the reactive fixture. The action trigger draws a
    // real button with no href, because the endpoint belongs to the form.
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

        // The chips combobox renders with the default's chip labelled from the options and the
        // remove aria interpolated.
        expect(wrapper.find("[data-oriel-select-combobox]").exists()).toBe(true);

        const chip = wrapper.find('[data-oriel-select-chip="editor"]');
        expect(chip.exists()).toBe(true);
        expect(chip.text()).toContain("Editor");
        expect(chip.find("button").attributes("aria-label")).toBe("Remove Editor");
    },

    "nodes/select-searchable.json": async () => {
        const node = loadFixture<OrielNode>("nodes/select-searchable.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The prefilled value's label comes from selectedOptions, rendered with zero fetches (reka
        // applies displayValue on the post-mount tick).
        await nextTick();

        expect(wrapper.find("[data-oriel-select-combobox]").exists()).toBe(true);
        expect((wrapper.find("input").element as HTMLInputElement).value).toBe("Amara Okafor");
    },

    "nodes/select-create-option.json": () => {
        const node = loadFixture<OrielNode>("nodes/select-create-option.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The create affordance renders beside the combobox with the wire's localized accessible
        // name, and the create form stays in its slot.
        const create = wrapper.find("[data-oriel-select-create]");

        expect(create.exists()).toBe(true);
        expect(create.attributes("aria-label")).toBe("Create");
        expect(create.attributes("type")).toBe("button");
        expect(wrapper.find("[data-oriel-select-combobox]").exists()).toBe(true);
        expect(wrapper.find('[data-slot="input"]').exists()).toBe(false);
    },

    "nodes/select-modal-table.json": () => {
        const node = loadFixture<OrielNode>("nodes/select-modal-table.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });
        const group = wrapper.get('[data-oriel-table-select="project_id"]');
        const trigger = wrapper.get("[data-oriel-table-select-trigger]");

        // No list of its own: the value is picked in the table the select action opens.
        expect(wrapper.find("[data-oriel-select-combobox]").exists()).toBe(false);
        expect(wrapper.find('[data-slot="select-trigger"]').exists()).toBe(false);
        expect(wrapper.get("[data-oriel-table-select-placeholder]").text()).toBe("No project");
        // A link while empty, labelled by its text.
        expect(trigger.text()).toBe("Select");
        expect(trigger.attributes("aria-label")).toBeUndefined();
        // The group takes its name from the visible label, which points at no control.
        const label = wrapper.get('[data-slot="field-label"]');
        expect(group.attributes("aria-labelledby")).toBe(label.attributes("id"));
        expect(label.attributes("for")).toBeUndefined();
    },

    "nodes/select-modal-table-filled.json": () => {
        const node = loadFixture<OrielNode>("nodes/select-modal-table-filled.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });
        const trigger = wrapper.get("[data-oriel-table-select-trigger]");

        // The value's label from selectedOptions, in a badge, and a pencil button named for the
        // action.
        expect(wrapper.get("[data-oriel-table-select-value]").text()).toBe("Gemini");
        expect(wrapper.find('[data-oriel-table-select-value] [data-slot="badge"]').exists()).toBe(true);
        expect(trigger.text()).toBe("");
        expect(trigger.attributes("aria-label")).toBe("Select");
        expect(wrapper.find("[data-oriel-table-select-placeholder]").exists()).toBe(false);
    },

    "nodes/select-modal-table-multiple.json": () => {
        const node = loadFixture<OrielNode>("nodes/select-modal-table-multiple.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // Every value's label from selectedOptions as its own badge, and the trigger a link while
        // filled.
        expect(wrapper.findAll('[data-oriel-table-select-value] [data-slot="badge"]').map((badge) => badge.text())).toEqual(["Gemini", "Mercury"]);
        expect(wrapper.get("[data-oriel-table-select-trigger]").text()).toBe("Select");
    },

    "nodes/code-entry.json": () => {
        const node = loadFixture<OrielNode>("nodes/code-entry.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The highlighted markup arrives from the server and renders as markup, the one adapter
        // with a v-html, so the assertions are that the markup is live (a real <pre> with token
        // spans, not escaped text) and that both themes are in one payload.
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

        // Both affordances render beside the control with their own localized names, and neither
        // form renders into the field. The edit one is present because the fixture's default
        // selects an option; the cleared case is a unit test, since a fixture cannot express it.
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

    // The cascade drawn: three fields carry the label column and the one that opted out keeps its
    // label above, each still named by its own label.
    "nodes/inline-label.json": () => {
        const node = loadFixture<OrielNode>("nodes/inline-label.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.findAll('[data-slot="field"]')).toHaveLength(4);
        expect(wrapper.findAll('[data-slot="field-label-col"]')).toHaveLength(3);
        expect(wrapper.findAll('[data-slot="field-content-col"]')).toHaveLength(3);
        expect(wrapper.text()).toContain("Stacked");
        expect(wrapper.find('[data-slot="field-label-col"] [data-slot="field-hint"]').text()).toBe("EU only");
        expect(wrapper.find('[data-slot="field-content-col"] [data-slot="switch"]').exists()).toBe(true);
    },

    "nodes/inline-label-entry.json": () => {
        const node = loadFixture<OrielNode>("nodes/inline-label-entry.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const entries = wrapper.findAll('[data-slot="entry"]');

        expect(entries).toHaveLength(2);
        expect(entries[0]?.attributes("data-inline-label")).toBe("true");
        expect(entries[0]?.find('[data-slot="entry-value"]').classes()).toContain("sm:col-span-2");
        expect(entries[1]?.attributes("data-inline-label")).toBeUndefined();
        expect(entries[1]?.find('[data-slot="entry-value"]').classes()).not.toContain("sm:col-span-2");
    },

    "nodes/toggle.json": () => {
        const node = loadFixture<OrielNode>("nodes/toggle.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const toggle = wrapper.find('[data-slot="switch"]');
        expect(toggle.exists()).toBe(true);
        expect(toggle.attributes("aria-checked")).toBe("true");
        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Enable notifications");
    },

    // The icons are decorative (the switch's own role/aria-checked already announce the state),
    // so each carries aria-hidden, and which one shows must follow the model rather than being
    // pinned to one.
    "nodes/toggle-icons.json": async () => {
        const node = loadFixture<OrielNode>("nodes/toggle-icons.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // No `default` on this wire, so the model starts false: the OFF icon (circle-x) renders and
        // the ON icon does not.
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

    // Three fixtures, five landing points; the action fixture carries three at once so the
    // assertion shows that the trigger, the modal window and the overlay do not share one bag.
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
        // The wrapper, never the control: extraInputAttributes() is a separate v5 setter, not
        // built.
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

        // A labelless top-level group renders the ghost ellipsis trigger, whose accessible name is
        // the localized openMenu string. The menu content is portalled and only mounts once opened,
        // so a shallow render asserts the closed trigger; the open menu is covered by the
        // interaction and browser suites.
        const trigger = wrapper.get("button");
        expect(trigger.attributes("aria-haspopup")).toBe("menu");
        expect(trigger.attributes("aria-label")).toBe("Open menu");
    },

    // All the nesting readings in one tree. The menu content is portalled and mounts only once
    // opened, so the shallow render asserts the trigger; the submenu structure, the unlabelled
    // flatten and the depth are asserted in tests/action-group.test.ts and the browser suite.
    "nodes/action-group-flat.json": () => {
        const node = loadFixture<OrielNode>("nodes/action-group-flat.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const trigger = wrapper.get("button");
        expect(trigger.attributes("aria-haspopup")).toBe("menu");
        expect(trigger.attributes("aria-label")).toBe("Open menu");
    },

    // An explicit primary on a grouped item tints it; the item beside it keeps the menu's foreground.
    "nodes/action-group-primary-item.json": async () => {
        const node = loadFixture<OrielNode>("nodes/action-group-primary-item.json");
        const wrapper = mount(OrielNodeRenderer, { attachTo: document.body, props: { node } });

        await wrapper.get("button").trigger("click");
        await flushPromises();

        const item = (label: string) => Array.from(document.body.querySelectorAll('[data-slot="dropdown-menu-item"]')).find((element) => element.textContent?.trim() === label)!;
        expect(item("Feature").classList).toContain("text-primary");
        expect(item("Archive").classList).not.toContain("text-primary");

        wrapper.unmount();
    },

    // A notification's action that fires a window event with its data and posts to its url.
    "nodes/notification-action-event-post.json": async () => {
        const node = loadFixture<OrielNode>("nodes/notification-action-event-post.json");
        const heard: unknown[] = [];
        const listener = (event: Event) => heard.push((event as CustomEvent).detail);
        window.addEventListener("export-retried", listener);
        hoisted.post.mockClear();
        hoisted.visit.mockClear();

        const wrapper = mount(OrielToastActions, { props: { toastId: "fixture", actions: [node] } });
        await wrapper.get("button").trigger("click");
        await flushPromises();

        expect(heard).toEqual([{ id: 7 }]);
        expect(hoisted.post).toHaveBeenCalledWith("/exports/7/retry");
        expect(hoisted.visit).not.toHaveBeenCalled();

        window.removeEventListener("export-retried", listener);
        wrapper.unmount();
    },

    "nodes/table-bulk-prefill.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-bulk-prefill.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The bulk action is revealed by a selection, so the unselected table shows the checkbox
        // column and no bulk button. The prefill url this marker produces is asserted in
        // tests/table-bulk-prefill.test.ts.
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

    // A withheld table paints its chrome and its own loading body, announces v5's loading string,
    // never shows its empty state, and asks for its records on mount.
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
        expect(wrapper.text()).not.toContain((node.props as { emptyStateHeading: string }).emptyStateHeading);

        const live = wrapper.find('[data-slot="table-loading-live"]');
        expect(live.attributes("role")).toBe("status");
        expect(live.attributes("aria-live")).toBe("polite");
        expect(live.text()).toBe("Loading...");

        expect(registry.asked).toEqual([["orders", ["envelope"], false]]);
    },

    // The two modes that skip the count, from the server's own output. The simple fixture is page
    // one with more to come; the cursor one is mid-set, so both of its controls ask for a token.
    "nodes/table-mounted-record-action.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-mounted-record-action.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });
        const { stack, closeAll } = useOrielModals();

        expect(wrapper.text()).toContain("Gemini");
        expect(stack.value).toHaveLength(1);
        expect(stack.value[0]?.node.key).toBe("view");
        expect(stack.value[0]?.node.slots?.["modal-content"]?.[0]?.props?.content).toBe("Project details");
        closeAll();
        wrapper.unmount();
    },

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

        expect(headers[0]!.attributes("aria-sort")).toBe("ascending");
        // An unsortable header carries no aria-sort at all (D11).
        expect(headers[1]!.attributes("aria-sort")).toBeUndefined();

        expect(headers[0]!.find("button").exists()).toBe(true);
        expect(headers[1]!.find("button").exists()).toBe(false);

        const cells = wrapper.findAll('[data-slot="table-cell"]');
        expect(cells).toHaveLength(9);
        expect(wrapper.text()).toContain("Ada Lovelace");
        expect(wrapper.text()).toContain("grace@example.com");
        expect(wrapper.text()).toContain("Member");
    },

    // Labels derived server-side from unlabeled keys arrive like any other label.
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

        // Two tables on one page: both render their own rows, since the fixture's point is that
        // they coexist.
        const tables = wrapper.findAll('[data-slot="table"]');

        expect(tables).toHaveLength(2);
        expect(tables[0]!.text()).toContain("Apollo");
        expect(tables[1]!.text()).toContain("Draft the brief");
        expect(wrapper.text()).toContain("Tasks");
    },

    // A dashboard is a Page holding a Grid: no widget container, no dashboard node.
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

        // The chart's own numbers are reachable as text, the only level at which a canvas's data
        // can be asserted.
        const rows = wrapper.findAll('[data-slot="chart-table"] tbody tr');
        expect(rows.map((row) => row.findAll("td")[0]?.text())).toEqual(["4", "9", "7", "12"]);
    },

    "pages/page-with-region.json": () => {
        const envelope = loadFixture<OrielEnvelope>("pages/page-with-region.json");

        // The fixture can only carry the placeholder, because a region's content travels in a
        // sibling Inertia prop. So the map a page would provide is supplied here, and the join is
        // asserted: the placeholder resolves its name against the map and renders the nodes
        // through the ordinary renderer.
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

    "pages/page-with-lazy-widgets.json": () => {
        const envelope = loadFixture<OrielEnvelope>("pages/page-with-lazy-widgets.json");
        const wrapper = mount(OrielRenderer, {
            props: { envelope },
            global: { provide: { [orielRegionsKey as symbol]: computed(() => ({})) } },
        });

        const skeletons = wrapper.findAll('[data-slot="region-skeleton"]');
        expect(skeletons).toHaveLength(3);

        // Each placeholder is the card of the widget it stands for, so nothing below moves when
        // it fills (ADR-0163 amendment): a stat's card with its label, value and description
        // lines in the stat's own type sizes, a chart's card with its heading and the chart's square, from 24rem 1.5 wide, body, and
        // v5's 8rem card for any other widget, at the declared height here.
        type Skeleton = (typeof skeletons)[number];
        const [stat, chart, card] = skeletons as [Skeleton, Skeleton, Skeleton];
        expect(stat.find('[data-slot="card"]').classes()).toEqual(expect.arrayContaining(["h-full", "gap-0", "py-4"]));
        expect(stat.attributes("data-shape")).toBe("stat");
        expect(stat.findAll('[data-slot="skeleton-line"]').map((line) => line.classes().find((c) => c.startsWith("text-")))).toEqual(["text-sm", "text-3xl", "text-xs"]);
        expect(chart.attributes("data-shape")).toBe("chart");
        expect(chart.find('[data-slot="skeleton-body"]').classes()).toEqual(expect.arrayContaining(["aspect-square", "@sm:aspect-[1.5]"]));
        expect(card.attributes("data-shape")).toBe("card");
        expect(card.find('[data-slot="card"]').attributes("style")).toContain("height: 20rem");

        for (const skeleton of skeletons) {
            expect(skeleton.attributes("role")).toBe("status");
            expect(skeleton.attributes("aria-busy")).toBe("true");
            expect(skeleton.find(".sr-only").text()).toBe("Loading…");
        }
    },

    "pages/page-with-lazy-widget-band.json": () => {
        const envelope = loadFixture<OrielEnvelope>("pages/page-with-lazy-widget-band.json");
        const wrapper = mount(OrielRenderer, {
            props: { envelope },
            global: { provide: { [orielRegionsKey as symbol]: computed(() => ({})) } },
        });

        // A band of stats waits as one skeleton per stat on the band's own columns (ADR-0163
        // amendment 8), announced once; a hidden stat draws none.
        const band = wrapper.get('[data-slot="region-skeleton"]');
        expect(band.attributes("data-shape")).toBe("grid");
        expect(band.classes()).toEqual(expect.arrayContaining(["grid", "gap-4", "grid-cols-1", "md:grid-cols-2", "xl:grid-cols-4"]));
        expect(band.findAll('[data-slot="region-skeleton-item"]').map((item) => item.findAll('[data-slot="skeleton-line"]').length)).toEqual([3, 2, 2]);
        expect(band.findAll('[data-slot="skeleton-chart"]')).toHaveLength(1);
        expect(wrapper.findAll('[role="status"]')).toHaveLength(1);
        expect(band.find(".sr-only").text()).toBe("Loading…");
    },

    "pages/page-with-deferred-region.json": () => {
        const envelope = loadFixture<OrielEnvelope>("pages/page-with-deferred-region.json");

        // The three placeholders are the marker's three states, asserted with no content
        // available, the honest first paint for a deferred region whose prop is absent until its
        // request lands. Only the eager region gets content, the positive control that the map is
        // wired, so the two skeletons are deferral rather than a page that resolved nothing.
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

        // Both deferred regions paint a skeleton, an announced busy state rather than a decorative
        // shimmer: the bars carry nothing, so the accessible text is all it says.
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

        // The eager region introduces no wrapper: an arrived region is still a bare fragment.
        expect(wrapper.findAll('[data-slot="region-skeleton"]')).toHaveLength(2);
    },

    "nodes/table-saved-views.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-saved-views.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The picker renders because the table declared views. Its trigger reads the plain label,
        // because a records() table is request-blind, so the server sends no `active` for it.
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

        expect(wrapper.find('[data-slot="table-search"] input').exists()).toBe(true);
        expect(wrapper.find('[data-slot="table-filters-trigger"]').exists()).toBe(true);
        expect(wrapper.findAll('[data-slot="table-row-actions"]')).toHaveLength(3);
        expect(wrapper.find('[data-slot="table-row-actions"]').text()).toContain("View");

        // The column manager trigger renders because the table has a toggleable column; subscribed
        // is hidden by default, so it is absent from the header. The table opts into
        // reorderableColumns() and avatar is fixed(), so avatar pins to the start edge.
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

        // role renders as a badge and avatar as an image with the per-record alt. (subscribed, the
        // boolean-icon column, is hidden by default here; the cell tests cover it.)
        expect(wrapper.text()).toContain("Owner");
        const avatar = wrapper.find("img");
        expect(avatar.exists()).toBe(true);
        expect(avatar.attributes("alt")).toBe("Ada Lovelace");
    },

    "nodes/table-summaries.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-summaries.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The footer renders one row (a records() table is a single page, so no page row), the
        // money total sits under budget, and the two labelled summarizers stack in the score cell.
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

    "nodes/table-responsive.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-responsive.json");
        const MIN_WIDTH_PX: Record<string, number> = { "40rem": 640, "48rem": 768, "64rem": 1024, "80rem": 1280, "96rem": 1536 };

        // The same envelope at three widths, the viewport stubbed through matchMedia: the fixture's
        // two breakpoint keys and its stacking flag decide what each draws.
        const drawnAt = (width: number) => {
            resetViewport();
            vi.stubGlobal("matchMedia", (query: string) => ({
                matches: width >= MIN_WIDTH_PX[/min-width: ([\d.]+rem)/.exec(query)![1]!]!,
                addEventListener: () => undefined,
                removeEventListener: () => undefined,
            }));

            const wrapper = mount(OrielNodeRenderer, { props: { node } });
            const drawn = {
                heads: wrapper.findAll("th[data-oriel-col-key]").map((th) => th.attributes("data-oriel-col-key")),
                labels: wrapper.findAll('tbody tr:first-child [data-slot="table-cell-label"]').map((label) => label.text()),
                link: wrapper.find("tbody a").text(),
                footer: wrapper.findAll("[data-oriel-summary-cell]").length,
            };

            wrapper.unmount();

            return drawn;
        };

        // Phone: stacked, so no header cells, and the code (hiddenFrom md) is the first text
        // column.
        expect(drawnAt(390)).toEqual({ heads: [], labels: ["Code", "Member"], link: "AL-01", footer: 0 });
        // md up to lg: the code has left, the name takes the row link, and the joined date has
        // arrived.
        expect(drawnAt(900)).toEqual({ heads: ["name", "plan", "joined"], labels: [], link: "Ada Lovelace", footer: 0 });
        // 2xl: the joined date has left again and the seats, with their total, have arrived.
        expect(drawnAt(1600)).toEqual({ heads: ["name", "plan", "seats"], labels: [], link: "Ada Lovelace", footer: 1 });

        vi.unstubAllGlobals();
    },

    "nodes/table-column-groups.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-column-groups.json");
        const MIN_WIDTH_PX: Record<string, number> = { "40rem": 640, "48rem": 768, "64rem": 1024, "80rem": 1280, "96rem": 1536 };

        // The group row at three widths: Delivery is visibleFrom sm and its Country member
        // visibleFrom md, so the heading narrows with its members and then leaves with its own
        // flag.
        const groupRowAt = (width: number) => {
            resetViewport();
            vi.stubGlobal("matchMedia", (query: string) => ({
                matches: width >= MIN_WIDTH_PX[/min-width: ([\d.]+rem)/.exec(query)![1]!]!,
                addEventListener: () => undefined,
                removeEventListener: () => undefined,
            }));

            const wrapper = mount(OrielNodeRenderer, { props: { node } });
            const cells = wrapper
                .findAll('[data-slot="table-header-groups-row"] > *')
                .map((cell) => `${cell.element.tagName.toLowerCase()}:${cell.attributes("colspan") ?? "1"}:${cell.text()}`);
            const amounts = wrapper.find('[data-slot="table-header-group"]');
            const drawn = { cells, scope: amounts.attributes("scope"), bag: amounts.attributes("data-group"), align: amounts.classes("text-center") };

            wrapper.unmount();

            return drawn;
        };

        expect(groupRowAt(1280)).toEqual({ cells: ["td:1:", "th:2:Amounts", "th:2:Delivery"], scope: "colgroup", bag: "amounts", align: true });
        expect(groupRowAt(700).cells).toEqual(["td:1:", "th:2:Amounts", "th:1:Delivery"]);
        expect(groupRowAt(390).cells).toEqual(["td:1:", "th:2:Amounts"]);

        vi.unstubAllGlobals();
    },

    "nodes/table-column-bags.json": () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: loadFixture<OrielNode>("nodes/table-column-bags.json") } });
        const name = wrapper.find('th[data-oriel-col-key="name"]');
        const plan = wrapper.find('th[data-oriel-col-key="plan"]');
        const nameCells = wrapper.findAll("tbody tr").map((row) => row.findAll("td")[0]!);
        const planCells = wrapper.findAll("tbody tr").map((row) => row.findAll("td")[1]!);

        // The heading and the body cell take separate bags, a merge layered a second key onto the
        // cell, and the sibling column draws neither.
        expect(name.attributes("data-testid")).toBe("name-heading");
        expect(nameCells.map((cell) => [cell.attributes("data-testid"), cell.attributes("data-analytics-id")])).toEqual([
            ["name-cell", "people.name"],
            ["name-cell", "people.name"],
        ]);
        expect(plan.attributes("data-testid")).toBeUndefined();
        expect(planCells.map((cell) => cell.attributes("data-testid"))).toEqual([undefined, undefined]);

        wrapper.unmount();
    },

    "nodes/table-image-square.json": () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: loadFixture<OrielNode>("nodes/table-image-square.json") } });
        const img = wrapper.find("img");

        // v5's square(): the declared height is the width too, and the corners stay rounded, not round.
        expect(img.attributes("style")).toContain("width: 48px");
        expect(img.attributes("style")).toContain("height: 48px");
        expect(img.classes()).toContain("rounded-md");

        wrapper.unmount();
    },

    "nodes/table-image-bags.json": () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: loadFixture<OrielNode>("nodes/table-image-bags.json") } });
        const img = wrapper.find("img");
        const cell = wrapper.find('td[data-testid="avatar-cell"]');

        // The image bag lands on the <img>, the cell bag on the <td> around it, and neither leaks.
        expect(img.attributes("data-testid")).toBe("avatar-img");
        expect(img.attributes("loading")).toBe("lazy");
        expect(cell.exists()).toBe(true);
        expect(cell.find("img").exists()).toBe(true);
        expect(cell.attributes("loading")).toBeUndefined();

        wrapper.unmount();
    },

    "nodes/infolist-image-bags.json": () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: loadFixture<OrielNode>("nodes/infolist-image-bags.json") } });

        expect(wrapper.find("img").attributes("data-testid")).toBe("avatar-img");
        expect(wrapper.find("img").attributes("loading")).toBe("lazy");
        expect(wrapper.find('[data-slot="entry"]').attributes("data-testid")).toBe("avatar-wrapper");

        wrapper.unmount();
    },

    "nodes/action-group-bags.json": async () => {
        const wrapper = mount(OrielNodeRenderer, { attachTo: document.body, props: { node: loadFixture<OrielNode>("nodes/action-group-bags.json") } });
        const trigger = wrapper.get("button");

        // The root group's bag, merged across two calls, lands on its menu button.
        expect(trigger.attributes("data-testid")).toBe("menu-trigger");
        expect(trigger.attributes("data-analytics-id")).toBe("project.menu");

        await trigger.trigger("click");
        await flushPromises();

        // The nested group's own bag lands on its submenu trigger, not the root's.
        const sub = document.body.querySelector('[data-slot="dropdown-menu-sub-trigger"]')!;

        expect(sub.getAttribute("data-testid")).toBe("submenu-trigger");
        expect(sub.getAttribute("data-analytics-id")).toBeNull();

        wrapper.unmount();
        document.body.querySelectorAll('[data-slot^="dropdown-menu"]').forEach((node) => node.remove());
    },

    "nodes/table-filter-regions.json": () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: loadFixture<OrielNode>("nodes/table-filter-regions.json") } });

        // A placed filter draws in its region with its own Apply; the unplaced one stays behind the
        // trigger.
        expect(wrapper.find('[data-region="toolbar-start"] [data-slot="table-filter-state"]').exists()).toBe(true);
        expect(wrapper.find('[data-region="above-content"] [data-slot="table-filter-verified"]').exists()).toBe(true);
        expect(wrapper.find('[data-region="above-content"] [data-slot="table-filters-apply"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="table-filter-plan"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="table-filters-trigger"]').exists()).toBe(true);
    },

    "nodes/table-saved-view-shortcuts.json": () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: loadFixture<OrielNode>("nodes/table-saved-view-shortcuts.json") } });

        // The two flagged views as links in a named bar; the third stays in the picker alone.
        expect(wrapper.find('nav[data-slot="table-saved-view-shortcuts"]').attributes("aria-label")).toBe("View shortcuts");
        expect(wrapper.findAll('[data-slot="table-saved-view-shortcut"]').map((link) => link.text())).toEqual(["Pro members", "Compact"]);
    },

    "nodes/table-tabs.json": () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: loadFixture<OrielNode>("nodes/table-tabs.json") } });

        // The strip in declaration order, the default tab current, the eager badges drawn and the
        // lazy one's place held while it is asked (ADR-0157; the request is table-tabs.test.ts's).
        const links = wrapper.findAll('[data-slot="table-tab"]');
        expect(wrapper.find('nav[data-slot="table-tabs"]').attributes("aria-label")).toBe("Filter records");
        expect(links.map((link) => link.attributes("data-tab-key"))).toEqual(["", "new", "cancelled"]);
        expect(links.map((link) => link.attributes("aria-current"))).toEqual(["true", undefined, undefined]);
        expect(links.map((link) => link.find('[data-slot="badge"]').exists() ? link.find('[data-slot="badge"]').text() : null)).toEqual(["3", "2", null]);
        expect(links[2]!.find('[data-slot="table-tab-badge-placeholder"]').exists()).toBe(true);
    },

    "nodes/table-column-persistence.json": () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: loadFixture<OrielNode>("nodes/table-column-persistence.json") } });

        // The host's stored order and hidden set paint before any request: email hidden, plan
        // shown although it is hidden by default, since the stored state says so.
        return nextTick().then(() => {
            expect(wrapper.findAll("th[data-oriel-col]").map((cell) => cell.attributes("data-oriel-col-key"))).toEqual(["name", "plan"]);
        });
    },

    "nodes/table-chrome-bags.json": () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: loadFixture<OrielNode>("nodes/table-chrome-bags.json") } });

        // Each bag on its own element, the root's class beside nothing it replaced.
        expect(wrapper.find('[data-testid="members-table"]').element).toBe(wrapper.element);
        expect(wrapper.classes()).toContain("members-table");
        expect(wrapper.find('[data-testid="members-toolbar"]').attributes("data-slot")).toBe("table-toolbar");
        expect(wrapper.find('[data-testid="members-pagination"]').attributes("data-slot")).toBe("table-pagination");
    },

    "nodes/table-regions.json": () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: loadFixture<OrielNode>("nodes/table-regions.json") } });
        const regions = wrapper.findAll('[data-slot="table-region"]');

        // Each region draws its own nodes, in v5's hook order, with the pagination between the
        // records' trailing region and the footer.
        expect(regions.map((region) => [region.attributes("data-region"), region.text()])).toEqual([
            ["toolbar-start", "Season 2026"],
            ["toolbar-end", "ExportBroadcast"],
            ["above-content", "Showing members of the current season."],
            ["below-content", "Totals exclude archived members."],
            ["footer", "Synced nightly."],
        ]);

        const at = (selector: string) => wrapper.find(selector).element;
        const follows = (later: Element, earlier: Element) => (earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

        expect(at('[data-region="toolbar-end"]').closest('[data-slot="table-toolbar-actions"]')).not.toBeNull();
        expect(follows(at("table"), at('[data-region="above-content"]'))).toBe(true);
        expect(follows(at('[data-region="below-content"]'), at("table"))).toBe(true);
        expect(follows(at('[data-slot="table-pagination"]'), at('[data-region="below-content"]'))).toBe(true);
        expect(follows(at('[data-region="footer"]'), at('[data-slot="table-pagination"]'))).toBe(true);
    },

    "nodes/table-record-link-bag.json": () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: loadFixture<OrielNode>("nodes/table-record-link-bag.json") } });
        const anchors = wrapper.findAll('a[data-slot="table-row-link"]');

        // One table bag, merged across two calls, on every row anchor and nowhere else.
        expect(anchors).toHaveLength(2);
        expect(anchors.map((anchor) => [anchor.attributes("data-testid"), anchor.attributes("data-analytics-id"), anchor.attributes("href")])).toEqual([
            ["open-record", "members.open", "/members/1"],
            ["open-record", "members.open", "/members/2"],
        ]);
        expect(wrapper.findAll("[data-testid='open-record']")).toHaveLength(2);

        wrapper.unmount();
    },

    "nodes/table-editable-bags.json": () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: loadFixture<OrielNode>("nodes/table-editable-bags.json") } });
        const reach = (id: string) => wrapper.get(`[data-testid="${id}"]`);

        // Each editable column's bag lands on its own control; the cell bag stays on the td.
        expect(reach("estimate-control").element.tagName).toBe("INPUT");
        expect(reach("done-control").attributes("role")).toBe("checkbox");
        expect(reach("status-control").attributes("role")).toBe("combobox");
        expect(reach("estimate-cell").element.tagName).toBe("TD");
        expect(reach("estimate-cell").find("[data-testid='estimate-control']").exists()).toBe(true);

        wrapper.unmount();
    },

    "nodes/table-content-grid.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-content-grid.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });
        const list = wrapper.find('[data-slot="table-layout-list"]');

        // The grid map becomes the literal class table's classes, md two and xl three, and the
        // records draw as cards rather than rows of a divided list.
        expect(list.classes()).toEqual(expect.arrayContaining(["grid", "md:grid-cols-2", "xl:grid-cols-3"]));
        expect(wrapper.findAll('[data-slot="table-layout-row"]').length).toBe(2);
        expect(wrapper.find('[data-slot="table-layout-row"]').classes()).toContain("rounded-xl");
    },

    "nodes/table-layout-columns.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-layout-columns.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // A second rendering mode: no table element at all, as in v5, which is the difference from
        // a headed table missing its thead.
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

        expect(wrapper.text()).toContain("Nightly backup finished");
        expect(wrapper.text()).toContain("Every volume completed without error.");

        // The anchor descends past the image to the first eligible text child, and nothing nests
        // inside it.
        const anchors = wrapper.findAll("a[data-slot='table-row-link']");
        expect(anchors.length).toBe(2);
        expect(anchors[0]!.attributes("href")).toBe("/inbox/1");
        expect(anchors[0]!.text()).toBe("Nightly backup finished");
        expect(anchors[0]!.find("a").exists()).toBe(false);
        expect(anchors[0]!.find("button").exists()).toBe(false);
        expect(anchors[0]!.find("img").exists()).toBe(false);
    },

    // The four scalar entries, their decorations and the placeholder path. The value cells render
    // through the same component a table row uses, so these target the shared cell slots.
    "nodes/infolist.json": () => {
        const node = loadFixture<OrielNode>("nodes/infolist.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const labels = wrapper.findAll("[data-slot='entry-label']").map((l) => l.text());
        expect(labels).toEqual(["Name", "Status", "Notes", "Featured", "Avatar", "Colour"]);

        expect(wrapper.text()).toContain("Ada Lovelace");

        // A decorated text entry becomes a badge, exactly as a decorated cell does.
        expect(wrapper.find("[data-slot='badge']").text()).toBe("Active");

        // A blank value WITH a placeholder shows it. The positive control is the Name entry above,
        // which proves a non-blank value still renders its value rather than the whole list
        // collapsing to placeholders.
        expect(wrapper.find("[data-slot='entry-placeholder']").text()).toBe("No notes yet");

        // The image alt is always present, falling back to the derived label, never the raw
        // attribute name.
        expect(wrapper.find("img").attributes("alt")).toBe("Avatar");
        expect(wrapper.find("[data-slot='table-color']").exists()).toBe(true);
    },

    // The structured pair. The repeatable arrives expanded by the server, so the renderer walks
    // ordinary children and resolves nothing.
    "nodes/infolist-structured.json": () => {
        const node = loadFixture<OrielNode>("nodes/infolist-structured.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const keys = wrapper.findAll("[data-slot='key-value-entry-key']").map((k) => k.text());
        expect(keys).toEqual(["Region", "Tier"]);

        const items = wrapper.findAll("[data-slot='repeatable-entry-items'] > *");
        expect(items.length).toBe(2);
        expect(items[0]!.text()).toContain("Spec");
        expect(items[1]!.text()).toContain("Grace");
    },

    "nodes/color-column.json": () => {
        const node = loadFixture<OrielNode>("nodes/color-column.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The named swatch, the copyable variant, and the ring both carry. accent is #ffffff and
        // #0a0a0a on purpose: without the ring those two rows are invisible in one mode each.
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

        // Three filter shapes are declared, so the trigger renders. The fixture's table reads its
        // query (a records() array would draw no filters, core ADR-0011 amendment of 2026-12-02),
        // so the multiple role filter's default arrives as a value and the trigger counts it.
        expect(wrapper.find('[data-slot="table-filters-trigger"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="table-filters-count"]').text()).toBe("1");
        expect(wrapper.text()).toContain("Ada Lovelace");
    },

    "nodes/table-filter-searchable.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-filter-searchable.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // Searchable filters render; the popover combobox is covered in table-filters.test.ts, and
        // this pins that the fixture mounts.
        expect(wrapper.find('[data-slot="table"]').exists()).toBe(true);
        expect(wrapper.find('[data-slot="table-filters-trigger"]').exists()).toBe(true);
        expect(wrapper.text()).toContain("Ada Lovelace");
    },

    "nodes/table-filter-schema.json": async () => {
        const node = loadFixture<OrielNode>("nodes/table-filter-schema.json");
        const wrapper = mount(OrielNodeRenderer, { attachTo: document.body, props: { node } });

        await wrapper.find('[data-slot="table-filters-trigger"]').trigger("click");

        // A filter carrying its own schema (the "registered" base filter) renders that schema's
        // fields (the from/to pickers in the fixture's grid) in place of the base-filter checkbox.
        // Reka's Popover teleports its content to document.body, so this queries there, as
        // table-filters.test.ts does.
        const registeredFilter = document.body.querySelector('[data-slot="table-filter-registered"]');
        expect(registeredFilter).not.toBeNull();

        // The shared grid region marks itself with the `grid` class rather than a
        // data-oriel-container attribute, which belongs to columns-layout rendering, so the class
        // is the signal.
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

    // filtersLayout "before-content" renders the filter form as a sibling block ahead of the
    // table, visible without opening any popover.
    "nodes/table-filters-placement.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-filters-placement.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const filterRow = wrapper.find('[data-slot="table-filter-role"]');
        expect(filterRow.exists()).toBe(true);

        const table = wrapper.find('[data-slot="table"]');
        expect(table.exists()).toBe(true);
        expect(filterRow.element.compareDocumentPosition(table.element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    },

    // An individually searchable column gets its own search input; a column searchable only
    // globally (here, "name") gets none.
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

        // formatStateUsing uppercased the role at serialization.
        expect(wrapper.text()).toContain("OWNER");
        expect(wrapper.text()).toContain("ADMIN");
    },

    // The fixture says only that striping is on and extreme links were asked for; which rows carry
    // the stripe is the renderer's rule, and the pager controls sit behind a multi-page gate this
    // single-page table does not clear. Both halves are read.
    "nodes/table-row-chrome.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-row-chrome.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const dataRows = wrapper.findAll("tbody tr[data-oriel-row-key]");
        expect(dataRows).toHaveLength(3);

        // As in v5: the first row bare, the second tinted.
        expect(dataRows[0]!.classes()).not.toContain("bg-muted/40");
        expect(dataRows[1]!.classes()).toContain("bg-muted/40");
        expect(dataRows[2]!.classes()).not.toContain("bg-muted/40");

        // The flag rides a static source so the two sources keep one pagination
        // shape, and a static source is always ONE page, so nothing draws.
        expect(wrapper.find('[data-slot="pagination-first"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="pagination-last"]').exists()).toBe(false);
    },

    // The modal chrome members. A fixture can pin the trigger and the chrome block it carries:
    // reka teleports the dialog out of happy-dom, so no unit asserts modal DOM. Each member is
    // asserted in modal.test.ts, where OrielModal is mounted directly, and painted in the browser
    // suite.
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

    // The action chrome. The dropdown geometry is asserted on the open panel, because those levers
    // exist only once it is mounted, and a closed group would pass a presence check having drawn
    // nothing.
    "nodes/action-chrome.json": async () => {
        const node = loadFixture<OrielNode>("nodes/action-chrome.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });

        const trigger = wrapper.get('[data-slot="dropdown-menu-trigger"]');
        // tooltip() on the trigger, the control that has no label of its own to say what the menu
        // holds.
        expect([trigger.attributes("title"), trigger.attributes("data-grace-area-trigger")]).toEqual([undefined, ""]);

        await trigger.trigger("click");
        await new Promise((resolve) => setTimeout(resolve, 0));

        const panel = document.querySelector('[data-slot="dropdown-menu-content"]');
        expect(panel).not.toBeNull();
        expect(panel!.getAttribute("data-side")).toBe("top");
        expect(panel!.getAttribute("data-align")).toBe("start");
        // dropdownWidth rides a bounded literal class rather than an inline width: the vendored
        // panel pins its width to a CSS custom property a plain class cannot beat.
        expect(panel!.className).toContain("max-w-sm");
        expect((panel as HTMLElement).style.maxHeight).toBe("20rem");

        // The trigger chrome on the items themselves.
        expect(document.body.textContent).toContain("Save");
        expect(document.body.textContent).toContain("Replicate");

        wrapper.unmount();
    },

    // The actions inline as one toolbar named by the group's label, the nested group its own
    // menu trigger inside the run, and no trigger of the group's own.
    "nodes/action-button-group.json": () => {
        const node = loadFixture<OrielNode>("nodes/action-button-group.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });

        const toolbar = wrapper.get('[role="toolbar"]');
        expect(toolbar.attributes("aria-label")).toBe("Post actions");

        const buttons = [...toolbar.element.querySelectorAll<HTMLButtonElement>(":scope > button")];
        expect(buttons.map((button) => button.textContent?.trim())).toEqual(["Edit", "Duplicate", "More"]);
        expect(buttons.map((button) => button.tabIndex)).toEqual([0, -1, -1]);
        expect(buttons[2]!.getAttribute("data-slot")).toBe("dropdown-menu-trigger");

        wrapper.unmount();
    },

    // The table-level chrome. The fixture has zero rows, so the empty state is under test rather
    // than an unreachable branch; the search box is asserted through its resolved placeholder,
    // since the member carries no prop of its own.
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
        // A real Action node rather than a lookalike: the whole action vocabulary reaches it, so it
        // renders the same control the toolbar draws for the same node.
        expect(actions.html()).toContain("Invite a member");
        expect(actions.findAll("button, a").length).toBe(1);

        // The FILTERED branch is a different empty state with its own words, and
        // an unfiltered table never reaches it.
        expect(wrapper.find('[data-slot="table-empty-filtered"]').exists()).toBe(false);
    },

    // The per-column chrome. Every assertion is geometry or a resolved attribute rather than a
    // prop's presence: a width reaching no style attribute and a wrapHeader reaching no class both
    // pass a presence check on an unchanged header.
    "nodes/table-column-chrome.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-column-chrome.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const headers = wrapper.findAll("thead th[data-oriel-col]");
        expect(headers).toHaveLength(3);

        // width() reaches the header cell's inline style verbatim, as in v5.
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

        // disabledClick() on a column that DECLARES a url renders no anchor at all, the pairing
        // worth pinning: v5 keeps the url and makes it unclickable rather than refusing the
        // combination.
        expect(wrapper.findAll("tbody a").length).toBe(0);
        expect(roleCells[2]!.text()).toContain("ada");
    },

    // The fixture declares the endpoint but not the active mode, the resting state of a
    // reorderable table: the toggle is offered, and nothing else has changed yet.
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

        // The live region exists from FIRST PAINT and is empty, the documented condition for a live
        // region to be observed at all: injecting the element and its text in one tick is missed by
        // many screen readers.
        const live = wrapper.get('[data-slot="table-record-reorder-live"]');
        expect(live.attributes("aria-live")).toBe("assertive");
        expect(live.text()).toBe("");

        expect(wrapper.findAll("tbody tr").map((row) => row.attributes("data-oriel-row-key"))).toEqual(["1", "2", "3"]);
    },

    // `paginated(false)`. The fixture pins a set of absences on the wire, so this pins that the
    // absence draws no bar and does not break what read the missing block: the selection's
    // matching total.
    "nodes/table-unpaginated.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-unpaginated.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // No block, so no bar, and the per-page control goes with it rather
        // than being left behind on its own.
        expect(wrapper.find('[data-slot="table-per-page"]').exists()).toBe(false);
        expect(wrapper.find("nav").exists()).toBe(false);
        expect(wrapper.findAll("tbody tr")).toHaveLength(3);

        // The matching total cannot come off the pagination block alone, or an unpaginated
        // selectable table would offer "Select all 0" and count nothing.
        return wrapper.findAll('[data-slot="table-select-row"]')[0]!.trigger("click").then(() => {
            expect(wrapper.get('[data-slot="table-selection-count"]').text()).toContain("1 selected");
            expect(wrapper.get('[data-slot="table-select-all-matching"]').text()).toContain("Select all 3");
        });
    },

    // `maxSelectableRecords()`: cap 2 over 3 rows, so every state the cap has is reachable in one
    // mount.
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

                // At the cap the third row's control stops working AND SAYS SO, the deliberate
                // divergence: v5 leaves it bare.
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

    // `RecordActionsPosition` at `before-cells`. The property under test is painted position,
    // which index the actions cell occupies in each row, so every assertion reads an index; a
    // presence check would pass with the cell last.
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

        // The footer, where the two spacers sit on OPPOSITE edges and so is the row a position
        // change is most likely to break: the actions spacer led, the selection spacer followed,
        // and NOTHING trails the summary values. Three data columns' worth of cells, not four.
        const footerCells = wrapper.get("tfoot").findAll("td");
        expect(footerCells).toHaveLength(4);
        expect(footerCells[3]!.attributes("data-oriel-summary-key")).toBe("hours");

        // Every row carries the same cell count, the invariant a moved cell breaks by being added
        // on one edge and not removed from the other.
        const bodyCells = wrapper.findAll("tbody tr")[0]!.findAll("td").length;
        expect(bodyCells).toBe(footerCells.length);
        expect(heads).toHaveLength(footerCells.length);

        // The shrink's gate, first half. This fixture declares no alignment, so the cell is worth
        // its content. The gate reads the alignment rather than the position, so it holds for a
        // leading cell and a trailing one alike. A class assertion cannot see a broken layout, so
        // the painted geometry is asserted in the browser suite; this pins the condition, and the
        // alignment fixture below the other side.
        for (const row of wrapper.findAll("tbody tr")) {
            const cell = row.findAll("td")[0]!;

            // `w-0` is the discriminator and `whitespace-nowrap` is not: the vendored TableCell
            // carries nowrap unconditionally. The redundant class is kept because it states the
            // intent and survives a re-vendoring, and it is asserted so the property holds however
            // it is supplied.
            expect(cell.classes()).toContain("w-0");
            expect(cell.classes()).toContain("whitespace-nowrap");
            // `text-right` is inert against the flex row, so it is absent; asserting that stops it
            // returning as a no-op.
            expect(cell.classes()).not.toContain("text-right");
        }
    },

    // `recordActionsAlignment()`, v5's separate setter for how the actions justify within their
    // cell. The wire value must reach the flex row rather than the <td>, where `text-align` is
    // inert against the flex container, so an assertion on the cell would pass while the buttons
    // did not move. The painted position is asserted in the browser suite.
    "nodes/table-record-actions-alignment.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-record-actions-alignment.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const cells = wrapper.findAll('[data-slot="table-row-actions"]');
        expect(cells.length).toBeGreaterThan(0);

        for (const cell of cells) {
            const row = cell.get("div.flex");

            expect(row.classes()).toContain("justify-center");
            // The positional default this replaces. Asserting its absence stops the test passing
            // on a row carrying both, which a naive class append produces.
            expect(row.classes()).not.toContain("justify-end");
            // And it stays off the cell, where it would be inert.
            expect(cell.classes()).not.toContain("justify-center");

            // The shrink's gate, second half. A shrunk cell has no free track, so every
            // justification inside it paints identically; a declared alignment is a claim about a
            // track, so the cell keeps one.
            expect(cell.classes()).not.toContain("w-0");
            // nowrap is not asserted absent here: the vendored cell supplies it to every actions
            // cell regardless of the gate, so only `w-0` distinguishes a shrunk cell.
            expect(cell.classes()).toContain("whitespace-nowrap");
        }
    },

    // `reorderRecordsTriggerAction()`. The label arrives through the translations block and the
    // icon through the reorder block.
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

        // The composed accessible name: the column label plus the row's identity, so a table of
        // switches is not fifteen identical ones.
        const toggles = wrapper.findAll('[data-slot="table-edit-toggle"]');
        expect(toggles[0]!.attributes("aria-label")).toBe("Done for Ship the wire");

        // `archived` is a ToggleColumn with no endpoint: an editable type is not a grant of write
        // access, so it renders inert.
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

        // The lazy column has no list until opened and still names the value it holds from the
        // cell's own pair. Row 2 holds nothing, so it shows the placeholder.
        const ownerRowOne = triggers.find((t) => t.attributes("aria-label") === "Owner for Ship the wire")!;
        const ownerRowTwo = triggers.find((t) => t.attributes("aria-label") === "Owner for Write the guide")!;
        expect(ownerRowOne.text()).toBe("Ada Lovelace");
        expect(ownerRowTwo.text()).toBe("Unassigned");

        // Nothing was fetched to render any of that: the lazy request happens on open.
        expect(wrapper.html()).not.toContain("Grace Hopper");
    },

    "nodes/builder-add-between.json": () => {
        const node = loadFixture<OrielNode>("nodes/builder-add-between.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // TWO blocks and ONE gap, the whole geometry of the member: the slot after the LAST block
        // is the bottom add control, and drawing both would offer one position twice.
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
    "nodes/builder-search.json": async () => {
        const node = loadFixture<OrielNode>("nodes/builder-search.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });

        await wrapper.get('[data-slot="oriel-builder-add"]').trigger("click");
        await flushPromises();

        // The replaced prompt names the box; the untouched message sits in a live region that
        // exists, empty, before any search.
        const search = document.body.querySelector('[data-slot="oriel-builder-picker-search"]');
        expect(search?.getAttribute("aria-label")).toBe("Find a block");
        expect(document.body.querySelector('[data-slot="oriel-builder-picker-no-results"]')?.getAttribute("role")).toBe("status");
        // A popover over a listbox, since a menu cannot own a text field.
        expect(document.body.querySelector('[data-slot="oriel-builder-picker"]')?.getAttribute("role")).toBe("dialog");
        expect(document.body.querySelectorAll('[data-slot="oriel-builder-picker-entries"] [role="option"]')).toHaveLength(2);

        wrapper.unmount();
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

        // The composed name moved onto the input, the control a reader focuses in this mode.
        expect(named("Status for Ship the wire")).toBeDefined();

        // A table-wide list still names the value it holds, and the LAZY column
        // still does so from the cell's own pair with nothing fetched. Row 2 holds
        // nothing, so its input is empty and the placeholder speaks.
        expect((named("Status for Ship the wire").element as HTMLInputElement).value).toBe("To do");
        expect((named("Owner for Ship the wire").element as HTMLInputElement).value).toBe("Ada Lovelace");
        expect((named("Owner for Write the guide").element as HTMLInputElement).value).toBe("");
        expect(named("Owner for Write the guide").attributes("placeholder")).toBe("Unassigned");

        // Nothing was fetched to render any of it: the lazy request happens on open.
        expect(wrapper.html()).not.toContain("Grace Hopper");
    },
    "nodes/table-editable-select-tail.json": async () => {
        const node = loadFixture<OrielNode>("nodes/table-editable-select-tail.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        await nextTick();

        // `native` draws the browser's select for priority alone; status keeps the listbox and
        // owner the combobox, so the flag is read per column.
        const natives = wrapper.findAll<HTMLSelectElement>('select[data-slot="native-select"]');
        expect(natives).toHaveLength(2);
        expect(natives.map((select) => select.attributes("aria-label"))).toEqual(["Priority for Ship the wire", "Priority for Write the guide"]);
        expect(natives[0]!.element.value).toBe("high");
        expect(wrapper.findAll('[data-slot="table-edit-select"]')).toHaveLength(2);
        expect(wrapper.findAll('[data-slot="table-edit-select-search"]')).toHaveLength(2);

        // The per-row list carries its disabled flag to the cell that holds it, and a row
        // holding a value its own list does not disable still names it.
        expect(wrapper.findAll('[data-slot="table-edit-select"]').map((trigger) => trigger.text())).toEqual(["To do", "Done"]);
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

        // The row anchor hops off title (which claimed its own url) onto summary, the next
        // eligible column.
        const anchors = firstDataRow.findAll("a");
        const rowLink = anchors.find((a) => a.attributes("href") === "/docs/1" && a.text() === "How a node serializes");
        expect(rowLink).toBeDefined();

        // THE INVARIANT: no anchor anywhere in the row contains another anchor,
        // and none contains a button. v5's table mode nests nothing: one a, button or div per cell.
        for (const anchor of anchors) {
            expect(anchor.element.querySelector("a")).toBeNull();
            expect(anchor.element.querySelector("button")).toBeNull();
        }

        // The per-record url resolved for row 1 and not for row 2.
        expect(anchors.some((a) => a.attributes("href") === "/people/1")).toBe(true);
        expect(rows[2]!.findAll("a").some((a) => a.attributes("href")?.startsWith("/people"))).toBe(false);

        // The cell action is a real <button> showing the cell's content, named by the action's
        // label and that content.
        const actionButton = firstDataRow.findAll("button").find((b) => visibleText(b.element) === "Archive")!;
        expect(accessibleName(actionButton.element)).toBe("Archive this document, Archive");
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

        // A form-modal action renders only its trigger; the modal opens through the host on click,
        // so its fields are not inline.
        const button = wrapper.get("button");
        expect(button.text()).toBe("Edit");
        expect(wrapper.find("form").exists()).toBe(false);
    },

    "nodes/action-modal-reactive.json": () => {
        const node = loadFixture<OrielNode>("nodes/action-modal-reactive.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The page's endpoint rides the action node and is consumed by the modal it opens, never
        // drawn: the trigger is an ordinary button, the fields stay in the children until the host
        // opens the modal, and the endpoint does not leak onto the DOM.
        const button = wrapper.get("button");

        expect(button.text()).toBe("Estimate delivery");
        expect(button.attributes("reactive")).toBeUndefined();
        expect(wrapper.find("form").exists()).toBe(false);
    },

    "nodes/action-modal-reads-parent.json": () => {
        const node = loadFixture<OrielNode>("nodes/action-modal-reads-parent.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // readsParent is consumed by the modal it opens (a re-evaluation as it opens, carrying the
        // chain), never drawn: the trigger is an ordinary button that submits no form.
        const button = wrapper.get("button");

        expect(button.text()).toBe("Generate reference");
        expect(button.attributes("type")).toBe("button");
        expect(button.attributes("readsparent")).toBeUndefined();
        expect(wrapper.find("form").exists()).toBe(false);
    },

    "nodes/action-modal-opens-after-mount.json": () => {
        const node = loadFixture<OrielNode>("nodes/action-modal-opens-after-mount.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // opensAfterMount is consumed by the click (a mount pass before any modal), never drawn.
        const button = wrapper.get("button");

        expect(button.text()).toBe("Assign owner");
        expect(button.attributes("type")).toBe("button");
        expect(button.attributes("opensaftermount")).toBeUndefined();
        expect(wrapper.find("form").exists()).toBe(false);
    },

    "nodes/action-modal-refused-at-mount.json": () => {
        const node = loadFixture<OrielNode>("nodes/action-modal-refused-at-mount.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // A refused reader's trigger alone: no modal arrived, and the click asks the server first
        // (refused-at-mount.test.ts).
        const button = wrapper.get("button");

        expect(button.text()).toBe("Rename plan");
        expect(button.attributes("opensaftermount")).toBeUndefined();
        expect(wrapper.find("form").exists()).toBe(false);
    },

    "nodes/action-confirm-refused-at-mount.json": () => {
        const node = loadFixture<OrielNode>("nodes/action-confirm-refused-at-mount.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        const button = wrapper.get("button");

        expect(button.text()).toBe("Purge plan");
        expect(document.body.querySelector('[role="alertdialog"]')).toBeNull();
    },

    "nodes/action-posts-state.json": () => {
        const node = loadFixture<OrielNode>("nodes/action-posts-state.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The mark is read on click (form-state-call.test.ts), never drawn.
        const button = wrapper.get("button");

        expect(button.text()).toBe("Send email");
        expect(button.attributes("postsstate")).toBeUndefined();
    },

    "nodes/action-confirm-opens-after-mount.json": () => {
        const node = loadFixture<OrielNode>("nodes/action-confirm-opens-after-mount.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // A confirmation mounting first draws its trigger alone; the dialog waits for the answer.
        const button = wrapper.get("button");

        expect(button.text()).toBe("Archive plan");
        expect(button.attributes("opensaftermount")).toBeUndefined();
        expect(document.body.querySelector('[role="alertdialog"]')).toBeNull();
    },

    "nodes/action-modal-content-opens-after-mount.json": () => {
        const node = loadFixture<OrielNode>("nodes/action-modal-content-opens-after-mount.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The content belongs to the modal, which the click opens after its mount pass.
        const button = wrapper.get("button");

        expect(button.text()).toBe("Preview plan");
        expect(wrapper.text()).not.toContain("What the plan will look like.");
    },

    "nodes/action-modal-content-names-row.json": () => {
        const node = loadFixture<OrielNode>("nodes/action-modal-content-names-row.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The row's key and the formless bit are the modal's, read when its mount pass answers; the
        // trigger draws alone and leaks neither.
        const button = wrapper.get("button");

        expect(button.text()).toBe("Peek");
        expect(button.attributes("formless")).toBeUndefined();
        expect(button.attributes("record")).toBeUndefined();
        expect(wrapper.text()).not.toContain("What the row holds.");
    },

    "nodes/action-modal-table-names-row.json": () => {
        const node = loadFixture<RowActionNode>("nodes/action-modal-table-names-row.json");
        // The outer row's substitution fills the table's own placeholder, as it fills the row
        // modal's actions, and hands the table nothing of its own to pass on as an outer row.
        const table = substituteRowActionKey(node, "3").slots?.["modal-content"]?.[0];

        expect(table?.props.record).toBe("3");
        expect(table?.props).not.toHaveProperty("outerRecord");

        const wrapper = mount(OrielNodeRenderer, { props: { node: table as OrielNode } });

        expect(wrapper.find("table").exists()).toBe(true);
        expect(wrapper.html()).not.toContain('record="3"');
    },

    "nodes/action-modal-record.json": () => {
        const node = loadFixture<OrielNode>("nodes/action-modal-record.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The row's modal carries no fields until it names its row, and still opens a modal: the
        // trigger is an ordinary button and the record placeholder never reaches the DOM.
        const button = wrapper.get("button");

        expect(button.text()).toBe("Rename");
        expect(button.attributes("record")).toBeUndefined();
        expect(wrapper.find("form").exists()).toBe(false);
    },

    "nodes/action-reactive-key.json": () => {
        const node = loadFixture<OrielNode>("nodes/action-reactive-key.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The round trip's name is the renderer's to post (tests/outer-row-key.test.ts), never an attribute.
        expect(wrapper.get("button").text()).toBe("Rename");
        expect(wrapper.html()).not.toContain("table:rename");
    },

    "nodes/export-action.json": () => {
        const node = loadFixture<OrielNode>("nodes/export-action.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // An export is the ordinary modal-form action: its trigger renders, the column map stays in
        // the children until the host opens the modal, and the table-state flag is consumed there.
        const button = wrapper.get("button");

        expect(button.text()).toBe("Export parity members");
        expect(button.attributes("carriestablestate")).toBeUndefined();
        expect(wrapper.find("form").exists()).toBe(false);
    },

    "nodes/import-action.json": () => {
        const node = loadFixture<OrielNode>("nodes/import-action.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // An import is the ordinary modal-form action too: its trigger renders, and the upload and
        // the example link stay in the children and the content slot until the host opens it.
        const button = wrapper.get("button");

        expect(button.text()).toBe("Import parity members");
        expect(wrapper.find("form").exists()).toBe(false);
        expect(wrapper.find("input[type=file]").exists()).toBe(false);
    },

    "nodes/attach-action.json": () => {
        const node = loadFixture<OrielNode>("nodes/attach-action.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // An attach action is the ordinary modal-form action, so this asserts reuse: it renders
        // its trigger only, and the record select plus the pivot fields stay in the children until
        // the host opens the modal.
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

        // The same three serialized row actions draw differently per row: the live row hides the
        // two trash-only ones, the trashed row hides delete. Both directions, because "the button
        // is gone" passes on a broken button.
        const labels = (index: number): string[] =>
            rows[index]!
                .findAll("button")
                .map((el) => el.text().trim())
                .filter((text) => text !== "");

        expect(labels(0)).toEqual(["Delete"]);
        expect(labels(1)).toEqual(["Restore", "Force delete"]);

        // The fixture's table is a records() array, which sends no filters (core ADR-0011 amendment
        // of 2026-12-02), so the trashed filter and its trigger are not drawn; the trashed filter's
        // v5 wording is pinned server-side on the query path.
        expect(wrapper.find('[data-slot="table-filters-trigger"]').exists()).toBe(false);
    },

    "nodes/table-record-action-record-url.json": async () => {
        const node = loadFixture<OrielNode>("nodes/table-record-action-record-url.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });
        const cells = wrapper.findAll('[data-slot="table-row-actions"]');

        // Edit carries no url on its node: each row's own `_actionUrls` names it. View beside it
        // is still the `{key}` template, so the two read apart.
        hoisted.visit.mockClear();

        for (const cell of cells) {
            for (const button of cell.findAll("button")) {
                await button.trigger("click");
            }
        }

        const visits = hoisted.visit.mock.calls.map((call) => call[0]);

        expect(visits).toEqual(["/payment-methods/card-x1/edit", "/payment-methods/1", "/payment-methods/invoice-y2/edit", "/payment-methods/2"]);
    },

    "nodes/table-bulk-actions.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-bulk-actions.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="table"]').exists()).toBe(true);

        // The selection checkbox column is renderer-injected when a bulk action exists: a header
        // select-all and one checkbox per row.
        expect(wrapper.find('[data-slot="table-select-page"]').exists()).toBe(true);
        expect(wrapper.findAll('[data-slot="table-select-row"]')).toHaveLength(3);

        // A plain toolbar action is always visible; the bulk affordances stay hidden until a row
        // is selected.
        expect(wrapper.text()).toContain("New member");
        expect(wrapper.find('[data-slot="bulk-action"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="table-selection-count"]').exists()).toBe(false);
    },

    "nodes/table-header.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-header.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="table-heading"]').text()).toBe("Team members");
        expect(wrapper.find('[data-slot="table-description"]').text()).toBe("Everyone with access to this workspace.");
        expect(wrapper.find('[data-slot="table-header-actions"]').text()).toContain("New member");
        expect(wrapper.find('[data-slot="table-header-region"]').attributes("data-actions-position")).toBe("bottom");

        // The region precedes the body in the DOM, the order v5 renders and the only meaning of
        // "above the table". The painted geometry is asserted in the browser suite; this is the
        // ordering half.
        const header = wrapper.find('[data-slot="table-header-region"]').element;
        const body = wrapper.find('[data-slot="table"]').element;

        expect(header.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    },

    "nodes/table-reconciled-selection.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-reconciled-selection.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The survivors arrive as the table's own selection, so the banner reports two of the
        // three rows without a click.
        expect(wrapper.find('[data-slot="table-selection-count"]').text()).toContain("2 selected");
        expect(wrapper.findAll('[data-slot="table-select-row"][data-state="checked"]')).toHaveLength(2);
    },

    "nodes/repeatable-entry-table.json": () => {
        const node = loadFixture<OrielNode>("nodes/repeatable-entry-table.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // Headings from the declared columns, one row per item, the cells the same expanded
        // entries.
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

        // Each run's summary row sits inside the body, directly after the run's last record,
        // rather than in the footer.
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

        expect(wrapper.get('[data-slot="table-summary"]').text()).toContain("28");
    },
    "nodes/table-groups-only.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-groups-only.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });
        const bodyRows = wrapper.findAll("tbody tr");

        // A groupsOnly() report is one summary row per group and nothing else, each headed by the
        // group as the row's header.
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

        // No page checkbox, and a group checkbox on every heading. The fixture folds its groups by
        // default, so no row renders to carry one.
        expect(wrapper.findAll('[data-slot="table-group-select"]')).toHaveLength(3);
        expect(wrapper.find('[data-slot="table-select-page"]').exists()).toBe(false);
    },
    "nodes/table-record-groups.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-record-groups.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // One header row per server-declared run, where the descriptors say and nowhere else.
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

        // The heading is a real heading element, so the grouping is navigable rather than only
        // visible: v5's second level, one below the table's heading when it has one.
        expect(headers[0]!.get('[data-slot="table-group-heading"]').element.tagName).toBe(
            wrapper.find('[data-slot="table-heading"]').exists() ? "H3" : "H2",
        );

        // collapsible() plus collapsedGroupsByDefault() starts every run folded, so no body row
        // renders under the headers, and the toggle says so through aria-expanded.
        const toggles = wrapper.findAll('[data-slot="table-group-toggle"]');
        expect(toggles).toHaveLength(3);
        expect(toggles[0]!.attributes("aria-expanded")).toBe("false");
        expect(toggles[0]!.attributes("aria-label")).toBe("Toggle Role: owner");
    },

    "nodes/table-row-header.json": () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: loadFixture<OrielNode>("nodes/table-row-header.json") } });

        // One row header per row, and the same column pinned, heading included.
        expect(wrapper.findAll('tbody th[scope="row"]').map((cell) => cell.text())).toEqual(["Ada Lovelace", "Grace Hopper"]);
        expect(wrapper.findAll("[data-oriel-sticky]").map((cell) => cell.text())).toEqual(["Name", "Ada Lovelace", "Grace Hopper"]);
    },

    "nodes/table-selection.json": () => {
        const node = loadFixture<OrielNode>("nodes/table-selection.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The checkbox column exists with no bulk action, because the table asked for one.
        expect(wrapper.find('[data-slot="table-select-page"]').exists()).toBe(true);

        // Three rows, and the one the predicate refused renders no checkbox at all rather than a
        // disabled one, as in v5.
        expect(wrapper.findAll("tbody tr")).toHaveLength(3);
        expect(wrapper.findAll('[data-slot="table-select-row"]')).toHaveLength(2);

        // The selection-carrying plain action stays mounted and disables itself while nothing is
        // selected.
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

    "nodes/action-arguments.json": () => {
        const node = loadFixture<OrielNode>("nodes/action-arguments.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The seal is opaque here and rides the action's own request, never the DOM.
        const button = wrapper.get("button");

        expect(button.text()).toBe("Delete post");
        expect(button.attributes("arguments")).toBeUndefined();
        expect(wrapper.html()).not.toContain(node.props?.arguments as string);
    },

    "nodes/action-modal-submit-action.json": () => {
        const node = loadFixture<OrielNode>("nodes/action-modal-submit-action.json");
        const second = node.slots?.["modal-footer-actions"]?.[0];
        const wrapper = mount(OrielNodeRenderer, { props: { node: second! } });

        // Drawn alone, outside its modal's form, the second submit is a gray button with nothing
        // to submit; inside the form it submits it (tests/actionArguments.test.ts).
        expect(wrapper.get("button").text()).toBe("Create another");
        expect(wrapper.get("button").attributes("type")).toBe("button");
        expect(second?.props).toMatchObject({ submitsModal: true, keepsModalOpen: true });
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

    "nodes/date-picker-trigger-bag.json": () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: loadFixture<OrielNode>("nodes/date-picker-trigger-bag.json") } });

        // Two bags, two elements: the trigger button and the field wrapper around it.
        expect(wrapper.find('[data-slot="popover-trigger"]').attributes("data-testid")).toBe("open-calendar");
        expect(wrapper.find('[data-slot="field"]').attributes("data-testid")).toBe("due-wrapper");
        expect(wrapper.findAll('[data-testid="open-calendar"]')).toHaveLength(1);
        wrapper.unmount();
    },

    "nodes/date-time-picker-trigger-bag.json": () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: loadFixture<OrielNode>("nodes/date-time-picker-trigger-bag.json") } });

        expect(wrapper.find('[data-slot="popover-trigger"]').attributes("data-testid")).toBe("open-calendar");
        wrapper.unmount();
    },

    "nodes/field-input-bags.json": () => {
        const wrapper = mount(OrielNodeRenderer, { props: { node: loadFixture<OrielNode>("nodes/field-input-bags.json") } });
        const reach = (id: string) => wrapper.get(`[data-testid="${id}"]`);

        // Each field type's bag lands on its own control, and the one wrapper bag stays on the
        // frame.
        expect(reach("title-control").element.tagName).toBe("INPUT");
        expect(reach("notes-control").element.tagName).toBe("TEXTAREA");
        expect(reach("terms-control").attributes("role")).toBe("checkbox");
        expect(reach("brand-control").attributes("type")).not.toBe("color");
        expect(reach("due-control").attributes("type")).toBe("date");
        expect(reach("start-control").attributes("type")).toBe("datetime-local");
        expect(reach("at-control").attributes("type")).toBe("time");
        expect(reach("at-control").attributes("data-analytics-id")).toBe("form.at");
        expect(wrapper.findAll('[data-testid="plan-option"]')).toHaveLength(2);
        expect(wrapper.findAll('[data-testid="tags-option"]')).toHaveLength(2);
        expect(wrapper.findAll('[data-testid="size-option"]')).toHaveLength(2);
        expect(reach("role-control").attributes("role")).toBe("combobox");
        expect(reach("labels-control").element.tagName).toBe("INPUT");
        expect(reach("attachment-control").attributes("type")).toBe("file");
        expect(reach("title-wrapper").attributes("data-slot")).toBe("field");
        expect(reach("title-control").attributes("data-slot")).not.toBe("field");

        wrapper.unmount();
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

        // The affordance the reader sees first is unchanged; the second submit lives inside the
        // modal this trigger opens.
        expect(wrapper.find("[data-oriel-select-create]").exists()).toBe(true);
        expect((node.props?.createOption as { createAnotherLabel?: string }).createAnotherLabel).toBe("Create & create another");
    },

    "nodes/morph-to-select.json": () => {
        const node = loadFixture<OrielNode>("nodes/morph-to-select.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The picker adds no node type, so this asserts that two ordinary types draw it: a
        // fieldset with two selects.
        const fieldset = wrapper.get("fieldset");
        expect(fieldset.text()).toContain("Assigned to");
        expect(wrapper.findAll('[data-oriel-select]')).toHaveLength(2);
        expect(wrapper.get('[data-oriel-select="assignable_id"]').attributes("disabled")).toBeDefined();
        expect(wrapper.get('[data-oriel-select="assignable_type"]').attributes("disabled")).toBeUndefined();
    },

    "nodes/morph-to-select-async.json": async () => {
        const node = loadFixture<OrielNode>("nodes/morph-to-select-async.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });

        // A model type is chosen, so the record selector is enabled and searches the url the
        // server wrote, discriminator included; the request itself is pinned in
        // select-breadth.test.ts.
        const key = wrapper.get('[data-oriel-select="assignable_id"]');
        expect(key.attributes("disabled")).toBeUndefined();
        expect(key.find("input").exists()).toBe(true);
        const keyProps = node.children![0]!.children![1]!.props!;
        expect(keyProps.optionsUrl).toBe("/tasks/options/assignable_id?type=project");
        expect(keyProps.options).toEqual([]);
        wrapper.unmount();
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

    "nodes/toggle-buttons-sizing.json": () => {
        const node = loadFixture<OrielNode>("nodes/toggle-buttons-sizing.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // Row lays the grid across; fullWidth fills each track; lg is the vendored lg height.
        const group = wrapper.get('[data-slot="toggle-buttons"]');
        expect(group.attributes("style")).toContain("repeat(2, minmax(0, 1fr))");
        expect(wrapper.get('[data-oriel-toggle-button="low"]').classes()).toEqual(expect.arrayContaining(["w-full", "h-9"]));
    },

    "nodes/checkbox-list.json": () => {
        const node = loadFixture<OrielNode>("nodes/checkbox-list.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Interests");
        const boxes = wrapper.findAll('[data-slot="checkbox"]');
        expect(boxes).toHaveLength(3);
        expect(boxes[0]!.attributes("aria-checked")).toBe("true");
    },

    // searchable() and bulkToggleable() land together because toggleAllCheckboxes() works over the
    // filtered view the reader sees.
    "nodes/checkbox-list-relationship.json": () => {
        const node = loadFixture<OrielNode>("nodes/checkbox-list-relationship.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });
        const group = wrapper.get('[role="group"][aria-labelledby]');
        const options = wrapper.findAll('[data-slot="checkbox-list-option"]');

        // A bare count applies from lg, as v5's columns(2) is ['lg' => 2] (ADR-0163 amendment 13).
        expect(group.classes()).toEqual(expect.arrayContaining(["grid", "grid-cols-1", "lg:grid-cols-2"]));
        expect(options.map((option) => option.get('[data-slot="field-description"]').text())).toEqual(["Project #1", "Project #2", "Project #3"]);
        expect(options[1]!.get('[role="checkbox"]').attributes("data-state")).toBe("checked");
        expect(options[0]!.get('[role="checkbox"]').attributes("data-state")).toBe("unchecked");
    },

    "nodes/checkbox-list-searchable.json": async () => {
        const node = loadFixture<OrielNode>("nodes/checkbox-list-searchable.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // searchable: the filter box carries the wire's own accessible name.
        // The positive control for the narrowing assertion below is right
        // here: every option renders before a query is typed.
        const search = wrapper.find('input[aria-label="Start typing to search…"]');
        expect(search.exists()).toBe(true);
        expect(wrapper.findAll('[data-slot="checkbox"]')).toHaveLength(3);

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

        // The load-bearing assertion: select-all under this filter reaches only the visible
        // option. A naive select-every-option looks identical until here, when PHP and Rust would
        // come back checked once the filter clears. (The full scoping matrix is in
        // tests/checkboxListBulkToggle.test.ts.)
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

    "nodes/file-upload-panel.json": () => {
        const node = loadFixture<OrielNode>("nodes/file-upload-panel.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The grid panel the wire names, with the tile ratio from the numeric wire value, and the
        // field's own translations for the controls it switched on.
        expect(wrapper.find('[data-slot="oriel-file-panel"]').attributes("data-panel-layout")).toBe("grid");
        expect(wrapper.find('[data-slot="oriel-file-list"]').exists()).toBe(false);
        expect(wrapper.find("input[type=file]").attributes("multiple")).toBeDefined();
    },

    "nodes/file-upload-editor.json": () => {
        const node = loadFixture<OrielNode>("nodes/file-upload-editor.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });
        const panels = wrapper.findAll('[data-slot="oriel-file-panel"]');

        expect(panels.map((panel) => panel.attributes("data-panel-layout"))).toEqual(["compact circle", "compact"]);
        expect(wrapper.findAll("input[type=file]")).toHaveLength(2);
    },

    "nodes/key-value.json": () => {
        const node = loadFixture<OrielNode>("nodes/key-value.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Metadata");
        const keys = wrapper.findAll('[aria-label="Property"]');
        expect(keys).toHaveLength(1);
        expect((keys[0]!.element as HTMLInputElement).value).toBe("role");
        expect(wrapper.find('[aria-label="Reorder row"]').exists()).toBe(true);

        // editableKeys, editableValues, addable and deletable are all ABSENT here and must read
        // TRUE, their v5 default: the key and value stay editable (never readonly), the add button
        // renders with the wire's own label, and the remove button renders too. This is the
        // positive control for the "nodes/key-value-locked.json" suppressions below.
        expect(keys[0]!.attributes("readonly")).toBeUndefined();
        expect(wrapper.find('[aria-label="Detail"]').attributes("readonly")).toBeUndefined();
        expect(wrapper.findAll("button").map((button) => button.text())).toContain("Add property");
        expect(wrapper.find('[aria-label="Remove row"]').exists()).toBe(true);
    },

    // editableKeys(false) renders the key input readonly rather than disabled, so a keyboard
    // reader can still reach and hear it; addable(false) and deletable(false) drop their buttons.
    // This fixture seeds no rows and cannot add one, so only addable's suppression is observable;
    // the others are asserted on a seeded row in tests/form-field-wave.test.ts, beside their
    // positive control.
    "nodes/key-value-locked.json": () => {
        const node = loadFixture<OrielNode>("nodes/key-value-locked.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Limits");

        // No default rows and addable: false, so there is no button at all. The positive control is
        // the "nodes/key-value.json" case above.
        expect(wrapper.findAll("button")).toHaveLength(0);
        expect(wrapper.findAll("input")).toHaveLength(0);
    },

    "nodes/rule-builder.json": () => {
        const node = loadFixture<OrielNode>("nodes/rule-builder.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // An empty tree says so and offers both ways to start one. maxNestingDepth is 2, so the
        // root list may hold an `or` node and its groups may not, which is why the add-group
        // affordance exists here.
        expect(wrapper.find('[data-slot="oriel-rule-builder-empty"]').text()).toBe("No rules yet.");
        expect(wrapper.find('[data-slot="oriel-rule-add"]').text()).toContain("Add rule");
        expect(wrapper.find('[data-slot="oriel-rule-add-group"]').text()).toContain("Add rule group");

        // Nothing incomplete yet, which is the positive control's other half:
        // the marker below only means something because it is absent here.
        expect(wrapper.find('[data-slot="oriel-rule-builder-incomplete"]').exists()).toBe(false);

        // The constraint picker's layout levers reach the menu. The fixture declares columns only;
        // the wire's width is the server's derivation from that count, which a client default
        // would hide (tests/ruleBuilderPicker.test.ts owns the rest).
        expect(node.props?.constraintPickerColumns).toBe(2);
        expect(node.props?.constraintPickerWidth).toBe("md");
    },

    // X-07: the rule builder draws inside the field frame, so the frame keys core sends reach the page.
    "nodes/rule-builder-frame.json": () => {
        const node = loadFixture<OrielNode>("nodes/rule-builder-frame.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });
        const root = wrapper.get('[data-probe="rules"]');

        expect(root.get('[data-slot="field-label"]').text()).toContain("Rules");
        expect(root.text()).toContain("Optional");
        expect(root.text()).toContain("Every rule must hold.");
        expect(root.find('[data-slot="oriel-rule-add"]').exists()).toBe(true);

        // The control group is named by the label and described by the helper text.
        const group = root.get('[data-slot="oriel-rule-builder"]');
        expect(group.attributes("aria-labelledby")).toBe(root.get('[data-slot="field-label"]').attributes("id"));
        expect(group.attributes("aria-describedby")).toBeTruthy();
    },

    "nodes/builder-flags.json": () => {
        const node = loadFixture<OrielNode>("nodes/builder-flags.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // Each block's own icon in its header, hidden from assistive technology beside the heading.
        const items = wrapper.findAll('[data-slot="oriel-builder-item"]');
        expect(items).toHaveLength(2);
        expect(items.every((item) => item.find('[data-slot="oriel-builder-item-icon"]').exists())).toBe(true);
        expect(items[0]!.find('[data-slot="oriel-builder-item-icon"]').attributes("aria-hidden")).toBe("true");

        // The grip and the pair both, no remove control, and no picker anywhere.
        expect(wrapper.findAll("[data-oriel-builder-grip]")).toHaveLength(2);
        expect(wrapper.findAll("[data-oriel-builder-move]")).toHaveLength(4);
        expect(wrapper.find('[aria-label^="Remove block"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="oriel-builder-add"]').exists()).toBe(false);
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

        expect(wrapper.findAll('[data-slot="oriel-builder-item"]')[0]!.html()).toContain("grid");
    },

    "nodes/builder-picker.json": () => {
        // The class half only: the picker's menu is portalled and opens on interaction, so a
        // fixture render pins that the node mounts, the trigger exists, and the levers rode the
        // wire in the adapter's shape (builder.test.ts covers the opened menu, the browser layer
        // the painted geometry).
        const node = loadFixture<OrielNode>("nodes/builder-picker.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(node.props?.blockPickerColumns).toEqual({ default: 2, lg: 3 });
        expect(node.props?.blockPickerWidth).toBe("2xl");
        expect(wrapper.find('[data-slot="oriel-builder-add"]').exists()).toBe(true);
    },

    "nodes/builder-unknown-type.json": () => {
        // The dev warning is part of the unknown-block contract: the reader is told by the
        // placeholder, the schema's author here. Asserted rather than silenced.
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

        // The stored type this schema no longer declares is named rather than dropped, read-only,
        // and carries no fields.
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

    "nodes/repeater-flags.json": () => {
        const node = loadFixture<OrielNode>("nodes/repeater-flags.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // A fixed list moved with the buttons alone: the pair on every row, named from the
        // translations bag, and no grip, remove control or add control.
        const items = wrapper.findAll('[data-slot="oriel-repeater-item"]');
        expect(items).toHaveLength(2);
        expect(items[0]!.find("[data-oriel-repeater-move=up]").attributes("aria-label")).toBe("Move item 1 up");
        expect(items[1]!.find("[data-oriel-repeater-move=down]").attributes("aria-label")).toBe("Move item 2 down");
        expect(wrapper.findAll("[data-oriel-repeater-move]")).toHaveLength(4);
        expect(wrapper.find("[data-oriel-repeater-grip]").exists()).toBe(false);
        expect(wrapper.find('[aria-label^="Remove item"]').exists()).toBe(false);
        expect(wrapper.find('[data-slot="oriel-repeater-add"]').exists()).toBe(false);
    },

    "nodes/repeater-chrome.json": () => {
        const node = loadFixture<OrielNode>("nodes/repeater-chrome.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // itemLabel() resolved per item, server side, against that item's row.
        expect(wrapper.findAll('[data-slot="oriel-repeater-item-label"]').map((label) => label.text()))
            .toEqual(["Kick-off", "Handover"]);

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

        // The identity is inert to the rendering: two rows that look like a plain repeater's, with
        // the record key riding as data.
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

    "nodes/repeater-item-actions.json": () => {
        const node = loadFixture<OrielNode>("nodes/repeater-item-actions.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });
        const items = wrapper.findAll('[data-slot="oriel-repeater-item"]');

        expect(items).toHaveLength(2);

        for (const item of items) {
            expect(item.findAll('[data-slot="oriel-item-actions"] button').map((button) => button.text())).toEqual([
                "Send invite",
                "Remove access",
            ]);
        }
    },
    "nodes/builder-item-actions.json": () => {
        const node = loadFixture<OrielNode>("nodes/builder-item-actions.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(
            wrapper.findAll('[data-slot="oriel-builder-item-header"] [data-slot="oriel-item-actions"] button').map((button) => button.text()),
        ).toEqual(["Pin block"]);
    },
    "nodes/repeater-simple.json": () => {
        const node = loadFixture<OrielNode>("nodes/repeater-simple.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // Two bare-value rows, each rendering the one field with the value the server resolved for
        // it.
        const items = wrapper.findAll('[data-slot="oriel-repeater-item"]');
        expect(items).toHaveLength(2);
        expect((items[0]!.find("input").element as HTMLInputElement).value).toBe("ada@example.com");
        expect((items[1]!.find("input").element as HTMLInputElement).value).toBe("grace@example.com");

        // No item header, v5's simple shape, and the field's label sr-only so each row's control
        // keeps its accessible name, the half v5 drops.
        expect(wrapper.find('[data-slot="oriel-repeater-item-header"]').exists()).toBe(false);
        const rowLabel = items[0]!.find('[data-slot="field-label"]');
        expect(rowLabel.text()).toContain("Email address");
        expect(rowLabel.classes()).toContain("sr-only");

        expect(wrapper.find('[data-slot="oriel-repeater-add"]').exists()).toBe(true);
    },

    "nodes/repeater-table.json": () => {
        const node = loadFixture<OrielNode>("nodes/repeater-table.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // A semantic table: real th cells under scope=col, one per declared column plus the
        // reorder and actions cells.
        const headers = wrapper.findAll("th");
        expect(headers).toHaveLength(4);
        expect(headers.every((header) => header.attributes("scope") === "col")).toBe(true);
        expect(headers[1]!.text()).toContain("Item");
        expect(headers[2]!.text()).toContain("Amount");

        // The header asterisk DERIVES from the paired field's own required
        // prop, where v5's markAsRequired() is a second unsynced flag.
        expect(headers[1]!.text()).toContain("*");
        expect(headers[2]!.text()).not.toContain("*");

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

    "nodes/text-input-bounds.json": () => {
        const node = loadFixture<OrielNode>("nodes/text-input-bounds.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });
        const input = wrapper.find("input");

        // v5's minValue() and maxValue() are the input's own min and max (ADR-0164).
        expect(input.attributes("type")).toBe("number");
        expect(input.attributes("min")).toBe("1");
        expect(input.attributes("max")).toBe("99");
        expect(input.attributes("step")).toBe("1");
    },

    "nodes/text-input-mask.json": async () => {
        const node = loadFixture<OrielNode>("nodes/text-input-mask.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });
        const input = wrapper.find("input");

        // v5's plain pattern mask: what is typed is shaped to it (ADR-0164).
        await input.setValue("5551234567");

        expect((input.element as HTMLInputElement).value).toBe("(555) 123-4567");
    },

    "nodes/text-input-revealable.json": async () => {
        const node = loadFixture<OrielNode>("nodes/text-input-revealable.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });
        const input = wrapper.find("input");
        const toggle = () => wrapper.find("[data-oriel-password-toggle]");

        // v5's ShowPasswordAction and HidePasswordAction: one button inside the box, named for what it does next (ADR-0171).
        expect(input.attributes("type")).toBe("password");
        expect(toggle().attributes("type")).toBe("button");
        expect(toggle().attributes("aria-label")).toBe("Show password");
        expect(wrapper.find('[data-slot="affixes"]').exists()).toBe(true);

        await toggle().trigger("click");

        expect(input.attributes("type")).toBe("text");
        expect(toggle().attributes("aria-label")).toBe("Hide password");

        await toggle().trigger("click");

        expect(input.attributes("type")).toBe("password");
    },

    "nodes/account-widget.json": async () => {
        const node = loadFixture<OrielNode>("nodes/account-widget.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // v5's account widget: the initials, "Welcome" as the heading, the name, and Sign out posting to the application's url (ADR-0171).
        expect(wrapper.find('[data-slot="account-widget-initials"]').text()).toBe("DH");
        expect(wrapper.find("h2").text()).toBe("Welcome");
        expect(wrapper.find('[data-slot="account-widget-name"]').text()).toBe("Dan Harrin");

        const button = wrapper.find('[data-slot="account-widget-logout"]');
        expect(button.text()).toBe("Sign out");
        expect(button.attributes("type")).toBe("button");

        hoisted.post.mockClear();
        await button.trigger("click");

        expect(hoisted.post).toHaveBeenCalledWith("/logout");
    },

    "nodes/text-input-autocomplete.json": async () => {
        const node = loadFixture<OrielNode>("nodes/text-input-autocomplete.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });
        const input = wrapper.get("input");

        // v5's autocomplete() is the input's own attribute, and autofocus() focuses it as it mounts (ADR-0171 amendment).
        expect(input.attributes("autocomplete")).toBe("current-password");
        expect(document.activeElement).toBe(input.element);
        wrapper.unmount();
    },

    "nodes/text-input-autocapitalize.json": () => {
        const node = loadFixture<OrielNode>("nodes/text-input-autocapitalize.json");

        // v5's autocapitalize() is the input's own attribute.
        expect(mount(OrielNodeRenderer, { props: { node } }).get("input").attributes("autocapitalize")).toBe("words");
    },

    "nodes/account-widget-avatar.json": () => {
        const node = loadFixture<OrielNode>("nodes/account-widget-avatar.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // v5's user avatar: the application's picture in place of the initials, decorative beside the name.
        const avatar = wrapper.get('[data-slot="account-widget-avatar"]');
        expect(avatar.element.tagName).toBe("IMG");
        expect(avatar.attributes("src")).toBe("data:image/png;base64,iVBORw0KGgo=");
        expect(avatar.attributes("alt")).toBe("");
        expect(wrapper.find('[data-slot="account-widget-initials"]').exists()).toBe(false);
    },

    "nodes/select-placeholder.json": () => {
        const node = loadFixture<OrielNode>("nodes/select-placeholder.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // The author's placeholder, and no clear button under selectablePlaceholder(false) (ADR-0164).
        expect(wrapper.find('[data-slot="select-trigger"]').text()).toBe("Pick a status");
        expect(wrapper.find("[data-oriel-select-clear]").exists()).toBe(false);
    },

    // A table in a page's widget band is a card like the band's chart cards: the same surface,
    // radius, ring and inner spacing, with its heading, toolbar and pagination inside.
    "nodes/table-widget.json": () => {
        const card = mount(Card).find('[data-slot="card"]').classes();
        const wrapper = mount(OrielNodeRenderer, { props: { node: loadFixture<OrielNode>("nodes/table-widget.json") } });
        const frame = wrapper.find('[data-slot="table-widget"]');

        expect(frame.exists()).toBe(true);
        expect(frame.classes()).toEqual(expect.arrayContaining(["bg-card", "rounded-xl", "ring-1", "ring-foreground/10", "py-4", "px-4"]));
        expect(["bg-card", "rounded-xl", "ring-1", "ring-foreground/10", "py-4"].every((name) => card.includes(name))).toBe(true);
        expect(frame.find("h2").text()).toBe("Flagged orders");
        expect(frame.find('[data-slot="table"]').exists()).toBe(true);
        // The pagination bar sits inside the card; the array source sends no per page select (D11).
        expect(frame.find('[data-slot="table-pagination-summary"]').exists()).toBe(true);
        expect(frame.find('[data-slot="table-per-page"]').exists()).toBe(false);

        const plain = mount(OrielNodeRenderer, { props: { node: loadFixture<OrielNode>("nodes/text-column-placeholder.json") } });
        expect(plain.find('[data-slot="table-widget"]').exists()).toBe(false);
    },

    "nodes/text-column-placeholder.json": () => {
        const node = loadFixture<OrielNode>("nodes/text-column-placeholder.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });
        const placeholders = wrapper.findAll('[data-slot="table-cell-placeholder"]');

        // v5's placeholder, muted (at foreground/75, which holds contrast on a tinted row), in the blank cell only: "0" is a value (ADR-0164).
        expect(placeholders).toHaveLength(1);
        expect(placeholders[0]!.text()).toBe("No notes.");
        expect(placeholders[0]!.classes()).toEqual(["text-foreground/75"]);
        expect(wrapper.text()).toContain("0");
    },

    "nodes/text-entry-limit-list.json": async () => {
        const node = loadFixture<OrielNode>("nodes/text-entry-limit-list.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });
        const entries = wrapper.findAll('[data-slot="entry-list"]');

        expect(entries.map((list) => list.findAll("li").map((item) => item.text()))).toEqual([
            ["a", "b"],
            ["a", "b"],
        ]);

        // Not expandable: the cut announces itself with the string core sent, and draws no button.
        expect(wrapper.findAll('[data-slot="entry-list-more"]').map((line) => line.text())).toEqual(["and 3 more"]);
        expect(wrapper.findAll('[data-slot="entry-list-toggle"]')).toHaveLength(1);

        // Expandable: the button reads core's two strings, the count inside them.
        const toggle = wrapper.get('[data-slot="entry-list-toggle"]');

        expect(toggle.text()).toBe("Show 3 more");

        await toggle.trigger("click");

        expect(wrapper.get('[data-slot="entry-list-toggle"]').text()).toBe("Show 3 less");
        expect(wrapper.findAll('[data-slot="entry-list"]')[1]!.findAll("li")).toHaveLength(5);
    },

    "nodes/text-entry-prose.json": () => {
        const node = loadFixture<OrielNode>("nodes/text-entry-prose.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });
        const prose = wrapper.find(".oriel-prose");

        // v5's prose(): the typographic treatment markdown already gets (ADR-0164).
        expect(prose.exists()).toBe(true);
        expect(prose.text()).toContain("Ada Lovelace wrote the first published algorithm");
    },

    "nodes/checkbox-list-responsive.json": () => {
        const node = loadFixture<OrielNode>("nodes/checkbox-list-responsive.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });
        const group = wrapper.find('[data-slot="checkbox-list-option"]').element.parentElement!;

        // v5's per breakpoint columns, flowing down each column by default (ADR-0164): one
        // column below sm, two from sm, four from lg.
        expect([...group.classList]).toEqual(expect.arrayContaining(["columns-1", "sm:columns-2", "lg:columns-4"]));
        expect(group.getAttribute("style")).toBeNull();
    },

    "nodes/text-column-tuners.json": () => {
        const node = loadFixture<OrielNode>("nodes/text-column-tuners.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        // weight and size are literal classes (md would be text-base); this column asks for lg.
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

        const copyLabels = wrapper.findAll("button")
            .map((button) => accessibleName(button.element))
            .filter((label) => label.startsWith("Copy "))
            .map((label) => label.split(",")[0]);

        expect(copyLabels).toEqual(["Copy Name", "Copy Email", "Copy Name", "Copy Email"]);

        // since: the server's phrase verbatim on first paint.
        expect(wrapper.text()).toContain("2 hours ago");
        expect(wrapper.text()).toContain("2 days ago");

        // The per-record tooltip is the reka trigger, never a title.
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
        expect(accessibleName(wrapper.find("button").element)).toMatch(/^Copy Email, /);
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

        // grid: 2 tracks from sm up, stacked below. contained is absent here and must read true,
        // so the items are cards.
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
        // native is ABSENT here and must read TRUE, as in v5: the native control renders, and the
        // vendored unit inputs do not.
        const input = wrapper.find('input[type="time"]');
        expect(input.exists()).toBe(true);
        expect(wrapper.findAll('input[type="number"]')).toHaveLength(0);
        // minutesStep 15 with the seconds hidden is step="900" seconds, as in v5.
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

    // Country carries no node of its own: the fixture's type is `select`, so a country node
    // appearing would mean the test is looking at the wrong component.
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
        // The library is an optional peer loaded through an async chunk, so what renders
        // synchronously is the Suspense fallback. What matters here is that the field holds the
        // decimal string, never the formatted display string the wire never carries.
        const input = wrapper.find("input");
        expect((input.element as HTMLInputElement).value).toBe("1234.50");
        expect(input.attributes("inputmode")).toBe("decimal");
    },

    "nodes/phone.json": () => {
        const node = loadFixture<OrielNode>("nodes/phone.json");
        const wrapper = mount(OrielNodeRenderer, { props: { node } });

        expect(wrapper.find('[data-slot="field-label"]').text()).toContain("Phone");

        // The picker is the platform's own select, with its own accessible name because the field
        // label already names the number input. The vendored NativeSelect sets its data-slot after
        // spreading $attrs, so the vendored name is the stable selector.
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

describeWithFixtures("fixture rendering", () => {
    for (const [fixture, assertion] of Object.entries(fixtureAssertions)) {
        it(`renders ${fixture}`, assertion);
    }


    it("keeps a fold per group when one is unfolded", async () => {
        // Positive control beside the suppression above: "no rows render" passes just as happily on
        // a table that renders nothing at all, so unfolding one group has to bring its own rows
        // back and only its own.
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
