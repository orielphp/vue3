import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * cropperjs 2's elements need a decoded image and real layout, which happy-dom has neither of,
 * so the fake parses the editor's own template into the page exactly where cropperjs puts it and
 * gives the three elements the methods the editor calls, recording each call.
 */
const fake = vi.hoisted(() => {
    interface Call {
        method: string;
        args: unknown[];
    }

    interface Box {
        x: number;
        y: number;
        width: number;
        height: number;
    }

    const state = {
        instances: [] as FakeCropper[],
        missing: false,
        canvas: null as unknown,
        matrix: [1, 0, 0, 1, 0, 0] as number[],
        canvasRect: { x: 0, y: 0, width: 400, height: 300 } as Box,
        imageRect: { x: 0, y: 0, width: 400, height: 300 } as Box,
    };

    const rect = (box: Box) => ({ ...box, top: box.y, left: box.x, right: box.x + box.width, bottom: box.y + box.height, toJSON: () => box }) as DOMRect;

    class FakeCropper {
        calls: Call[] = [];
        destroyed = false;
        image: HTMLImageElement;
        options: { template: string };
        canvas: HTMLElement;
        cropperImage: HTMLElement;
        selection: HTMLElement & Box & { aspectRatio: number };

        constructor(image: HTMLImageElement, options: { template: string }) {
            this.image = image;
            this.options = options;

            const template = document.createElement("template");
            template.innerHTML = options.template;
            image.parentElement!.insertBefore(template.content, image.nextSibling);
            this.canvas = image.parentElement!.querySelector("cropper-canvas")!;
            this.cropperImage = this.canvas.querySelector("cropper-image")!;
            this.selection = this.canvas.querySelector("cropper-selection") as never;

            const record = (method: string) => (...args: unknown[]) => {
                this.calls.push({ method, args });
            };

            this.canvas.getBoundingClientRect = () => rect(state.canvasRect);
            Object.assign(this.cropperImage, {
                getBoundingClientRect: () => rect(state.imageRect),
                $getTransform: () => state.matrix.slice(),
                $zoom: record("$zoom"),
                $move: record("$move"),
                $rotate: record("$rotate"),
                $scale: record("$scale"),
                $resetTransform: record("$resetTransform"),
                $center: record("$center"),
                initialCenterSize: "",
                initialFit: "contain",
            });
            Object.assign(this.selection, {
                x: 0,
                y: 0,
                width: 0,
                height: 0,
                aspectRatio: Number.NaN,
                $change: record("$change"),
                $reset: record("$reset"),
                $toCanvas: (options: unknown) => {
                    this.calls.push({ method: "$toCanvas", args: [options] });

                    return state.canvas instanceof Error ? Promise.reject(state.canvas) : Promise.resolve(state.canvas);
                },
            });
            state.instances.push(this);
        }

        getCropperCanvas() { return this.canvas; }
        getCropperImage() { return this.cropperImage; }
        getCropperSelection() { return this.selection; }
        destroy() {
            this.destroyed = true;
            this.canvas.remove();
        }
    }

    return { state, FakeCropper };
});

vi.mock("cropperjs", () => ({
    get default() {
        if (fake.state.missing) {
            throw new Error("Failed to resolve module specifier cropperjs");
        }

        return fake.FakeCropper;
    },
}));

import OrielImageEditor, { type ImageEditorOptions } from "@/components/fields/OrielImageEditor.vue";
import { consoleSpies } from "./console-guard";

const spies = consoleSpies;

interface FakeCanvas {
    width: number;
    height: number;
    toDataURL: (type?: string) => string;
}

function canvasYielding(blob: Blob | null): FakeCanvas & { requestedType?: string } {
    const canvas: FakeCanvas & { requestedType?: string } = {
        width: 40,
        height: 20,
        toDataURL: (type) => {
            canvas.requestedType = type;

            return blob === null ? "data:," : `data:${blob.type};base64,eQ==`;
        },
    };

    return canvas;
}

let wrappers: VueWrapper[] = [];
let revoked: string[] = [];

beforeEach(() => {
    fake.state.instances = [];
    fake.state.missing = false;
    fake.state.canvas = null;
    fake.state.matrix = [1, 0, 0, 1, 0, 0];
    fake.state.canvasRect = { x: 0, y: 0, width: 400, height: 300 };
    fake.state.imageRect = { x: 0, y: 0, width: 400, height: 300 };
    revoked = [];
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:oriel-test");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation((url) => {
        revoked.push(url);
    });
});

afterEach(() => {
    wrappers.forEach((wrapper) => wrapper.unmount());
    wrappers = [];
});

async function open(options: ImageEditorOptions = {}, extra: { type?: string; name?: string; translations?: Record<string, string>; source?: Blob | string; sourceType?: string } = {}) {
    const wrapper = mount(OrielImageEditor, {
        attachTo: document.body,
        props: {
            open: true,
            source: extra.source ?? new Blob(["x"], { type: extra.type ?? "image/jpeg" }),
            sourceType: extra.sourceType,
            name: extra.name ?? "photo.jpg",
            options,
            translations: extra.translations ?? {},
        },
    });

    wrappers.push(wrapper);
    await vi.waitFor(() => expect(fake.state.instances.length).toBe(1));

    return { wrapper, cropper: fake.state.instances[0]! };
}

function action(name: string): HTMLButtonElement {
    const button = document.body.querySelector<HTMLButtonElement>(`[data-slot="oriel-editor-action"][data-action="${name}"]`);

    if (button === null) {
        throw new Error(`no ${name} button`);
    }

    return button;
}

function field(name: string): HTMLInputElement {
    return document.body.querySelector<HTMLInputElement>(`[data-field="${name}"]`)!;
}

function ratioButtons(): HTMLButtonElement[] {
    return [...document.body.querySelectorAll<HTMLButtonElement>('[data-slot="oriel-editor-ratio"]')];
}

function element(selector: string): HTMLElement {
    return document.body.querySelector<HTMLElement>(selector)!;
}

describe("the editor's construction", () => {
    it("opens a labelled dialog and builds cropper's elements with v5's options", async () => {
        const { cropper } = await open();

        expect([...element('[data-slot="oriel-image-editor"]').classList]).toEqual(expect.arrayContaining(["max-h-[calc(100dvh-var(--spacing)*8)]", "overflow-y-auto"]));
        expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain("Edit image");
        expect(cropper.image.getAttribute("src")).toBe("blob:oriel-test");
        expect(element(".oriel-image-editor-stage > cropper-canvas")).toBe(cropper.canvas);
        // wheelZoomRatio 0.02
        expect(cropper.canvas.getAttribute("scale-step")).toBe("0.02");
        expect(["rotatable", "scalable", "translatable"].every((name) => cropper.cropperImage.hasAttribute(name))).toBe(true);
        expect(cropper.cropperImage.hasAttribute("min-fit")).toBe(false);
        // autoCropArea 1, cropBoxResizable
        expect(cropper.selection.getAttribute("initial-coverage")).toBe("1");
        expect(["movable", "resizable", "outlined"].every((name) => cropper.selection.hasAttribute(name))).toBe(true);
        expect(cropper.selection.hasAttribute("aspect-ratio")).toBe(false);
        // guides, center, highlight
        expect(cropper.selection.querySelector("cropper-grid")).not.toBeNull();
        expect(cropper.selection.querySelector("cropper-grid")!.hasAttribute("role")).toBe(false);
        // The guides are paint: cropper-grid draws role="row" and role="gridcell" spans in its shadow
        // root with no grid around them, which axe reports as aria-required-parent, so the host hides them.
        expect(cropper.selection.querySelector("cropper-grid")!.getAttribute("aria-hidden")).toBe("true");
        expect(cropper.selection.querySelector("cropper-crosshair[centered]")).not.toBeNull();
        expect(cropper.selection.querySelectorAll('cropper-handle[action$="-resize"]')).toHaveLength(8);
        expect(cropper.canvas.querySelector(':scope > cropper-handle[action="select"]')).not.toBeNull();
    });

    it("paints cropper's elements in the host's tokens", async () => {
        const { cropper } = await open();
        const colours = [...cropper.canvas.querySelectorAll("[theme-color]")].map((node) => node.getAttribute("theme-color")!);

        expect(colours.length).toBeGreaterThan(0);
        colours.forEach((colour) => expect(colour).toMatch(/var\(--(primary|background)\)/));
        expect(cropper.selection.getAttribute("theme-color")).toBe("var(--primary)");
    });

    it.each<[string, ImageEditorOptions, number | null]>([
        ["a viewport", { viewportWidth: 16, viewportHeight: 9 }, 16 / 9],
        ["a fixed ratio over a viewport", { viewportWidth: 16, viewportHeight: 9, fixedRatio: 1.5 }, 1.5],
        ["one viewport side only", { viewportWidth: 16 }, null],
    ])("derives the aspect ratio from %s", async (_label, options, expected) => {
        const { cropper } = await open(options);

        expect(cropper.selection.getAttribute("aspect-ratio")).toBe(expected === null ? null : String(expected));
    });

    it.each<[1 | 2 | 3, string | null]>([[1, null], [2, "contain"], [3, "cover"]])("keeps view mode %s's least canvas size", async (mode, fit) => {
        const { cropper } = await open({ mode });

        expect(cropper.cropperImage.getAttribute("min-fit")).toBe(fit);
    });

    it("leaves the numeric inputs out when the manual inputs are not asked for", async () => {
        await open();

        expect(field("x")).toBeNull();
    });

    it("uses translated labels and falls back to English per key", async () => {
        await open({}, { translations: { editor_title: "Bild bearbeiten", editor_zoom_in: "Vergroessern" } });

        expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain("Bild bearbeiten");
        expect(action("zoom-in").getAttribute("aria-label")).toBe("Vergroessern");
        expect(action("zoom-out").getAttribute("aria-label")).toBe("Zoom out");
    });
});

describe("the view mode's bounds", () => {
    function change(cropper: InstanceType<typeof fake.FakeCropper>, detail: object): boolean {
        return cropper.selection.dispatchEvent(new CustomEvent("change", { detail, cancelable: true }));
    }

    it("refuses a selection that leaves the image, and keeps one inside it", async () => {
        fake.state.canvasRect = { x: 100, y: 50, width: 400, height: 300 };
        fake.state.imageRect = { x: 150, y: 50, width: 300, height: 300 };
        const { cropper } = await open();

        expect(change(cropper, { x: 50, y: 0, width: 300, height: 300 })).toBe(true);
        expect(change(cropper, { x: 40, y: 0, width: 300, height: 300 })).toBe(false);
        expect(change(cropper, { x: 60, y: 10, width: 300, height: 10 })).toBe(false);
        expect(change(cropper, { x: 0, y: 0, width: 0, height: 0 })).toBe(true);
    });

    it("pulls the selection back inside an image that moved or shrank, keeping its ratio", async () => {
        const { cropper } = await open();

        Object.assign(cropper.selection, { x: 0, y: 0, width: 400, height: 200 });
        fake.state.imageRect = { x: 50, y: 25, width: 200, height: 250 };
        cropper.cropperImage.dispatchEvent(new CustomEvent("transform"));
        await flushPromises();

        expect(cropper.calls).toEqual([{ method: "$change", args: [50, 25, 200, 100] }]);
    });
});

describe("the toolbar", () => {
    it("names every operation and makes each a real button", async () => {
        await open();

        const buttons = [...document.body.querySelectorAll<HTMLButtonElement>('[data-slot="oriel-editor-action"]')];

        expect(buttons.map((button) => button.dataset.action)).toEqual([
            "drag-move", "drag-crop", "zoom-in", "zoom-out", "zoom-100",
            "move-left", "move-right", "move-up", "move-down",
            "rotate-left", "rotate-right", "flip-horizontal", "flip-vertical",
        ]);
        buttons.forEach((button) => {
            expect(button.tagName).toBe("BUTTON");
            expect(button.type).toBe("button");
            expect(button.getAttribute("aria-label")).not.toBeFalsy();
        });
    });

    it.each([
        ["zoom-in", "$zoom", [0.1]],
        ["zoom-out", "$zoom", [-0.1]],
        ["move-left", "$move", [-10, 0]],
        ["move-right", "$move", [10, 0]],
        ["move-up", "$move", [0, -10]],
        ["move-down", "$move", [0, 10]],
        ["rotate-left", "$rotate", ["-90deg"]],
        ["rotate-right", "$rotate", ["90deg"]],
        ["flip-horizontal", "$scale", [-1, 1]],
        ["flip-vertical", "$scale", [1, -1]],
    ])("%s calls %s as v5's button does", async (name, method, args) => {
        const { cropper } = await open();

        action(name).click();

        expect(cropper.calls).toEqual([{ method, args }]);
    });

    it("zooms to the image's own pixels from whatever zoom it is at", async () => {
        fake.state.matrix = [0, 0.25, -0.25, 0, 3, 4];
        const { cropper } = await open();

        action("zoom-100").click();

        expect(cropper.calls).toEqual([{ method: "$scale", args: [4] }]);
    });

    it("turns a flipped image clockwise on screen, as cropperjs 1 does", async () => {
        fake.state.matrix = [-1, 0, 0, 1, 0, 0];
        const { cropper } = await open();

        action("rotate-right").click();
        action("rotate-left").click();

        expect(cropper.calls).toEqual([{ method: "$rotate", args: ["-90deg"] }, { method: "$rotate", args: ["90deg"] }]);
    });

    it("switches the canvas's drag between drawing a selection and moving the image, and says which is on", async () => {
        const { wrapper, cropper } = await open();
        const handle = cropper.canvas.querySelector(":scope > cropper-handle")!;

        expect(action("drag-crop").getAttribute("aria-pressed")).toBe("true");
        expect(action("drag-move").getAttribute("aria-pressed")).toBe("false");

        action("drag-move").click();
        await wrapper.vm.$nextTick();

        expect(handle.getAttribute("action")).toBe("move");
        expect(action("drag-move").getAttribute("aria-pressed")).toBe("true");
        expect(action("drag-crop").getAttribute("aria-pressed")).toBe("false");

        action("drag-crop").click();
        expect(handle.getAttribute("action")).toBe("select");
    });

    it("toggles the drag mode on a double click, as toggleDragModeOnDblclick did", async () => {
        const { wrapper, cropper } = await open();
        const handle = cropper.canvas.querySelector(":scope > cropper-handle")!;

        cropper.canvas.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
        await wrapper.vm.$nextTick();
        expect(handle.getAttribute("action")).toBe("move");
        expect(action("drag-move").getAttribute("aria-pressed")).toBe("true");

        cropper.canvas.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
        expect(handle.getAttribute("action")).toBe("select");
    });
});

describe("the aspect ratio buttons", () => {
    it("are absent for fewer than two ratios, and under a fixed ratio", async () => {
        await open({ aspectRatios: ["16:9"] });
        expect(ratioButtons()).toHaveLength(0);
        wrappers.pop()!.unmount();
        fake.state.instances = [];

        await open({ aspectRatios: ["16:9", null], fixedRatio: 1 });
        expect(ratioButtons()).toHaveLength(0);
    });

    it("set the selection's ratio, NaN for free, and aria-pressed follows", async () => {
        const { wrapper, cropper } = await open({ aspectRatios: ["16:9", "4:3", null] });

        expect(ratioButtons().map((button) => button.textContent?.trim())).toEqual(["16:9", "4:3", "Free"]);
        expect(ratioButtons().map((button) => button.getAttribute("aria-pressed"))).toEqual(["false", "false", "true"]);

        ratioButtons()[1]!.click();
        await wrapper.vm.$nextTick();
        expect(ratioButtons().map((button) => button.getAttribute("aria-pressed"))).toEqual(["false", "true", "false"]);
        expect(cropper.selection.aspectRatio).toBe(4 / 3);

        ratioButtons()[2]!.click();
        await wrapper.vm.$nextTick();
        expect(ratioButtons().map((button) => button.getAttribute("aria-pressed"))).toEqual(["false", "false", "true"]);
        expect(cropper.selection.aspectRatio).toBeNaN();
    });

    it("starts with the entry that matches the viewport", async () => {
        await open({ aspectRatios: ["16:9", "4:3", null], viewportWidth: 4, viewportHeight: 3 });

        expect(ratioButtons().map((button) => button.getAttribute("aria-pressed"))).toEqual(["false", "true", "false"]);
    });
});

describe("the manual inputs", () => {
    beforeEach(() => {
        fake.state.canvasRect = { x: 100, y: 100, width: 400, height: 300 };
        fake.state.imageRect = { x: 110, y: 120, width: 200, height: 100 };
        fake.state.matrix = [0.5, 0, 0, 0.5, 0, 0];
    });

    it("show the selection in the image's own pixels, rounded, as cropperjs 1's crop event did", async () => {
        const { wrapper, cropper } = await open({ manualInputs: true });

        Object.assign(cropper.selection, { x: 30.2, y: 40, width: 100, height: 50.4 });
        cropper.selection.dispatchEvent(new CustomEvent("change", { detail: { x: 30.2, y: 40, width: 100, height: 50.4 } }));
        await flushPromises();
        await wrapper.vm.$nextTick();

        expect(["x", "y", "width", "height", "rotate"].map((name) => field(name).value)).toEqual(["40", "40", "200", "101", "0"]);
    });

    it("read the rotation from the transform, flipped or not", async () => {
        fake.state.matrix = [0, -0.5, -0.5, 0, 0, 0];
        const { wrapper, cropper } = await open({ manualInputs: true });

        cropper.cropperImage.dispatchEvent(new CustomEvent("transform"));
        await flushPromises();
        await wrapper.vm.$nextTick();

        expect(field("rotate").value).toBe("90");
    });

    it("write the selection back in the canvas's pixels, turn by the rotation's difference, and skip a blank", async () => {
        const { cropper } = await open({ manualInputs: true });

        Object.assign(cropper.selection, { x: 30, y: 40, width: 100, height: 50 });

        field("width").value = "120";
        field("width").dispatchEvent(new Event("change", { bubbles: true }));
        field("rotate").value = "45";
        field("rotate").dispatchEvent(new Event("change", { bubbles: true }));
        field("height").value = "";
        field("height").dispatchEvent(new Event("change", { bubbles: true }));

        expect(cropper.calls).toEqual([
            { method: "$change", args: [30, 40, 60, 50] },
            { method: "$rotate", args: ["45deg"] },
        ]);
    });
    it("keep a fixed ratio by changing the other side, as cropperjs 1's setData did, so a smaller width still shrinks the selection", async () => {
        const { cropper } = await open({ manualInputs: true });

        Object.assign(cropper.selection, { x: 30, y: 40, width: 100, height: 50, aspectRatio: 2 });

        field("width").value = "100";
        field("width").dispatchEvent(new Event("change", { bubbles: true }));
        field("height").value = "20";
        field("height").dispatchEvent(new Event("change", { bubbles: true }));

        expect(cropper.calls).toEqual([
            { method: "$change", args: [30, 40, 50, 25] },
            { method: "$change", args: [30, 40, 20, 10] },
        ]);
    });
});

describe("saving", () => {
    function saved(wrapper: VueWrapper): File[] {
        return (wrapper.emitted("save") ?? []).map(([file]) => file as File);
    }

    async function press(): Promise<void> {
        document.body.querySelector<HTMLButtonElement>('[data-slot="oriel-editor-save"]')!.click();
        await flushPromises();
    }

    function toCanvasOptions(cropper: InstanceType<typeof fake.FakeCropper>): { width?: number; height?: number; beforeDraw: (context: object, canvas: object) => void } {
        return cropper.calls.find((call) => call.method === "$toCanvas")!.args[0] as never;
    }

    it("builds a new file named {stem}-v{n}, in the source's type, at the resize size, and closes", async () => {
        const { wrapper, cropper } = await open({ emptyFillColor: "#fff", resizeWidth: 64, resizeHeight: 32 });
        const canvas = canvasYielding(new Blob(["y"], { type: "image/jpeg" }));
        fake.state.canvas = canvas;

        await press();

        expect(toCanvasOptions(cropper)).toMatchObject({ width: 64, height: 32 });
        expect(canvas.requestedType).toBe("image/jpeg");
        expect(saved(wrapper).map((file) => [file.name, file.type])).toEqual([["photo-v1.jpg", "image/jpeg"]]);
        expect(wrapper.emitted("update:open")).toEqual([[false]]);
        expect(wrapper.emitted("failed")).toBeUndefined();
    });

    it("fills the empty area and smooths the image before cropper draws", async () => {
        const { cropper } = await open({ emptyFillColor: "#fff" });
        fake.state.canvas = canvasYielding(new Blob(["y"], { type: "image/jpeg" }));

        await press();

        const context: Record<string, unknown> = { fillRect: vi.fn() };
        toCanvasOptions(cropper).beforeDraw(context, { width: 7, height: 5 });

        expect(context).toMatchObject({ fillStyle: "#fff", imageSmoothingEnabled: true, imageSmoothingQuality: "high" });
        expect(context.fillRect).toHaveBeenCalledWith(0, 0, 7, 5);
    });

    it.each<[string, ImageEditorOptions, { width?: number; height?: number }]>([
        ["no resize: the image's own pixels", {}, { width: 200, height: 100 }],
        ["a width alone", { resizeWidth: 64 }, { width: 64, height: undefined }],
        ["a height alone", { resizeHeight: 32 }, { width: undefined, height: 32 }],
    ])("sizes the output for %s", async (_label, options, size) => {
        fake.state.matrix = [0, 0.5, -0.5, 0, 0, 0];
        const { cropper } = await open(options);
        Object.assign(cropper.selection, { width: 100, height: 50 });
        fake.state.canvas = canvasYielding(new Blob(["y"], { type: "image/jpeg" }));

        await press();

        const { width, height } = toCanvasOptions(cropper);
        expect({ width, height }).toEqual(size);
    });

    it("fills with transparent unless told otherwise, and bumps a version", async () => {
        const { wrapper, cropper } = await open({}, { name: "photo-v4.jpg" });
        fake.state.canvas = canvasYielding(new Blob(["y"], { type: "image/jpeg" }));

        await press();

        const context: Record<string, unknown> = { fillRect: () => {} };
        toCanvasOptions(cropper).beforeDraw(context, { width: 1, height: 1 });
        expect(context.fillStyle).toBe("transparent");
        expect(saved(wrapper)[0]!.name).toBe("photo-v5.jpg");
    });

    it("saves an svg as a png", async () => {
        const { wrapper } = await open({}, { type: "image/svg+xml", name: "logo.svg" });
        const canvas = canvasYielding(new Blob(["y"], { type: "image/png" }));
        fake.state.canvas = canvas;

        await press();

        expect(canvas.requestedType).toBe("image/png");
        expect(saved(wrapper).map((file) => [file.name, file.type])).toEqual([["logo-v1.png", "image/png"]]);
    });

    it("rounds a circle crop onto a png canvas", async () => {
        const { wrapper } = await open({ circle: true }, { type: "image/jpeg", name: "me.jpg" });
        const calls: string[] = [];
        let requested: string | undefined;

        vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
            drawImage: () => calls.push("drawImage"),
            beginPath: () => calls.push("beginPath"),
            ellipse: (...args: number[]) => calls.push(`ellipse ${args.join(",")}`),
            fill: () => calls.push("fill"),
        } as unknown as CanvasRenderingContext2D);
        HTMLCanvasElement.prototype.toDataURL = function (type) {
            requested = type;

            return "data:image/png;base64,eQ==";
        };
        fake.state.canvas = { width: 40, height: 20, toDataURL: () => "" };

        await press();

        expect(calls).toEqual(["drawImage", "beginPath", "ellipse 20,10,20,10,0,0,6.283185307179586", "fill"]);
        expect(requested).toBe("image/png");
        expect(saved(wrapper).map((file) => [file.name, file.type])).toEqual([["me-v1.png", "image/png"]]);
    });

    it("encodes the crop without canvas.toBlob, which Chromium leaves to idle tasks a busy page can starve for seconds", async () => {
        const { wrapper } = await open();
        fake.state.canvas = {
            width: 40,
            height: 20,
            toBlob: () => undefined,
            toDataURL: () => "data:image/png;base64,eQ==",
        } as unknown as FakeCanvas;

        await press();

        expect(saved(wrapper).map((file) => [file.name, file.type, file.size])).toEqual([["photo-v1.png", "image/png", 1]]);
        expect(wrapper.emitted("update:open")).toEqual([[false]]);
        expect(wrapper.emitted("failed")).toBeUndefined();
    });

    it("emits failed for a null blob", async () => {
        const { wrapper } = await open();
        fake.state.canvas = canvasYielding(null);

        await press();

        expect(wrapper.emitted("failed")).toHaveLength(1);
        expect(saved(wrapper)).toEqual([]);
    });

    it("emits failed when cropper cannot draw the selection", async () => {
        const { wrapper } = await open();
        fake.state.canvas = new Error("The current element is not connected to the DOM.");

        await press();

        expect(wrapper.emitted("failed")).toHaveLength(1);
        expect(saved(wrapper)).toEqual([]);
    });

    it("emits failed when the canvas throws", async () => {
        const { wrapper } = await open();
        fake.state.canvas = {
            width: 1,
            height: 1,
            toDataURL: () => {
                throw new Error("tainted");
            },
        };
        vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
        await wrapper.setProps({ options: { circle: true } });

        await press();

        expect(wrapper.emitted("failed")).toHaveLength(1);
    });
});

describe("a URL source", () => {
    it("loads straight into the image, with no object url, and no crossorigin for a same-origin url", async () => {
        const { cropper } = await open({}, { source: "/storage/a.png", sourceType: "image/png" });

        expect(cropper.image.getAttribute("src")).toBe("/storage/a.png");
        expect(cropper.image.hasAttribute("crossorigin")).toBe(false);
        expect(URL.createObjectURL).not.toHaveBeenCalled();
    });

    it("sets crossorigin for a cross-origin url only, and revokes nothing on close", async () => {
        const { wrapper, cropper } = await open({}, { source: "https://cdn.example.com/a.png", sourceType: "image/png" });

        expect(cropper.image.getAttribute("crossorigin")).toBe("anonymous");

        await wrapper.setProps({ open: false });
        await flushPromises();

        expect(revoked).toEqual([]);
        expect(cropper.destroyed).toBe(true);
    });

    it("saves in the declared type when it is png, jpeg or webp, else png", async () => {
        const types: string[] = [];

        for (const [sourceType, expected] of [["image/webp", "image/webp"], ["image/gif", "image/png"], [undefined, "image/png"]] as const) {
            fake.state.instances = [];
            const { wrapper } = await open({}, { source: "/a.img", sourceType, name: "a.img" });
            const canvas = canvasYielding(new Blob(["y"], { type: expected }));
            fake.state.canvas = canvas;

            document.body.querySelector<HTMLButtonElement>('[data-slot="oriel-editor-save"]')!.click();
            await flushPromises();

            types.push(`${canvas.requestedType} ${(wrapper.emitted("save")![0]![0] as File).name}`);
            wrapper.unmount();
            wrappers = [];
        }

        expect(types).toEqual(["image/webp a-v1.webp", "image/png a-v1.png", "image/png a-v1.png"]);
    });

    it("fails when the image cannot load", async () => {
        const { wrapper, cropper } = await open({}, { source: "/missing.png", sourceType: "image/png" });

        cropper.image.dispatchEvent(new Event("error"));

        expect(wrapper.emitted("failed")).toHaveLength(1);
        expect(wrapper.emitted("update:open")).toEqual([[false]]);
    });

    it.each([
        ["$toCanvas", new DOMException("tainted", "SecurityError"), undefined],
        [
            "toDataURL",
            undefined,
            () => { throw new DOMException("tainted", "SecurityError"); },
        ],
    ])("fails, not rejects, when %s raises a SecurityError", async (_where, onCrop, onBlob) => {
        const { wrapper } = await open({}, { source: "https://cdn.example.com/a.png", sourceType: "image/png" });

        if (onCrop !== undefined) {
            fake.state.canvas = onCrop;
        } else {
            fake.state.canvas = { width: 1, height: 1, toDataURL: onBlob };
        }

        document.body.querySelector<HTMLButtonElement>('[data-slot="oriel-editor-save"]')!.click();
        await flushPromises();

        expect(wrapper.emitted("failed")).toHaveLength(1);
        expect(wrapper.emitted("save")).toBeUndefined();
    });
});

describe("a circle cropper", () => {
    const css = readFileSync(join(__dirname, "..", "styles/oriel.css"), "utf8");

    it("marks the editor so its selection previews the circle the save masks to, as v5 rounds its view box", async () => {
        await open({ circle: true });

        expect(element(".oriel-image-editor").hasAttribute("data-circle")).toBe(true);
        expect(css).toMatch(/\.oriel-image-editor\[data-circle\] :is\(cropper-selection, cropper-grid, cropper-handle\[action="move"\]\) \{\s*border-radius: 50%;/);
    });

    it("leaves a plain editor square", async () => {
        await open();

        expect(element(".oriel-image-editor").hasAttribute("data-circle")).toBe(false);
    });
});

describe("the reset", () => {
    it("is a named button that puts the image and the selection back as they opened, as v5's editor.reset()", async () => {
        const { cropper } = await open({}, { translations: { editor_reset: "Zuruecksetzen" } });
        const button = element('[data-slot="oriel-editor-reset"]') as HTMLButtonElement;

        expect(button.tagName).toBe("BUTTON");
        expect(button.textContent?.trim()).toBe("Zuruecksetzen");

        button.click();

        expect(cropper.calls.map(({ method, args }) => [method, ...args])).toEqual([["$resetTransform"], ["$center", "contain"], ["$reset"]]);
    });

    it("falls back to English", async () => {
        await open();

        expect(element('[data-slot="oriel-editor-reset"]').textContent?.trim()).toBe("Reset");
    });
});

describe("a crop only editor", () => {
    // v5 draws the control panel's tools, ratios, inputs and Reset only when imageEditor() is explicitly on (FileUpload.php:1034-1160).
    it("draws the image, Save and Cancel, and none of the tools, ratios, inputs or Reset", async () => {
        await open({ cropOnly: true, manualInputs: true, aspectRatios: ["1:1", "16:9"] });

        expect(document.body.querySelectorAll('[data-slot="oriel-editor-action"], [data-slot="oriel-editor-ratio"], [data-field], [data-slot="oriel-editor-reset"]')).toHaveLength(0);
        expect(element('[data-slot="oriel-editor-save"]')).not.toBeNull();
        expect(element('[data-slot="oriel-editor-cancel"]')).not.toBeNull();
    });

    it("keeps them all in an editor asked for", async () => {
        await open({ manualInputs: true, aspectRatios: ["1:1", "16:9"] });

        expect(document.body.querySelectorAll('[data-slot="oriel-editor-action"]').length).toBeGreaterThan(0);
        expect(document.body.querySelectorAll('[data-slot="oriel-editor-ratio"]')).toHaveLength(2);
        expect(document.body.querySelectorAll("[data-field]")).toHaveLength(5);
        expect(element('[data-slot="oriel-editor-reset"]')).not.toBeNull();
    });
});

describe("a resized editor", () => {
    let observed: { callback: ResizeObserverCallback; target: Element | null; disconnected: boolean }[] = [];

    beforeEach(() => {
        observed = [];
        vi.stubGlobal("ResizeObserver", class {
            entry: { callback: ResizeObserverCallback; target: Element | null; disconnected: boolean };

            constructor(callback: ResizeObserverCallback) {
                this.entry = { callback, target: null, disconnected: false };
                observed.push(this.entry);
            }

            observe(target: Element) { this.entry.target = target; }
            unobserve() {}
            disconnect() { this.entry.disconnected = true; }
        });
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    function resize(width: number): void {
        fake.state.canvasRect = { ...fake.state.canvasRect, width };
        observed[0]!.callback([{ contentRect: { width } } as ResizeObserverEntry], {} as ResizeObserver);
    }

    it("refits the image to the canvas's new width and keeps the selection on the same pixels of the image, as cropperjs 1 did", async () => {
        fake.state.imageRect = { x: 20, y: 10, width: 360, height: 280 };
        const { cropper } = await open();

        expect(observed).toHaveLength(1);
        expect(observed[0]!.target).toBe(cropper.canvas);
        Object.assign(cropper.selection, { x: 40, y: 30, width: 100, height: 50 });

        resize(200);

        // The image shrinks by the canvas's ratio, its corner moves to the same share of the canvas, and the selection is written back from the image's own pixels.
        expect(cropper.calls.map(({ method, args }) => [method, ...args])).toEqual([["$scale", 0.5], ["$move", -10, -5], ["$change", 40, 30, 100, 50]]);
    });

    // cropperjs 2's $reset() goes back to the canvas pixels the selection opened at, stale once the canvas is resized.
    it("resets the selection to where it opened in the image's own pixels after a resize", async () => {
        fake.state.imageRect = { x: 20, y: 10, width: 360, height: 280 };
        const { cropper } = await open();

        // cropperjs places the opening selection with a change event once the image is ready.
        Object.assign(cropper.selection, { x: 40, y: 30, width: 100, height: 50 });
        cropper.selection.dispatchEvent(new CustomEvent("change", { cancelable: true, detail: { x: 40, y: 30, width: 100, height: 50 } }));
        await flushPromises();

        resize(200);
        // The canvas is half as wide, so the image, once reset and centred, is half its opening size.
        fake.state.imageRect = { x: 10, y: 5, width: 180, height: 140 };
        fake.state.matrix = [0.5, 0, 0, 0.5, 0, 0];
        cropper.calls = [];

        element('[data-slot="oriel-editor-reset"]').click();

        // The opening selection was image pixels 20,20 at 100 by 50, drawn at half scale from the image's new corner.
        expect(cropper.calls.map(({ method, args }) => [method, ...args])).toEqual([["$resetTransform"], ["$center", "contain"], ["$change", 20, 15, 50, 25]]);
    });

    it("does nothing for the canvas's first size or an unchanged width, and stops observing on close", async () => {
        const { wrapper, cropper } = await open();

        resize(400);
        expect(cropper.calls).toEqual([]);

        await wrapper.setProps({ open: false });
        expect(observed[0]!.disconnected).toBe(true);
    });
});

describe("the cropper's lifetime", () => {
    it("is destroyed and its object url revoked when the dialog closes", async () => {
        const { wrapper, cropper } = await open();

        await wrapper.setProps({ open: false });
        await flushPromises();

        expect(cropper.destroyed).toBe(true);
        expect(revoked).toEqual(["blob:oriel-test"]);
    });

    it("is destroyed on unmount", async () => {
        const { wrapper, cropper } = await open();

        wrapper.unmount();
        wrappers = [];

        expect(cropper.destroyed).toBe(true);
        expect(revoked).toEqual(["blob:oriel-test"]);
    });

    it("cancel asks to close without saving", async () => {
        const { wrapper } = await open();

        document.body.querySelector<HTMLButtonElement>('[data-slot="oriel-editor-cancel"]')!.click();

        expect(wrapper.emitted("update:open")).toEqual([[false]]);
        expect(wrapper.emitted("save")).toBeUndefined();
    });

    it("builds nothing while closed", async () => {
        const wrapper = mount(OrielImageEditor, {
            attachTo: document.body,
            props: { open: false, source: new Blob(["x"], { type: "image/png" }), name: "a.png", options: {}, translations: {} },
        });
        wrappers.push(wrapper);
        await flushPromises();

        expect(fake.state.instances).toHaveLength(0);
        expect(document.body.querySelector('[data-slot="oriel-image-editor"]')).toBeNull();
    });
});

describe("a host without cropperjs", () => {
    it("logs the install command and emits failed, with no unhandled rejection", async () => {
        fake.state.missing = true;

        const wrapper = mount(OrielImageEditor, {
            attachTo: document.body,
            props: { open: true, source: new Blob(["x"], { type: "image/png" }), name: "a.png", options: {}, translations: {} },
        });
        wrappers.push(wrapper);

        await vi.waitFor(() => expect(wrapper.emitted("failed")).toHaveLength(1));

        expect(wrapper.emitted("update:open")).toEqual([[false]]);
        expect(spies.error).toHaveBeenCalledTimes(1);
        expect(String(spies.error.mock.calls[0]![0])).toContain("npm install cropperjs@^2.3");
        spies.error.mockClear();
    });
});

function sourceFiles(directory: string): string[] {
    return readdirSync(directory).flatMap((entry) => {
        const path = join(directory, entry);

        return statSync(path).isDirectory() ? sourceFiles(path) : [path];
    });
}

describe("the wrap contract", () => {
    it("lets exactly one module name cropperjs", () => {
        const root = join(__dirname, "..", "src");
        const naming = sourceFiles(root)
            .filter((path) => /cropperjs/i.test(readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")))
            .map((path) => path.slice(root.length + 1));

        expect(naming).toEqual(["components/fields/OrielImageEditor.vue"]);
    });
});
