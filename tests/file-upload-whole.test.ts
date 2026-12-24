import { flushPromises, mount } from "@vue/test-utils";
import Sortable from "sortablejs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, nextTick } from "vue";
import OrielFileUpload from "@/components/OrielFileUpload.vue";
import { orielFormKey } from "@/composables/orielForm";
import { isActiveContent, ratioOf, safeFileUrl, safeLength } from "@/lib/fileBelts";
import { cropRect, resizeSize, transformImage } from "@/lib/imageTransform";
import { clearXsrfCookie, settle, stubXhr, type CapturedRequest } from "./xhr-stub";
import { makeStubForm } from "./oriel-form-context";

/**
 * The file upload past its basics: the panel's behaviours (open, download, preview, reorder,
 * delete, paste, parallel uploads, layouts), the belts between untrusted input and the browser,
 * the client image rules, and the image editor's hand-off, whose output must reach the endpoint
 * as an ordinary upload. The editor itself is stubbed: its own suite covers cropperjs, and here
 * only what the field gives it and does with what it hands back is under test.
 */


vi.mock("vue-sonner", () => ({ toast: { error: () => undefined } }));

vi.mock("@inertiajs/vue3", async (importOriginal) => {
    const actual = await importOriginal<Record<string, unknown>>();

    return { ...actual, usePage: () => ({ props: {} }) };
});

const editorProps: { current: Record<string, unknown> | null } = { current: null };
let editorEmit: ((event: "save" | "failed" | "close", payload?: File) => void) | null = null;

vi.mock("@/components/fields/OrielImageEditor.vue", () => ({
    default: defineComponent({
        props: { open: Boolean, source: [Object, String], sourceType: String, name: String, options: Object, translations: Object },
        emits: ["update:open", "save", "failed"],
        setup(props, { emit }) {
            editorProps.current = props as Record<string, unknown>;
            editorEmit = (event, payload) => (event === "save" ? emit("save", payload as File) : event === "close" ? emit("update:open", false) : emit("failed"));

            return () => h("div", { "data-slot": "stub-editor" });
        },
    }),
}));

function mountField(props: Record<string, unknown> = {}, form = makeStubForm()) {
    return {
        form,
        wrapper: mount(OrielFileUpload, {
            props: { name: "photos", label: "Photos", uploadUrl: "/upload", multiple: true, ...props },
            global: { provide: { [orielFormKey as symbol]: form } },
        }),
    };
}

const file = (name = "face.png", type = "image/png", size = 1024): File => new File([new Uint8Array(size)], name, { type });

async function flush(): Promise<void> {
    for (let turn = 0; turn < 6; turn++) {
        await settle();
        await nextTick();
    }
}

async function choose(wrapper: ReturnType<typeof mount>, ...files: File[]): Promise<void> {
    const input = wrapper.find("input[type=file]");

    Object.defineProperty(input.element, "files", { value: files, configurable: true });
    await input.trigger("change");
    await flush();
}

function settled(wrapper: ReturnType<typeof mount>, ...descriptors: Record<string, unknown>[]) {
    return {
        wrapper,
        descriptors,
    };
}

const stored = (name: string, extra: Record<string, unknown> = {}) => ({ value: `token-${name}`, name, mime: "image/png", url: `/storage/${name}`, ...extra });

beforeEach(() => {
    clearXsrfCookie();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    editorProps.current = null;
    editorEmit = null;
});

describe("the belts", () => {
    it("lets a link carry http, https, blob and a relative path, and nothing the URL parser reads as a script", () => {
        for (const url of ["https://cdn.test/a.png", "http://cdn.test/a.png", "blob:https://x.test/uuid", "/storage/a.png", "a/b.png", "//cdn.test/a.png"]) {
            expect(safeFileUrl(url)).toBe(url);
        }

        for (const url of ["javascript:alert(1)", "JaVaScRiPt:alert(1)", "java\tscript:alert(1)", " javascript:alert(1)", "data:text/html,<script>alert(1)</script>", "vbscript:x", "file:///etc/passwd", "", undefined]) {
            expect(safeFileUrl(url)).toBeUndefined();
        }
    });

    it("names the types a browser runs as a page", () => {
        for (const type of ["image/svg+xml", "IMAGE/SVG+XML", "text/html; charset=utf-8", "application/xhtml+xml", "text/xml", "application/xml"]) {
            expect(isActiveContent(type)).toBe(true);
        }

        for (const type of ["image/png", "application/pdf", "text/plain"]) {
            expect(isActiveContent(type)).toBe(false);
        }
    });

    it("reads a ratio and a length only in the shapes the server validates", () => {
        expect(ratioOf("16:9")).toBeCloseTo(1.7778, 3);
        expect(ratioOf("4/3")).toBeCloseTo(1.3333, 3);
        expect(ratioOf("0:5")).toBeUndefined();
        expect(ratioOf("a:b")).toBeUndefined();
        expect(ratioOf(undefined)).toBeUndefined();
        expect(safeLength("120px")).toBe("120px");
        expect(safeLength("8.5rem")).toBe("8.5rem");
        expect(safeLength("10px; background:url(x)")).toBeUndefined();
        expect(safeLength("calc(1px)")).toBeUndefined();
    });
});

describe("the image rules", () => {
    it("centre crops to a ratio", () => {
        expect(cropRect(1600, 900, 1)).toEqual({ x: 350, y: 0, width: 900, height: 900 });
        expect(cropRect(900, 1600, 1)).toEqual({ x: 0, y: 350, width: 900, height: 900 });
        expect(cropRect(1600, 900, 16 / 9)).toEqual({ x: 0, y: 0, width: 1600, height: 900 });
    });

    it("resizes by mode, and never enlarges unless asked", () => {
        expect(resizeSize(600, 600, { resizeMode: "cover", width: 500, height: 500, upscale: false })).toEqual({ canvasWidth: 500, canvasHeight: 500, scale: 500 / 600 });
        expect(resizeSize(300, 300, { resizeMode: "cover", width: 500, height: 500, upscale: false })).toEqual({ canvasWidth: 300, canvasHeight: 300, scale: 1 });
        expect(resizeSize(300, 300, { resizeMode: "cover", width: 500, height: 500, upscale: true }).canvasWidth).toBe(500);
        expect(resizeSize(2000, 1000, { resizeMode: "contain", width: 1280, upscale: true })).toMatchObject({ canvasWidth: 1280, canvasHeight: 640 });
        expect(resizeSize(2000, 1000, { resizeMode: "contain", width: 400, height: 400, upscale: true })).toMatchObject({ canvasWidth: 400, canvasHeight: 200 });
        expect(resizeSize(100, 100, { resizeMode: "force", width: 300, height: 200, upscale: false })).toMatchObject({ canvasWidth: 100, canvasHeight: 100 });
        expect(resizeSize(1000, 1000, { resizeMode: "force", width: 300, height: 200, upscale: false })).toMatchObject({ canvasWidth: 300, canvasHeight: 200 });
    });

    it("hands the same file back for anything it should not redraw", async () => {
        const options = { cropRatio: 1, resizeMode: "cover" as const, width: 500, height: 500, upscale: true, orient: true };

        for (const candidate of [file("a.svg", "image/svg+xml"), file("a.gif", "image/gif"), file("a.pdf", "application/pdf")]) {
            expect(await transformImage(candidate, options)).toBe(candidate);
        }

        const png = file("a.png", "image/png");

        // Nothing asked for, so nothing redrawn: orientation alone never re-encodes a file.
        expect(await transformImage(png, { upscale: true, orient: true })).toBe(png);

        // No decoder: the cost is the saving, never the upload.
        vi.stubGlobal("createImageBitmap", undefined);

        expect(await transformImage(png, options)).toBe(png);
    });
});

describe("the panel", () => {
    it("draws no link for a stored file unless it is openable, and none for active content or a script URL", async () => {
        const files = [
            stored("a.png"),
            stored("b.svg", { mime: "image/svg+xml" }),
            stored("c.html", { mime: "text/html" }),
            stored("d.png", { url: "javascript:alert(1)" }),
            stored("e.png", { url: "java\tscript:alert(1)" }),
        ];
        const { wrapper } = mountField({ files, openable: true }, makeStubForm({ photos: files.map((entry) => entry.value) }));

        const hrefs = wrapper.findAll("[data-slot='oriel-file-open']").map((anchor) => anchor.attributes("href"));

        expect(hrefs).toEqual(["/storage/a.png"]);
        expect(wrapper.html().includes("javascript:")).toBe(false);
        expect(wrapper.html().includes("java\tscript")).toBe(false);

        // POSITIVE CONTROL: without openable() the same ordinary file is not linked at all.
        const { wrapper: plain } = mountField({ files: [stored("a.png")] });

        expect(plain.findAll("[data-slot='oriel-file-open']")).toHaveLength(0);
    });

    it("still previews active content, which an img never runs, and draws no preview when previewable(false)", () => {
        const files = [stored("b.svg", { mime: "image/svg+xml" })];

        expect(mountField({ files }).wrapper.find("[data-slot='oriel-file-thumbnail']").exists()).toBe(true);
        expect(mountField({ files, previewable: false }).wrapper.find("[data-slot='oriel-file-thumbnail']").exists()).toBe(false);
    });

    it("downloads under a name stripped of path separators and control characters", () => {
        const files = [stored("ok.png"), stored("x.png", { name: "../../etc/pa\nss\\wd.png" }), stored("long.png", { name: `${"a".repeat(300)}.png` })];
        const { wrapper } = mountField({ files, downloadable: true });
        const names = wrapper.findAll("[data-slot='oriel-file-download']").map((anchor) => anchor.attributes("download")!);

        expect(names[0]).toBe("ok.png");
        expect(names[1]).not.toMatch(/[/\\\n]/);
        expect(names[1]).toContain("pa");
        expect(names[2]!.length).toBeLessThanOrEqual(120);
        expect(names[2]).toMatch(/\.png$/);

        expect(mountField({ files }).wrapper.findAll("[data-slot='oriel-file-download']")).toHaveLength(0);
    });

    it("keeps the remove button off a stored file under deletable(false), and a cancel on an upload in flight", async () => {
        const captured = stubXhr();
        const files = [stored("a.png")];
        const { wrapper } = mountField({ files, deletable: false }, makeStubForm({ photos: ["token-a.png"] }));

        expect(wrapper.find("button[aria-label='Remove a.png']").exists()).toBe(false);

        await choose(wrapper, file("new.png"));

        expect(captured).toHaveLength(1);
        expect(wrapper.find("button[aria-label='Cancel upload of new.png']").exists()).toBe(true);

        const { wrapper: ordinary } = mountField({ files }, makeStubForm({ photos: ["token-a.png"] }));

        expect(ordinary.find("button[aria-label='Remove a.png']").exists()).toBe(true);
    });

    it("reorders with move up and move down, committing the order, and not when reorderable is off", async () => {
        const files = [stored("a.png"), stored("b.png"), stored("c.png")];
        const form = makeStubForm({ photos: files.map((entry) => entry.value) });
        const { wrapper } = mountField({ files, reorderable: true }, form);

        expect(wrapper.find("button[aria-label='Move a.png up']").attributes("disabled")).toBeDefined();
        expect(wrapper.find("button[aria-label='Move c.png down']").attributes("disabled")).toBeDefined();

        await wrapper.find("button[aria-label='Move c.png up']").trigger("click");

        expect(form.state.photos).toEqual(["token-a.png", "token-c.png", "token-b.png"]);

        await wrapper.find("button[aria-label='Move a.png down']").trigger("click");

        expect(form.state.photos).toEqual(["token-c.png", "token-a.png", "token-b.png"]);

        expect(mountField({ files }).wrapper.find("button[aria-label='Move a.png down']").exists()).toBe(false);
    });

    it("reverts Sortable's own move on a pointer drop and applies the new order through state", async () => {
        const files = [stored("a.png"), stored("b.png"), stored("c.png")];
        const form = makeStubForm({ photos: files.map((entry) => entry.value) });
        const { wrapper } = mountField({ files, reorderable: true }, form);

        await flushPromises();

        const list = wrapper.find("li[data-state='settled']").element.parentElement as HTMLElement;
        const sortable = Sortable.get(list);

        expect(sortable).toBeTruthy();

        const options = (sortable as unknown as { options: { onStart?: (event: unknown) => void; onUpdate: (event: unknown) => void; onEnd?: (event: unknown) => void } }).options;
        const order = () => Array.from(list.querySelectorAll<HTMLElement>("li[data-row-id]")).map((item) => item.dataset.rowId);
        const before = order();
        const items = Array.from(list.children) as HTMLElement[];
        const moved = items[2]!;

        expect(items).toHaveLength(3);

        options.onStart?.({ item: moved });
        list.insertBefore(moved, items[0]!);
        options.onUpdate({ from: list, item: moved, oldIndex: 2, newIndex: 0 });
        options.onEnd?.({ from: list, item: moved, oldIndex: 2, newIndex: 0 });

        expect(order()).toEqual(before);

        await nextTick();

        expect(form.state.photos).toEqual(["token-c.png", "token-a.png", "token-b.png"]);
        expect(wrapper.findAll("li[data-state='settled']").map((item) => /[abc]\.png/.exec(item.text())?.[0])).toEqual(["c.png", "a.png", "b.png"]);
    });

    it("runs at most maxParallelUploads at a time and starts the next as one settles", async () => {
        const captured = stubXhr();
        const { wrapper } = mountField({ maxParallelUploads: 1, appendFiles: true });

        await choose(wrapper, file("a.png"), file("b.png"), file("c.png"));

        expect(captured).toHaveLength(1);
        expect(wrapper.findAll("li[data-state='uploading']")).toHaveLength(3);

        (captured[0] as CapturedRequest).respond(200, { value: "t-a", name: "a.png" });
        await flush();

        expect(captured).toHaveLength(2);

        (captured[1] as CapturedRequest).respond(200, { value: "t-b", name: "b.png" });
        await flush();
        (captured[2] as CapturedRequest).respond(200, { value: "t-c", name: "c.png" });
        await flush();

        expect(wrapper.findAll("li[data-state='settled']")).toHaveLength(3);

        // POSITIVE CONTROL: with no limit all three leave at once.
        const free = stubXhr();
        const { wrapper: unlimited } = mountField({ appendFiles: true });

        await choose(unlimited, file("a.png"), file("b.png"), file("c.png"));

        expect(free).toHaveLength(3);
    });

    it("tells the form it has work in flight until the last upload settles, and again when one is cancelled", async () => {
        const captured = stubXhr();
        const form = makeStubForm();
        const { wrapper } = mountField({ appendFiles: true }, form);

        await choose(wrapper, file("a.png"), file("b.png"));

        // One hold for the pick, which lasts until its last upload settles, and one per upload.
        expect(form.working).toBe(3);

        (captured[0] as CapturedRequest).respond(200, { value: "t-a", name: "a.png" });
        await flush();

        expect(form.working).toBe(2);

        await wrapper.find("button[aria-label='Cancel upload of b.png']").trigger("click");
        await flush();

        expect(form.working).toBe(0);
    });

    it("tells the form it has work from the pick, while the file is still being measured and cropped", async () => {
        let release: () => void = () => {};

        vi.stubGlobal("createImageBitmap", () => new Promise((resolve) => (release = () => resolve({ width: 100, height: 100, close: () => undefined }))));
        stubXhr();
        const form = makeStubForm();
        const { wrapper } = mountField({ multiple: false, imageAspectRatio: ["1:1"], automaticallyCropImagesToAspectRatio: true, automaticallyResizeImagesMode: "cover", automaticallyResizeImagesToWidth: 50, automaticallyResizeImagesToHeight: 50 }, form);

        await choose(wrapper, file("a.png"));

        // Nothing has been sent, and the form already knows a file is on its way.
        expect(form.working).toBe(1);

        release();
        await flush();
    });

    it("uploads a pasted image from inside the field, and ignores a paste under pasteable(false)", async () => {
        const captured = stubXhr();
        const { wrapper } = mountField({ appendFiles: true });
        const paste = (target: ReturnType<typeof mount>) => {
            const event = new Event("paste", { bubbles: true, cancelable: true });

            Object.defineProperty(event, "clipboardData", { value: { files: [file("pasted.png")] } });
            target.find("[data-slot='oriel-file-panel']").element.dispatchEvent(event);

            return event;
        };

        expect(paste(wrapper).defaultPrevented).toBe(true);
        await flush();
        expect(captured).toHaveLength(1);

        const { wrapper: off } = mountField({ pasteable: false });

        expect(paste(off).defaultPrevented).toBe(false);
        await flush();
        expect(captured).toHaveLength(1);
    });

    it("draws the layouts v5 names, with the geometry only from values the server validated", () => {
        const files = [stored("a.png")];

        const grid = mountField({ files, panelLayout: "grid", itemPanelAspectRatio: 1.5 }).wrapper;

        expect(grid.find("[data-slot='oriel-file-list']").classes()).toContain("grid");
        expect(grid.find("[data-slot='oriel-file-thumbnail']").attributes("style")).toContain("aspect-ratio: 1.5");

        const circle = mountField({ files, avatar: true, panelLayout: "compact circle", multiple: false }).wrapper;

        expect(circle.find("[data-slot='oriel-file-thumbnail']").classes()).toContain("rounded-full");

        const tall = mountField({ files, imagePreviewHeight: "120px" }).wrapper;

        expect(tall.find("[data-slot='oriel-file-thumbnail']").attributes("style")).toContain("height: 120px");

        const hostile = mountField({ files, imagePreviewHeight: "10px; background:url(x)" }).wrapper;

        expect(hostile.find("[data-slot='oriel-file-thumbnail']").attributes("style") ?? "").not.toContain("url(");

        const integrated = mountField({ files, panelLayout: "integrated" }).wrapper;

        expect(integrated.find("[data-slot='oriel-file-panel']").classes()).toContain("border");
    });
});

describe("the image rules at the pick", () => {
    const stubBitmap = (width: number, height: number) =>
        vi.stubGlobal("createImageBitmap", async () => ({ width, height, close: () => undefined }));

    it("refuses an image that is not the ratio when nothing crops it and nothing offers the editor", async () => {
        stubBitmap(1000, 1000);
        const captured = stubXhr();
        const { wrapper } = mountField({ multiple: false, imageAspectRatio: ["16:9"] });

        await choose(wrapper, file("square.png"));

        expect(captured).toHaveLength(0);
        expect(wrapper.text()).toContain("That image does not have the required aspect ratio.");

        stubBitmap(1920, 1080);
        const { wrapper: fits } = mountField({ multiple: false, imageAspectRatio: ["16:9"] });

        await choose(fits, file("wide.png"));

        expect(captured).toHaveLength(1);
    });

    it("applies the crop and resize props the server writes, so an avatar leaves the page as the size the field asked for", async () => {
        stubBitmap(800, 600);
        const sizes: Array<[number, number]> = [];
        const real = document.createElement.bind(document);

        vi.spyOn(document, "createElement").mockImplementation(((tag: string) => {
            if (tag !== "canvas") {
                return real(tag);
            }

            const canvas = {
                width: 0,
                height: 0,
                getContext: () => ({ drawImage: () => undefined }),
                toDataURL: (type: string) => {
                    sizes.push([canvas.width, canvas.height]);

                    return `data:${type};base64,eA==`;
                },
            };

            return canvas as unknown as HTMLElement;
        }) as typeof document.createElement);

        const captured = stubXhr();
        const { wrapper } = mountField({
            multiple: false,
            imageAspectRatio: ["1:1"],
            automaticallyCropImagesToAspectRatio: true,
            automaticallyResizeImagesMode: "cover",
            automaticallyResizeImagesToWidth: 500,
            automaticallyResizeImagesToHeight: 500,
            automaticallyUpscaleImagesWhenResizing: false,
        });

        await choose(wrapper, file("wide.png"));

        // 800 by 600 centre cropped to 600 square, then drawn at 500: the names are the server's.
        expect(sizes).toEqual([[500, 500]]);
        expect(captured).toHaveLength(1);
    });

    it("hands the editor an image that is not the ratio, with the ratio fixed, and uploads what it returns through the endpoint", async () => {
        stubBitmap(1000, 1000);
        const captured = stubXhr();
        const { wrapper } = mountField({
            multiple: false,
            imageAspectRatio: ["16:9"],
            automaticallyOpenImageEditorForAspectRatio: true,
            imageEditor: true,
            maxSize: 1,
        });

        await choose(wrapper, file("square.png"));

        // Held for the editor: nothing has left the page.
        expect(captured).toHaveLength(0);
        expect(editorProps.current).not.toBeNull();
        expect((editorProps.current!.options as { fixedRatio: number }).fixedRatio).toBeCloseTo(16 / 9, 4);
        expect(editorProps.current!.name).toBe("square.png");

        // An edited file over the cap is refused here as any file is: the editor's output is an
        // ordinary upload and the same belts apply (the endpoint repeats them).
        editorEmit!("save", file("square-v1.png", "image/png", 4096));
        await flush();

        expect(captured).toHaveLength(0);
        expect(wrapper.text()).toContain("larger than");
    });

    // v5's isImageEditorExplicitlyEnabled(): an editor opened only for the ratio crops and nothing more.
    it("opens a crop only editor for a field the server marks so, and a whole one otherwise", async () => {
        stubBitmap(1000, 1000);
        stubXhr();
        const cropOnly = mountField({ multiple: false, imageAspectRatio: ["16:9"], automaticallyOpenImageEditorForAspectRatio: true, imageEditor: true, imageEditorCropOnly: true });

        await choose(cropOnly.wrapper, file("square.png"));

        expect((editorProps.current!.options as { cropOnly?: boolean; manualInputs?: boolean })).toMatchObject({ cropOnly: true, manualInputs: false });

        const whole = mountField({ multiple: false, imageAspectRatio: ["16:9"], automaticallyOpenImageEditorForAspectRatio: true, imageEditor: true });

        await choose(whole.wrapper, file("square.png"));

        expect((editorProps.current!.options as { cropOnly?: boolean; manualInputs?: boolean })).toMatchObject({ cropOnly: false, manualInputs: true });
    });

    it("sends an edited file to the same endpoint under the same field, and the original's token leaves only once it settles", async () => {
        const captured = stubXhr();
        const form = makeStubForm({ photos: ["token-a.png", "token-b.png"] });
        const { wrapper } = mountField({ files: [stored("a.png"), stored("b.png")], imageEditor: true }, form);

        await wrapper.findAll("button[aria-label='Edit a.png']")[0]!.trigger("click");

        // A stored file is edited from its own URL, which the field passed through its belt.
        expect(editorProps.current!.source).toBe("/storage/a.png");
        expect(editorProps.current!.sourceType).toBe("image/png");

        editorEmit!("save", file("a-v1.png"));
        await flush();

        expect(captured).toHaveLength(1);
        expect((captured[0] as CapturedRequest).url).toBe("/upload");
        expect(((captured[0] as CapturedRequest).body as FormData).get("field")).toBe("photos");
        expect(((captured[0] as CapturedRequest).body as FormData).get("file")).toBeInstanceOf(File);
        // The original stays until the replacement has settled.
        expect(form.state.photos).toEqual(["token-a.png", "token-b.png"]);

        (captured[0] as CapturedRequest).respond(200, { value: "token-a1", name: "a-v1.png" });
        await flush();

        // The edited file takes the original's place, not the end of the list.
        expect(form.state.photos).toEqual(["token-a1", "token-b.png"]);
    });

    it("edits a file picked on this page from its own bytes, and says so when the editor cannot open", async () => {
        const captured = stubXhr();
        const { wrapper } = mountField({ multiple: false, imageEditor: true });
        const original = file("mine.png");

        await choose(wrapper, original);
        (captured[0] as CapturedRequest).respond(200, { value: "t-mine", name: "mine.png" });
        await flush();

        await wrapper.find("button[aria-label='Edit mine.png']").trigger("click");

        expect(editorProps.current!.source).toBe(original);

        editorEmit!("failed");
        await flush();

        expect(wrapper.text()).toContain("That image could not be opened for editing.");
    });

    it("never opens the editor from a URL the belt refuses, and says so", async () => {
        const files = [stored("evil.png", { url: "javascript:alert(1)" }), stored("ok.png")];
        const { wrapper } = mountField({ files, imageEditor: true });

        await wrapper.findAll("[data-slot='oriel-file-edit']")[0]!.trigger("click");

        expect(editorProps.current).toBeNull();
        expect(wrapper.text()).toContain("That image could not be opened for editing.");

        // POSITIVE CONTROL: the ordinary row opens it, from its own URL.
        await wrapper.findAll("[data-slot='oriel-file-edit']")[1]!.trigger("click");

        expect(editorProps.current!.source).toBe("/storage/ok.png");
    });

    it("refuses a file held for its ratio, and says so, when the editor cannot open", async () => {
        vi.stubGlobal("createImageBitmap", async () => ({ width: 1000, height: 1000, close: () => undefined }));
        const captured = stubXhr();
        const { wrapper } = mountField({ multiple: false, imageAspectRatio: ["16:9"], automaticallyOpenImageEditorForAspectRatio: true, imageEditor: true });

        await choose(wrapper, file("square.png"));
        editorEmit!("failed");
        await flush();

        expect(captured).toHaveLength(0);
        expect(wrapper.find("li").text()).toContain("square.png");
        expect(wrapper.find("li").text()).toContain("That image could not be opened for editing.");
    });

    it("keeps the first file held and refuses a second that also needs the editor", async () => {
        vi.stubGlobal("createImageBitmap", async () => ({ width: 1000, height: 1000, close: () => undefined }));
        stubXhr();
        const { wrapper } = mountField({ imageAspectRatio: ["16:9"], automaticallyOpenImageEditorForAspectRatio: true, imageEditor: true });

        await choose(wrapper, file("one.png"), file("two.png"));

        expect(editorProps.current!.name).toBe("one.png");
        expect(wrapper.find("li").text()).toContain("two.png");
        expect(wrapper.find("li").text()).toContain("That image does not have the required aspect ratio.");
    });

    it("sends nothing when the editor opened for a ratio is closed without saving", async () => {
        vi.stubGlobal("createImageBitmap", async () => ({ width: 1000, height: 1000, close: () => undefined }));
        const captured = stubXhr();
        const { wrapper } = mountField({ multiple: false, imageAspectRatio: ["16:9"], automaticallyOpenImageEditorForAspectRatio: true, imageEditor: true });

        await choose(wrapper, file("square.png"));

        expect(editorProps.current).not.toBeNull();

        editorEmit!("close");
        await flush();

        // The original square was never the field's to upload.
        expect(captured).toHaveLength(0);
        expect(wrapper.find("li").exists()).toBe(false);
    });

    it("holds an svg that mismatches the ratio to the editor's svg gates before the auto-open", async () => {
        vi.stubGlobal("createImageBitmap", async () => ({ width: 1000, height: 1000, close: () => undefined }));
        const svg = () => file("logo.svg", "image/svg+xml");
        const options = { multiple: false, imageAspectRatio: ["16:9"], automaticallyOpenImageEditorForAspectRatio: true, imageEditor: true };

        const { wrapper: disabled } = mountField({ ...options, editableSvgs: false });

        await choose(disabled, svg());

        expect(editorProps.current).toBeNull();

        vi.stubGlobal("confirm", () => false);
        const { wrapper: declined } = mountField({ ...options, confirmSvgEditing: true });

        await choose(declined, svg());

        expect(editorProps.current).toBeNull();

        // POSITIVE CONTROLS: a confirmed svg opens it, and so does a raster the gates never
        // concern.
        vi.stubGlobal("confirm", () => true);
        const { wrapper: confirmed } = mountField({ ...options, confirmSvgEditing: true });

        await choose(confirmed, svg());

        expect(editorProps.current).not.toBeNull();

        editorEmit!("close");
        await flush();

        const { wrapper: raster } = mountField({ ...options, editableSvgs: false });

        await choose(raster, file("square.png"));

        expect(editorProps.current).not.toBeNull();
    });

    it("draws no edit button for a non-image, for a disabled field or for a field without the editor, and gates svg", async () => {
        const files = [stored("a.png"), stored("doc.pdf", { mime: "application/pdf" })];

        expect(mountField({ files, imageEditor: true }).wrapper.findAll("[data-slot='oriel-file-edit']")).toHaveLength(1);
        expect(mountField({ files }).wrapper.findAll("[data-slot='oriel-file-edit']")).toHaveLength(0);
        expect(mountField({ files, imageEditor: true, disabled: true }).wrapper.findAll("[data-slot='oriel-file-edit']")).toHaveLength(0);

        const svg = [stored("logo.svg", { mime: "image/svg+xml" })];
        const { wrapper } = mountField({ files: svg, imageEditor: true, editableSvgs: false });

        await wrapper.find("[data-slot='oriel-file-edit']").trigger("click");

        expect(editorProps.current).toBeNull();
        expect(wrapper.text()).toContain("SVG files cannot be edited.");

        vi.stubGlobal("confirm", () => false);
        const { wrapper: confirming } = mountField({ files: svg, imageEditor: true, confirmSvgEditing: true });

        await confirming.find("[data-slot='oriel-file-edit']").trigger("click");

        expect(editorProps.current).toBeNull();

        vi.stubGlobal("confirm", () => true);
        await confirming.find("[data-slot='oriel-file-edit']").trigger("click");

        expect(editorProps.current).not.toBeNull();
    });
});

describe("a disabled field", () => {
    it("accepts no file, no paste and no drop, and offers neither remove nor reorder", async () => {
        const captured = stubXhr();
        const files = [stored("a.png"), stored("b.png")];
        const { wrapper } = mountField({ files, disabled: true, reorderable: true, appendFiles: true }, makeStubForm({ photos: ["token-a.png", "token-b.png"] }));

        expect(wrapper.find("input[type=file]").attributes("disabled")).toBeDefined();
        expect(wrapper.find("button[aria-label='Remove a.png']").attributes("disabled")).toBeDefined();
        expect(wrapper.find("button[aria-label='Move a.png down']").exists()).toBe(false);

        const event = new Event("paste", { bubbles: true, cancelable: true });

        Object.defineProperty(event, "clipboardData", { value: { files: [file("p.png")] } });
        wrapper.find("[data-slot='oriel-file-panel']").element.dispatchEvent(event);
        await flush();

        expect(captured).toHaveLength(0);
        settled(wrapper);
    });
});

describe("review findings (ADR-0127)", () => {
    it("never sends a file whose queued upload the reader cancelled", async () => {
        const captured = stubXhr();
        const { wrapper } = mountField({ maxParallelUploads: 1 });

        await choose(wrapper, file("a.png"), file("secret.png"));

        expect(captured).toHaveLength(1);

        await wrapper.find("button[aria-label='Cancel upload of secret.png']").trigger("click");
        (captured[0] as CapturedRequest).respond(200, { value: "t-a", name: "a.png" });
        await flush();

        expect(captured).toHaveLength(1);
    });

    it("keeps the stored original when the edited file is refused, and swaps it only once the new one settles", async () => {
        const captured = stubXhr();
        const form = makeStubForm({ photos: ["token-a.png"] });
        const { wrapper } = mountField({ files: [stored("a.png")], imageEditor: true, maxSize: 2 }, form);

        await wrapper.find("button[aria-label='Edit a.png']").trigger("click");
        editorEmit!("save", file("a-v1.png", "image/png", 4096));
        await flush();

        expect(form.state.photos).toEqual(["token-a.png"]);

        // POSITIVE CONTROL: a small edit settles and replaces it.
        await wrapper.find("button[aria-label='Edit a.png']").trigger("click");
        editorEmit!("save", file("a-v2.png", "image/png", 1));
        await flush();
        (captured[0] as CapturedRequest).respond(200, { value: "t-new", name: "a-v2.png" });
        await flush();

        expect(form.state.photos).toEqual(["t-new"]);
    });

    it("keeps the original when the server rejects the edited file", async () => {
        const captured = stubXhr();
        const form = makeStubForm({ photos: ["token-a.png"] });
        const { wrapper } = mountField({ files: [stored("a.png")], imageEditor: true }, form);

        await wrapper.find("button[aria-label='Edit a.png']").trigger("click");
        editorEmit!("save", file("a-v1.png"));
        await flush();
        (captured[0] as CapturedRequest).respond(422, { message: "no", errors: { file: ["no"] } });
        await flush();

        expect(form.state.photos).toEqual(["token-a.png"]);
    });

    it("holds an edited file to the field's ratio as it holds a chosen one", async () => {
        vi.stubGlobal("createImageBitmap", async () => ({ width: 160, height: 90, close: () => undefined }));
        const captured = stubXhr();
        const { wrapper } = mountField({ files: [stored("a.png")], imageEditor: true, imageAspectRatio: ["1:1"] });

        await wrapper.find("button[aria-label='Edit a.png']").trigger("click");
        editorEmit!("save", file("a-v1.png"));
        await flush();

        expect(captured).toHaveLength(0);
    });

    it("counts files still uploading against maxFiles", async () => {
        const captured = stubXhr();
        const { wrapper } = mountField({ maxFiles: 2 });

        await choose(wrapper, file("a.png"));
        await choose(wrapper, file("b.png"), file("c.png"));

        expect(captured).toHaveLength(2);
        expect(wrapper.text()).toContain("2");
    });

    it("draws no open link for a descriptor with no type or a type that is XML in disguise", () => {
        for (const mime of ["application/rss+xml", "image/svg", "application/vnd.x+xml", "text/html"]) {
            expect(isActiveContent(mime)).toBe(true);
        }

        expect(isActiveContent(undefined)).toBe(true);
        expect(isActiveContent("image/png")).toBe(false);
        expect(isActiveContent("application/pdf")).toBe(false);
    });
});
