import { router } from "@inertiajs/core";
import { flushPromises, mount } from "@vue/test-utils";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

// Inertia's REAL useForm, so the submit body is the one a browser would post
// (rule 9); only the visit is answered, by a spy on core's router.
vi.mock("@inertiajs/vue3", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@inertiajs/vue3")>();

    return { ...actual, usePage: () => ({ props: {} }) };
});

vi.mock("vue-sonner", () => ({ toast: { warning: vi.fn(), error: vi.fn(), success: vi.fn() } }));

import type { OrielNode } from "@/index";
import { OrielNodeRenderer } from "@/index";
import { sameSliderValue, sliderOptions, sliderSeed, sliderState } from "@/lib/slider";
import { installConsoleGuard } from "./console-guard";
import { supportCssSupports } from "./slider-support";

installConsoleGuard();
supportCssSupports();

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.documentElement.style.removeProperty("direction");
});

// ---------------------------------------------------------------------------
// The thirteen clusters v5 hands noUiSlider (slider.js:32-65), one by one
// ---------------------------------------------------------------------------

describe("the options a slider hands noUiSlider", () => {
    it("are v5's defaults when the wire carries nothing", () => {
        expect(sliderOptions({}, 0, false)).toEqual({
            behaviour: "tap",
            direction: "ltr",
            connect: false,
            format: expect.any(Object),
            limit: undefined,
            margin: undefined,
            orientation: "horizontal",
            padding: undefined,
            pips: undefined,
            range: { min: 0, max: 100 },
            start: 0,
            step: undefined,
            tooltips: false,
        });
    });

    it("carry each cluster from its wire prop", () => {
        const options = sliderOptions(
            {
                behavior: "tap-drag",
                fillTrack: [false, true, false],
                maxDifference: 40,
                minDifference: 10,
                vertical: true,
                rangePadding: [5, 10],
                pipsMode: "values",
                pipsDensity: 4,
                pipsValues: [0, 50],
                steppedPips: true,
                minValue: 10,
                maxValue: 90,
                nonLinearPoints: { "50%": [60, 5] },
                step: 5,
                tooltips: [true, false],
            },
            [20, 70],
            true,
        );

        expect(options).toMatchObject({
            behaviour: "tap-drag",
            direction: "rtl",
            connect: [false, true, false],
            limit: 40,
            margin: 10,
            orientation: "vertical",
            padding: [5, 10],
            // No pip formatter: noUiSlider's own labels a pip with a whole number.
            pips: { density: 4, mode: "values", stepped: true, values: [0, 50] },
            range: { min: 10, "50%": [60, 5], max: 90 },
            start: [20, 70],
            step: 5,
            tooltips: [true, false],
        });
        expect(Object.keys(options.pips ?? {})).not.toContain("format");
        // The range keeps noUiSlider's order: min, the points, max.
        expect(Object.keys(options.range)).toEqual(["min", "50%", "max"]);
    });

    it("default a pip density to v5's 10 once a mode is set", () => {
        expect(sliderOptions({ pipsMode: "range" }, 0, false).pips).toEqual({ density: 10, mode: "range", stepped: false, values: undefined });
    });

    it("round the value to decimalPlaces and keep it a number, as v5's format does", () => {
        expect(sliderOptions({ decimalPlaces: 1 }, 0, false).format.to(33.3333)).toBe(33.3);
        expect(sliderOptions({}, 0, false).format.to(33.3333)).toBe(33.3333);
        expect(sliderOptions({}, 0, false).format.from("12.5")).toBe(12.5);
    });
});

describe("the state a slider holds", () => {
    it("seeds the default, else the minimum moved in by the padding (D4)", () => {
        expect(sliderSeed({ default: [20, 70] })).toEqual([20, 70]);
        expect(sliderSeed({ default: 4 })).toBe(4);
        expect(sliderSeed({})).toBe(0);
        expect(sliderSeed({ minValue: 10, rangePadding: 5 })).toBe(15);
        expect(sliderSeed({ minValue: 10, rangePadding: [3, 8] })).toBe(13);
    });

    it("is one number, or one per handle", () => {
        expect(sliderState(["20"])).toBe(20);
        expect(sliderState([20, "70.5"])).toEqual([20, 70.5]);
        expect(sameSliderValue([1, 2], [1, 2])).toBe(true);
        expect(sameSliderValue(1, [1])).toBe(true);
        expect(sameSliderValue([1, 2], [1, 3])).toBe(false);
    });
});

// ---------------------------------------------------------------------------
// The adapter, over a real noUiSlider and a real useForm
// ---------------------------------------------------------------------------

function sliderForm(field: Record<string, unknown>, extra: Record<string, unknown> = {}): OrielNode {
    return {
        type: "form",
        props: { action: "/prices", submitLabel: "Save", ...extra },
        children: [{ type: "slider", props: { name: "price", label: "Price", ...field } }],
    };
}

async function mounted(node: OrielNode) {
    const wrapper = mount(OrielNodeRenderer, { props: { node }, attachTo: document.body });

    await vi.waitFor(() => expect(wrapper.find('[role="slider"]').exists()).toBe(true));

    return wrapper;
}

function bodies(): unknown[] {
    const sent: unknown[] = [];

    vi.spyOn(router, "post").mockImplementation((_url, data) => {
        sent.push(JSON.parse(JSON.stringify(data)));
    });

    return sent;
}

describe("a slider in a form", () => {
    it("posts the value a key press moved it to (rule 9: the request)", async () => {
        const sent = bodies();
        const wrapper = await mounted(sliderForm({ step: 10, default: 40 }));

        await wrapper.find('[role="slider"]').trigger("keydown", { key: "ArrowRight" });
        await wrapper.find("form").trigger("submit");
        await flushPromises();

        expect(wrapper.find('[role="slider"]').attributes("aria-valuenow")).toBe("50.0");
        expect(sent).toEqual([{ price: 50 }]);

        wrapper.unmount();
    });

    it("posts one number per handle, each where its key press left it", async () => {
        const sent = bodies();
        const wrapper = await mounted(sliderForm({ step: 5, default: [20, 70], translations: { handle: ":position of :count" } }));
        const handles = wrapper.findAll('[role="slider"]');

        await handles[0]!.trigger("keydown", { key: "ArrowLeft" });
        await handles[1]!.trigger("keydown", { key: "End" });
        await wrapper.find("form").trigger("submit");
        await flushPromises();

        expect(sent).toEqual([{ price: [15, 100] }]);

        wrapper.unmount();
    });

    it("posts the seeded value when the reader never touches it, which the padded minimum passes", async () => {
        const sent = bodies();
        const wrapper = await mounted(sliderForm({ minValue: 10, rangePadding: 5 }));

        await wrapper.find("form").trigger("submit");
        await flushPromises();

        expect(wrapper.find('[role="slider"]').attributes("aria-valuenow")).toBe("15.0");
        expect(sent).toEqual([{ price: 15 }]);

        wrapper.unmount();
    });

    it("moves its handle when the state changes underneath it", async () => {
        const wrapper = await mounted(sliderForm({ default: 40 }, { resetOnSuccess: true }));
        vi.spyOn(router, "post").mockImplementation((_url, _data, options) => {
            options?.onStart?.({} as never);
            void Promise.resolve(options?.onSuccess?.({ props: {} } as never)).then(() => options?.onFinish?.({} as never));
        });

        await wrapper.find('[role="slider"]').trigger("keydown", { key: "ArrowRight" });
        expect(wrapper.find('[role="slider"]').attributes("aria-valuenow")).not.toBe("40.0");

        await wrapper.find("form").trigger("submit");
        await flushPromises();

        // The reset returned the state to its seed, and the handle followed it.
        expect(wrapper.find('[role="slider"]').attributes("aria-valuenow")).toBe("40.0");

        wrapper.unmount();
    });
});

describe("a slider's names and state for assistive technology", () => {
    it("names each handle of a range with the label and its position, past v5 (D3)", async () => {
        const wrapper = await mounted(sliderForm({ default: [20, 70], translations: { handle: ":position of :count" } }));
        const labelId = wrapper.find('[data-slot="field-label"]').attributes("id");
        const names = wrapper.findAll('[role="slider"]').map((handle) =>
            handle
                .attributes("aria-labelledby")!
                .split(" ")
                .map((id) => document.getElementById(id)?.textContent?.trim()),
        );

        expect(names).toEqual([
            ["Price", "1 of 2"],
            ["Price", "2 of 2"],
        ]);
        expect(wrapper.find('[role="slider"]').attributes("aria-labelledby")!.startsWith(`${labelId} `)).toBe(true);

        wrapper.unmount();
    });

    it("names a lone handle with the label alone", async () => {
        const wrapper = await mounted(sliderForm({ default: 20, translations: { handle: ":position of :count" } }));

        expect(wrapper.find('[role="slider"]').attributes("aria-labelledby")).toBe(wrapper.find('[data-slot="field-label"]').attributes("id"));

        wrapper.unmount();
    });

    it("describes each handle with the helper text, and marks it invalid with the error", async () => {
        const wrapper = await mounted(sliderForm({ helperText: "Pick a budget." }));
        const handle = wrapper.find('[role="slider"]');
        const description = document.getElementById(handle.attributes("aria-describedby")!);

        expect(description?.textContent).toBe("Pick a budget.");
        expect(handle.attributes("aria-invalid")).toBeUndefined();

        wrapper.unmount();
    });

    it("takes a disabled slider out of the tab order and says so, and gives it back", async () => {
        const node = sliderForm({ disabled: true });
        const wrapper = await mounted(node);

        expect(wrapper.find('[role="slider"]').attributes("tabindex")).toBeUndefined();
        expect(wrapper.find('[role="slider"]').attributes("aria-disabled")).toBe("true");
        expect(wrapper.find(".noUi-target").attributes("disabled")).toBeDefined();

        await wrapper.setProps({ node: sliderForm({ disabled: false }) });
        await vi.waitFor(() => expect(wrapper.find('[role="slider"]').attributes("tabindex")).toBe("0"));
        expect(wrapper.find('[role="slider"]').attributes("aria-disabled")).toBeUndefined();

        wrapper.unmount();
    });
});

describe("a slider's direction", () => {
    it("runs a vertical track bottom to top unless told otherwise, as v5's does", async () => {
        const up = await mounted(sliderForm({ vertical: true }));
        expect(up.find(".noUi-target").classes()).toContain("noUi-rtl");
        up.unmount();

        const down = await mounted(sliderForm({ vertical: true, rtl: false }));
        expect(down.find(".noUi-target").classes()).toContain("noUi-ltr");
        down.unmount();
    });

    it("follows the page's direction when rtl is unset, where v5 reads its panel's", async () => {
        const ltr = await mounted(sliderForm({}));
        expect(ltr.find(".noUi-target").classes()).toContain("noUi-ltr");
        ltr.unmount();

        // happy-dom maps no `dir` attribute to `direction` (a browser's UA sheet
        // does), so the page's direction is set the way a stylesheet sets it.
        document.documentElement.style.direction = "rtl";
        const rtl = await mounted(sliderForm({}));
        expect(rtl.find(".noUi-target").classes()).toContain("noUi-rtl");
        rtl.unmount();
    });
});

// ---------------------------------------------------------------------------
// The wrap contract (ADR-0105 D1)
// ---------------------------------------------------------------------------

function sourceFiles(directory: string): string[] {
    return readdirSync(directory).flatMap((entry) => {
        const path = join(directory, entry);

        return statSync(path).isDirectory() ? sourceFiles(path) : [path];
    });
}

describe("the wrap contract", () => {
    it("lets exactly one module name noUiSlider", () => {
        const root = join(__dirname, "..", "src");
        const naming = sourceFiles(root)
            .filter((path) => /nouislider/i.test(readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")))
            .map((path) => path.slice(root.length + 1));

        expect(naming).toEqual(["components/fields/OrielSliderControl.vue"]);
    });
});

// ADR-0048 D7 to D10: a live slider re-evaluates through its form's scoped
// transport, once per change it sends. The state follows `change`, so a key
// press is one change; leaving the slider afterwards is not a second one.
describe("a live slider", () => {
    function reevaluations(): string[] {
        const urls: string[] = [];

        // A live field also sends a Precognition validate, through fetch.
        vi.stubGlobal("fetch", () => Promise.resolve(new Response(null, { status: 204, headers: { precognition: "true", "precognition-success": "true" } })));

        vi.spyOn(router, "post").mockImplementation((url, _data, options) => {
            urls.push(String(url));
            options?.onStart?.({} as never);
            options?.onFinish?.({} as never);
        });

        return urls;
    }

    it.each([
        ["live()", { live: true }],
        ["live(onBlur: true)", { live: true, liveOnBlur: true }],
    ])("re-evaluates once for a change and the blur after it, under %s", async (_label, live) => {
        const urls = reevaluations();
        const wrapper = await mounted(sliderForm({ step: 10, default: 40, ...live }, { reactive: "/prices/_oriel/reactive" }));
        const handle = wrapper.find('[role="slider"]');

        await handle.trigger("keydown", { key: "ArrowRight" });
        await flushPromises();
        await handle.trigger("focusout", { relatedTarget: document.body });
        await flushPromises();
        await new Promise((resolve) => setTimeout(resolve, 20));

        expect(urls.filter((url) => url.endsWith("/_oriel/reactive"))).toHaveLength(1);

        wrapper.unmount();
    });
});

// The refuter's findings on the first build (ADR-0105, the adversarial review).
describe("a slider under review", () => {
    // F1: a rebuilt node with the same options is not a new slider. The watch
    // compared a fresh array every run, so any re-render rebuilt noUiSlider and
    // dropped the reader's focus to <body>.
    it("keeps its handle, and the reader's focus, when the node is rebuilt with the same options", async () => {
        const node = sliderForm({ step: 10, default: 40 });
        const wrapper = await mounted(node);
        const handle = wrapper.find('[role="slider"]').element as HTMLElement;

        handle.focus();
        await wrapper.setProps({ node: JSON.parse(JSON.stringify(node)) });
        await flushPromises();

        expect(wrapper.find('[role="slider"]').element).toBe(handle);
        expect(document.activeElement).toBe(handle);

        wrapper.unmount();
    });

    // F4 and F6: noUiSlider draws a value off the step, or off the track, where
    // it can land, so the seed must be that value or an untouched submit posts
    // one the handle never showed and the rules may refuse.
    it.each([
        ["a padding off the step", { step: 10, rangePadding: 15 }, 20],
        ["a default off the step", { step: 10, default: 15 }, 20],
        ["a default past the maximum", { default: 150 }, 100],
        ["a default below the padded minimum", { rangePadding: 5, default: 2 }, 5],
        // Measured against noUiSlider 15.8.1: a padded end rounds to its NEAREST
        // step, even past the padding, and an off-step maximum is reached only
        // with no end padding.
        ["a padding that rounds down past itself", { step: 10, rangePadding: 12 }, 10],
        ["a padding smaller than half a step", { step: 5, rangePadding: 2 }, 0],
        ["an end padding before an off-step maximum", { maxValue: 95, step: 10, rangePadding: [0, 3], default: 95 }, 90],
        ["an off-step maximum with no end padding", { maxValue: 95, step: 10, default: 95 }, 95],
    ])("posts what the handle shows for %s", async (_label, field, shown) => {
        const sent = bodies();
        const wrapper = await mounted(sliderForm(field));

        await wrapper.find("form").trigger("submit");
        await flushPromises();

        expect(wrapper.find('[role="slider"]').attributes("aria-valuenow")).toBe(`${shown}.0`);
        expect(sent).toEqual([{ price: shown }]);

        wrapper.unmount();
    });

    // F11: an error on one value (`price.0`) is the slider's error too.
    it("marks the handles invalid when the error is on one of its values", async () => {
        vi.spyOn(router, "post").mockImplementation((_url, _data, options) => {
            options?.onStart?.({} as never);
            options?.onError?.({ "price.0": "The first value is off the step." } as never);
            options?.onFinish?.({} as never);
        });

        const wrapper = await mounted(sliderForm({ default: [20, 70], translations: { handle: ":position of :count" } }));

        await wrapper.find("form").trigger("submit");
        await flushPromises();

        expect(wrapper.findAll('[role="slider"]').map((handle) => handle.attributes("aria-invalid"))).toEqual(["true", "true"]);

        wrapper.unmount();
    });
});

// The review's second pass.
describe("a slider under a second review", () => {
    // noUiSlider reads a value back from a percentage, so on a track the step
    // does not divide it posts 20.000000000000004 (measured), which v5 posts as
    // it is. A stepped slider's value is rounded to the step's own decimals.
    it("posts a stepped value without the float noise noUiSlider carries", async () => {
        const sent = bodies();
        const wrapper = await mounted(sliderForm({ maxValue: 95, step: 10, default: 0 }));

        await wrapper.find('[role="slider"]').trigger("keydown", { key: "ArrowRight" });
        await wrapper.find('[role="slider"]').trigger("keydown", { key: "ArrowRight" });
        await wrapper.find("form").trigger("submit");
        await flushPromises();

        expect(sent).toEqual([{ price: 20 }]);

        wrapper.unmount();
    });

    // F3: a rebuild (a reactive answer narrowing the track) re-lands the handle,
    // and the state follows what is drawn.
    it("follows its handle when a rebuild moves it", async () => {
        const sent = bodies();
        const wrapper = await mounted(sliderForm({ default: 80 }));

        await wrapper.setProps({ node: sliderForm({ default: 80, maxValue: 50 }) });
        await vi.waitFor(() => expect(wrapper.find('[role="slider"]').attributes("aria-valuenow")).toBe("50.0"));
        await wrapper.find("form").trigger("submit");
        await flushPromises();

        expect(sent).toEqual([{ price: 50 }]);

        wrapper.unmount();
    });

    // F4: a tap on the track moves the handle without ever focusing it, so no
    // blur follows. v5 entangles a live(onBlur) slider live, on every change.
    it("re-evaluates a live(onBlur) slider on a tap that never focuses it", async () => {
        const urls: string[] = [];

        vi.stubGlobal("fetch", () => Promise.resolve(new Response(null, { status: 204, headers: { precognition: "true", "precognition-success": "true" } })));
        vi.spyOn(router, "post").mockImplementation((url, _data, options) => {
            urls.push(String(url));
            options?.onStart?.({} as never);
            options?.onFinish?.({} as never);
        });

        const wrapper = await mounted(sliderForm({ live: true, liveOnBlur: true }, { reactive: "/prices/_oriel/reactive" }));
        const base = wrapper.find(".noUi-base").element as HTMLElement;

        base.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 6, right: 100, bottom: 6, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
        base.dispatchEvent(new MouseEvent("mousedown", { clientX: 70, clientY: 3, buttons: 1, bubbles: true }));
        document.dispatchEvent(new MouseEvent("mouseup", { clientX: 70, clientY: 3, bubbles: true }));
        await flushPromises();

        expect(wrapper.find('[role="slider"]').attributes("aria-valuenow")).toBe("70.0");
        expect(urls.filter((url) => url.endsWith("/_oriel/reactive"))).toHaveLength(1);

        wrapper.unmount();
    });
});

