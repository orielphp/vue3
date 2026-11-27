import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => {
    interface Call {
        method: string;
        args: unknown[];
    }

    const state = {
        instances: [] as FakeCropper[],
        missing: false,
        canvas: null as unknown,
    };

    class FakeCropper {
        calls: Call[] = [];
        data: Record<string, number | undefined> = { x: 1, y: 2, width: 3, height: 4, rotate: 0 };
        destroyed = false;
        image: HTMLImageElement;
        options: Record<string, unknown>;

        constructor(image: HTMLImageElement, options: Record<string, unknown>) {
            this.image = image;
            this.options = options;
            state.instances.push(this);
        }

        record(method: string, args: unknown[]): this {
            this.calls.push({ method, args });

            return this;
        }

        zoom(...args: unknown[]) { return this.record("zoom", args); }
        zoomTo(...args: unknown[]) { return this.record("zoomTo", args); }
        move(...args: unknown[]) { return this.record("move", args); }
        rotate(...args: unknown[]) { return this.record("rotate", args); }
        scaleX(...args: unknown[]) { return this.record("scaleX", args); }
        scaleY(...args: unknown[]) { return this.record("scaleY", args); }
        setDragMode(...args: unknown[]) { return this.record("setDragMode", args); }
        setAspectRatio(...args: unknown[]) { return this.record("setAspectRatio", args); }
        setData(...args: unknown[]) { return this.record("setData", args); }
        getData() { return this.data; }
        getCroppedCanvas(...args: unknown[]) {
            this.record("getCroppedCanvas", args);

            return state.canvas;
        }
        destroy() {
            this.destroyed = true;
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
import { installConsoleGuard } from "./console-guard";

const spies = installConsoleGuard();

interface FakeCanvas {
    width: number;
    height: number;
    toBlob: (callback: (blob: Blob | null) => void, type?: string) => void;
}

function canvasYielding(blob: Blob | null): FakeCanvas & { requestedType?: string } {
    const canvas: FakeCanvas & { requestedType?: string } = {
        width: 40,
        height: 20,
        toBlob: (callback, type) => {
            canvas.requestedType = type;
            callback(blob);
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
    revoked = [];
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:oriel-test");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation((url) => {
        revoked.push(url);
    });
});

afterEach(() => {
    wrappers.forEach((wrapper) => wrapper.unmount());
    wrappers = [];
    document.body.innerHTML = "";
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

describe("the editor's construction", () => {
    it("opens a labelled dialog and hands cropper v5's options", async () => {
        const { cropper } = await open();

        expect(document.body.querySelector('[data-slot="oriel-image-editor"]')).not.toBeNull();
        expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain("Edit image");
        expect(cropper.image.getAttribute("src")).toBe("blob:oriel-test");
        expect(cropper.options).toMatchObject({
            autoCropArea: 1,
            center: true,
            cropBoxResizable: true,
            guides: true,
            highlight: true,
            responsive: true,
            toggleDragModeOnDblclick: true,
            viewMode: 1,
            wheelZoomRatio: 0.02,
        });
        expect(cropper.options.aspectRatio).toBeNaN();
    });

    it.each<[string, ImageEditorOptions, number]>([
        ["a viewport", { viewportWidth: 16, viewportHeight: 9 }, 16 / 9],
        ["a fixed ratio over a viewport", { viewportWidth: 16, viewportHeight: 9, fixedRatio: 1.5 }, 1.5],
        ["one viewport side only", { viewportWidth: 16 }, Number.NaN],
    ])("derives the aspect ratio from %s", async (_label, options, expected) => {
        const { cropper } = await open(options);

        expect(cropper.options.aspectRatio).toBe(expected);
    });

    it("takes the view mode from the options", async () => {
        const { cropper } = await open({ mode: 3 });

        expect(cropper.options.viewMode).toBe(3);
    });

    it("only reports the crop when the manual inputs are shown", async () => {
        const { cropper } = await open();

        expect(cropper.options.crop).toBeUndefined();
        expect(field("x")).toBeNull();
    });

    it("uses translated labels and falls back to English per key", async () => {
        await open({}, { translations: { editor_title: "Bild bearbeiten", editor_zoom_in: "Vergroessern" } });

        expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain("Bild bearbeiten");
        expect(action("zoom-in").getAttribute("aria-label")).toBe("Vergroessern");
        expect(action("zoom-out").getAttribute("aria-label")).toBe("Zoom out");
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
        ["drag-move", "setDragMode", ["move"]],
        ["drag-crop", "setDragMode", ["crop"]],
        ["zoom-in", "zoom", [0.1]],
        ["zoom-out", "zoom", [-0.1]],
        ["zoom-100", "zoomTo", [1]],
        ["move-left", "move", [-10, 0]],
        ["move-right", "move", [10, 0]],
        ["move-up", "move", [0, -10]],
        ["move-down", "move", [0, 10]],
        ["rotate-left", "rotate", [-90]],
        ["rotate-right", "rotate", [90]],
    ])("%s calls %s with v5's arguments", async (name, method, args) => {
        const { cropper } = await open();

        action(name).click();

        expect(cropper.calls).toEqual([{ method, args }]);
    });

    it("flips from the current scale, as v5 does", async () => {
        const { cropper } = await open();

        action("flip-horizontal").click();
        action("flip-vertical").click();
        cropper.data.scaleX = -1;
        cropper.data.scaleY = 1;
        action("flip-horizontal").click();
        action("flip-vertical").click();

        expect(cropper.calls).toEqual([
            { method: "scaleX", args: [-1] },
            { method: "scaleY", args: [-1] },
            { method: "scaleX", args: [1] },
            { method: "scaleY", args: [-1] },
        ]);
    });

    it("says which drag mode is on", async () => {
        const { wrapper } = await open();

        expect(action("drag-crop").getAttribute("aria-pressed")).toBe("true");
        expect(action("drag-move").getAttribute("aria-pressed")).toBe("false");

        action("drag-move").click();
        await wrapper.vm.$nextTick();

        expect(action("drag-move").getAttribute("aria-pressed")).toBe("true");
        expect(action("drag-crop").getAttribute("aria-pressed")).toBe("false");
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

    it("set the ratio, NaN for free, and aria-pressed follows", async () => {
        const { wrapper, cropper } = await open({ aspectRatios: ["16:9", "4:3", null] });

        expect(ratioButtons().map((button) => button.textContent?.trim())).toEqual(["16:9", "4:3", "Free"]);
        expect(ratioButtons().map((button) => button.getAttribute("aria-pressed"))).toEqual(["false", "false", "true"]);

        ratioButtons()[1]!.click();
        await wrapper.vm.$nextTick();
        expect(ratioButtons().map((button) => button.getAttribute("aria-pressed"))).toEqual(["false", "true", "false"]);

        ratioButtons()[2]!.click();
        await wrapper.vm.$nextTick();
        expect(ratioButtons().map((button) => button.getAttribute("aria-pressed"))).toEqual(["false", "false", "true"]);

        expect(cropper.calls[0]).toEqual({ method: "setAspectRatio", args: [4 / 3] });
        expect(cropper.calls[1]!.method).toBe("setAspectRatio");
        expect(cropper.calls[1]!.args[0]).toBeNaN();
    });

    it("starts with the entry that matches the viewport", async () => {
        await open({ aspectRatios: ["16:9", "4:3", null], viewportWidth: 4, viewportHeight: 3 });

        expect(ratioButtons().map((button) => button.getAttribute("aria-pressed"))).toEqual(["false", "true", "false"]);
    });
});

describe("the manual inputs", () => {
    it("write setData and follow the crop event, rounded, guarding NaN", async () => {
        const { wrapper, cropper } = await open({ manualInputs: true });
        const crop = cropper.options.crop as (event: { detail: object }) => void;

        crop({ detail: { x: 10.4, y: 20.6, width: 300.2, height: 150.5, rotate: 90 } });
        await wrapper.vm.$nextTick();

        expect(["x", "y", "width", "height", "rotate"].map((name) => field(name).value)).toEqual(["10", "21", "300", "151", "90"]);

        crop({ detail: { x: Number.NaN, y: 1, width: 2, height: 3, rotate: 0 } });
        await wrapper.vm.$nextTick();
        expect(field("x").value).toBe("");

        field("width").value = "120";
        field("width").dispatchEvent(new Event("change", { bubbles: true }));
        field("rotate").value = "45";
        field("rotate").dispatchEvent(new Event("change", { bubbles: true }));
        field("height").value = "";
        field("height").dispatchEvent(new Event("change", { bubbles: true }));

        expect(cropper.calls).toEqual([
            { method: "setData", args: [{ width: 120 }] },
            { method: "setData", args: [{ rotate: 45 }] },
        ]);
    });
});

describe("saving", () => {
    function saved(wrapper: VueWrapper): File[] {
        return (wrapper.emitted("save") ?? []).map(([file]) => file as File);
    }

    function press(): void {
        document.body.querySelector<HTMLButtonElement>('[data-slot="oriel-editor-save"]')!.click();
    }

    it("builds a new file named {stem}-v{n}, in the source's type, and closes", async () => {
        const { wrapper, cropper } = await open({ emptyFillColor: "#fff", resizeWidth: 64, resizeHeight: 32 });
        const canvas = canvasYielding(new Blob(["y"], { type: "image/jpeg" }));
        fake.state.canvas = canvas;

        press();

        expect(cropper.calls).toEqual([
            {
                method: "getCroppedCanvas",
                args: [{ fillColor: "#fff", width: 64, height: 32, imageSmoothingEnabled: true, imageSmoothingQuality: "high" }],
            },
        ]);
        expect(canvas.requestedType).toBe("image/jpeg");
        expect(saved(wrapper).map((file) => [file.name, file.type])).toEqual([["photo-v1.jpg", "image/jpeg"]]);
        expect(wrapper.emitted("update:open")).toEqual([[false]]);
        expect(wrapper.emitted("failed")).toBeUndefined();
    });

    it("fills with transparent unless told otherwise, and bumps a version", async () => {
        const { wrapper, cropper } = await open({}, { name: "photo-v4.jpg" });
        fake.state.canvas = canvasYielding(new Blob(["y"], { type: "image/jpeg" }));

        press();

        expect(cropper.calls[0]!.args).toEqual([expect.objectContaining({ fillColor: "transparent", width: undefined, height: undefined })]);
        expect(saved(wrapper)[0]!.name).toBe("photo-v5.jpg");
    });

    it("saves an svg as a png", async () => {
        const { wrapper } = await open({}, { type: "image/svg+xml", name: "logo.svg" });
        const canvas = canvasYielding(new Blob(["y"], { type: "image/png" }));
        fake.state.canvas = canvas;

        press();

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
        HTMLCanvasElement.prototype.toBlob = function (callback, type) {
            requested = type;
            callback(new Blob(["y"], { type: "image/png" }));
        };
        fake.state.canvas = { width: 40, height: 20, toBlob: () => {} };

        press();

        expect(calls).toEqual(["drawImage", "beginPath", "ellipse 20,10,20,10,0,0,6.283185307179586", "fill"]);
        expect(requested).toBe("image/png");
        expect(saved(wrapper).map((file) => [file.name, file.type])).toEqual([["me-v1.png", "image/png"]]);
    });

    it("emits failed for a null blob", async () => {
        const { wrapper } = await open();
        fake.state.canvas = canvasYielding(null);

        press();

        expect(wrapper.emitted("failed")).toHaveLength(1);
        expect(saved(wrapper)).toEqual([]);
    });

    it("emits failed when cropper yields no canvas", async () => {
        const { wrapper } = await open();
        fake.state.canvas = null;

        press();

        expect(wrapper.emitted("failed")).toHaveLength(1);
        expect(saved(wrapper)).toEqual([]);
    });

    it("emits failed when the canvas throws", async () => {
        const { wrapper } = await open();
        fake.state.canvas = {
            width: 1,
            height: 1,
            toBlob: () => {
                throw new Error("tainted");
            },
        };
        vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
        wrapper.setProps({ options: { circle: true } });
        await wrapper.vm.$nextTick();

        press();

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
        ["getCroppedCanvas", () => { throw new DOMException("tainted", "SecurityError"); }, undefined],
        [
            "toBlob",
            undefined,
            () => { throw new DOMException("tainted", "SecurityError"); },
        ],
    ])("fails, not rejects, when %s raises a SecurityError", async (_where, onCrop, onBlob) => {
        const { wrapper, cropper } = await open({}, { source: "https://cdn.example.com/a.png", sourceType: "image/png" });

        if (onCrop !== undefined) {
            cropper.getCroppedCanvas = onCrop as never;
        } else {
            fake.state.canvas = { width: 1, height: 1, toBlob: onBlob };
        }

        document.body.querySelector<HTMLButtonElement>('[data-slot="oriel-editor-save"]')!.click();

        expect(wrapper.emitted("failed")).toHaveLength(1);
        expect(wrapper.emitted("save")).toBeUndefined();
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
        expect(String(spies.error.mock.calls[0]![0])).toContain("npm install cropperjs@^1.6");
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
