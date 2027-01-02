<script lang="ts">
export interface ImageEditorOptions {
    viewportWidth?: number;
    viewportHeight?: number;
    mode?: 1 | 2 | 3;
    emptyFillColor?: string;
    circle?: boolean;
    /** "w:h", or null for a free crop. */
    aspectRatios?: (string | null)[];
    /** Forces the crop box's ratio, as v5's automatic open for an aspect ratio does. */
    fixedRatio?: number;
    manualInputs?: boolean;
    /** v5's editor opened only for the ratio: no tools, ratios, inputs or Reset. */
    cropOnly?: boolean;
    resizeWidth?: number;
    resizeHeight?: number;
}
</script>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref, useTemplateRef, watch, type Component } from "vue";
import {
    ArrowDown,
    ArrowLeft,
    ArrowRight,
    ArrowUp,
    Crop,
    FlipHorizontal,
    FlipVertical,
    Move,
    RotateCcw,
    RotateCw,
    Scan,
    ZoomIn,
    ZoomOut,
} from "@lucide/vue";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { editedFileName } from "@/lib/editedFileName";
import { encodeCanvas } from "@/lib/encodeCanvas";
import { DIALOG_SCROLL } from "@/lib/modalWidth";
import type Cropper from "cropperjs";
import type { CropperCanvas, CropperImage, CropperSelection } from "cropperjs";

/**
 * The image editor's dialog, and the only module that loads cropperjs.
 *
 * cropperjs is an optional peer dependency at ^2.3 (custom elements: `cropper-canvas`,
 * `cropper-image`, `cropper-selection`), externalised and imported here lazily, so a page with
 * no editor never fetches it. Nothing else names it. The elements paint themselves in their
 * shadow roots; their colours are the host's tokens, handed in through `theme-color`.
 *
 * v5 drives cropperjs 1, whose crop data is in the image's own pixels. v2 works in the canvas's
 * pixels, so the numeric inputs, the 100% zoom and the output size are converted through the
 * image's transform. Every operation is also a real button, and the numeric inputs are the
 * keyboard path to the selection.
 */
interface CropData {
    x: number;
    y: number;
    width: number;
    height: number;
    rotate: number;
}

interface Rect {
    x: number;
    y: number;
    width: number;
    height: number;
}

interface Editor {
    cropper: Cropper;
    canvas: CropperCanvas;
    image: CropperImage;
    selection: CropperSelection;
    handle: Element;
}

const props = defineProps<{
    open: boolean;
    /** A picked file, or a URL the caller has already passed through its scheme belt. */
    source: Blob | string;
    /** The MIME type of a URL source, which carries none. */
    sourceType?: string;
    name: string;
    options: ImageEditorOptions;
    translations: Partial<Record<string, string>>;
}>();

const emit = defineEmits<{
    "update:open": [value: boolean];
    save: [file: File];
    failed: [];
}>();

const image = useTemplateRef<HTMLImageElement>("image");
const url = ref<string | null>(null);
let ownsUrl = false;
const fields = reactive<Record<"x" | "y" | "width" | "height" | "rotate", number | "">>({ x: "", y: "", width: "", height: "", rotate: "" });
const dragMode = ref<"move" | "crop">("crop");
const activeRatio = ref<number | null>(null);

let editor: Editor | null = null;
/** The selection cropperjs opened with, in the image's own pixels, so a reset after a resize lands on the same part of the image. */
let opened: CropData | null = null;
let generation = 0;
let resizes: ResizeObserver | null = null;

const text = (key: string, fallback: string): string => props.translations[key] ?? fallback;

function parseRatio(ratio: string | null): number {
    if (ratio === null) {
        return Number.NaN;
    }

    const [width = 0, height = 0] = ratio.split(":").map(Number);

    return width > 0 && height > 0 ? width / height : Number.NaN;
}

const initialRatio = computed(() => {
    if (props.options.fixedRatio !== undefined) {
        return props.options.fixedRatio;
    }

    return props.options.viewportWidth !== undefined && props.options.viewportHeight !== undefined
        ? props.options.viewportWidth / props.options.viewportHeight
        : Number.NaN;
});

const ratios = computed(() =>
    props.options.fixedRatio === undefined && (props.options.aspectRatios?.length ?? 0) >= 2
        ? props.options.aspectRatios!.map((ratio) => ({ ratio, value: parseRatio(ratio) }))
        : [],
);

interface Tool {
    action: string;
    label: string;
    icon: Component;
    run: (editor: Editor) => void;
    pressed?: () => boolean;
}

const groups = computed<Tool[][]>(() => [
    [
        { action: "drag-move", label: text("editor_drag_move", "Drag to move"), icon: Move, run: (e) => setDragMode(e, "move"), pressed: () => dragMode.value === "move" },
        { action: "drag-crop", label: text("editor_drag_crop", "Drag to crop"), icon: Crop, run: (e) => setDragMode(e, "crop"), pressed: () => dragMode.value === "crop" },
        { action: "zoom-in", label: text("editor_zoom_in", "Zoom in"), icon: ZoomIn, run: (e) => e.image.$zoom(0.1) },
        { action: "zoom-out", label: text("editor_zoom_out", "Zoom out"), icon: ZoomOut, run: (e) => e.image.$zoom(-0.1) },
        { action: "zoom-100", label: text("editor_zoom_100", "Zoom to 100%"), icon: Scan, run: (e) => e.image.$scale(1 / scaleOf(e.image.$getTransform())) },
    ],
    [
        { action: "move-left", label: text("editor_move_left", "Move left"), icon: ArrowLeft, run: (e) => e.image.$move(-10, 0) },
        { action: "move-right", label: text("editor_move_right", "Move right"), icon: ArrowRight, run: (e) => e.image.$move(10, 0) },
        { action: "move-up", label: text("editor_move_up", "Move up"), icon: ArrowUp, run: (e) => e.image.$move(0, -10) },
        { action: "move-down", label: text("editor_move_down", "Move down"), icon: ArrowDown, run: (e) => e.image.$move(0, 10) },
    ],
    [
        { action: "rotate-left", label: text("editor_rotate_left", "Rotate left"), icon: RotateCcw, run: (e) => turn(e, -90) },
        { action: "rotate-right", label: text("editor_rotate_right", "Rotate right"), icon: RotateCw, run: (e) => turn(e, 90) },
        { action: "flip-horizontal", label: text("editor_flip_horizontal", "Flip horizontal"), icon: FlipHorizontal, run: (e) => e.image.$scale(-1, 1) },
        { action: "flip-vertical", label: text("editor_flip_vertical", "Flip vertical"), icon: FlipVertical, run: (e) => e.image.$scale(1, -1) },
    ],
]);

const inputs = computed(() => [
    { key: "x" as const, label: text("editor_x", "X") },
    { key: "y" as const, label: text("editor_y", "Y") },
    { key: "width" as const, label: text("editor_width", "Width") },
    { key: "height" as const, label: text("editor_height", "Height") },
    { key: "rotate" as const, label: text("editor_rotation", "Rotation") },
]);

function round(value: number | undefined): number | "" {
    return typeof value === "number" && Number.isFinite(value) ? Math.round(value) : "";
}

function scaleOf(matrix: number[]): number {
    return Math.hypot(matrix[0]!, matrix[1]!);
}

function isFlipped(matrix: number[]): boolean {
    return matrix[0]! * matrix[3]! - matrix[1]! * matrix[2]! < 0;
}

function setDragMode(e: Editor, mode: "move" | "crop"): void {
    e.handle.setAttribute("action", mode === "move" ? "move" : "select");
    dragMode.value = mode;
}

function toggleDragMode(): void {
    if (editor !== null) {
        setDragMode(editor, dragMode.value === "crop" ? "move" : "crop");
    }
}

/** Turns the image clockwise on screen; under a flip the image's own axes turn the other way. */
function turn(e: Editor, degrees: number): void {
    e.image.$rotate(`${isFlipped(e.image.$getTransform()) ? -degrees : degrees}deg`);
}

/** The image's drawn box, rotated and scaled, in the canvas's pixels. */
function imageRect(e: Editor): Rect {
    const canvas = e.canvas.getBoundingClientRect();
    const drawn = e.image.getBoundingClientRect();

    return { x: drawn.x - canvas.x, y: drawn.y - canvas.y, width: drawn.width, height: drawn.height };
}

/** cropperjs 1's getData(): the selection in the image's own pixels, and the rotation in degrees. */
function readData(e: Editor): CropData {
    const matrix = e.image.$getTransform();
    const scale = scaleOf(matrix);
    const box = imageRect(e);
    const sign = isFlipped(matrix) ? -1 : 1;
    const { x, y, width, height } = e.selection;

    return {
        x: (x - box.x) / scale,
        y: (y - box.y) / scale,
        width: width / scale,
        height: height / scale,
        rotate: (Math.atan2(sign * matrix[1]!, sign * matrix[0]!) * 180) / Math.PI,
    };
}

function writeData(e: Editor, key: keyof CropData, value: number): void {
    if (key === "rotate") {
        turn(e, value - readData(e).rotate);

        return;
    }

    const data = { ...readData(e), [key]: value };
    const ratio = e.selection.aspectRatio;

    // cropperjs 2 keeps a fixed ratio by covering, which ignores a smaller side; cropperjs 1's setData moved the other side.
    if (ratio > 0 && key === "width") {
        data.height = value / ratio;
    } else if (ratio > 0 && key === "height") {
        data.width = value * ratio;
    }

    writeSelection(e, data);
}

function writeSelection(e: Editor, data: CropData): void {
    const scale = scaleOf(e.image.$getTransform());
    const box = imageRect(e);

    e.selection.$change(box.x + data.x * scale, box.y + data.y * scale, data.width * scale, data.height * scale);
}

function contains(outer: Rect, inner: Rect): boolean {
    const slack = 1;

    return (inner.width === 0 && inner.height === 0)
        || (inner.x >= outer.x - slack && inner.y >= outer.y - slack
            && inner.x + inner.width <= outer.x + outer.width + slack
            && inner.y + inner.height <= outer.y + outer.height + slack);
}

/** cropperjs 1's view modes 1 to 3, the only ones v5 takes, keep the crop box on the image: a moved or zoomed image pulls the selection inside it. */
function clampSelection(e: Editor): void {
    const box = imageRect(e);
    const { x, y, width, height } = e.selection;

    if (contains(box, { x, y, width, height })) {
        return;
    }

    const shrink = Math.min(1, box.width / width, box.height / height);
    const w = width * shrink;
    const h = height * shrink;

    e.selection.$change(Math.min(Math.max(x, box.x), box.x + box.width - w), Math.min(Math.max(y, box.y), box.y + box.height - h), w, h);
}

function sync(e: Editor): void {
    const data = readData(e);

    fields.x = round(data.x);
    fields.y = round(data.y);
    fields.width = round(data.width);
    fields.height = round(data.height);
    fields.rotate = round(data.rotate);
}

function onField(key: keyof typeof fields, event: Event): void {
    const raw = (event.target as HTMLInputElement).value.trim();
    const value = Number(raw);

    if (editor === null || raw === "" || !Number.isFinite(value)) {
        return;
    }

    writeData(editor, key, value);
}

function chooseRatio(index: number): void {
    activeRatio.value = index;

    if (editor !== null) {
        editor.selection.aspectRatio = ratios.value[index]!.value;
    }
}

/** v5's editor.reset(): the image and the selection as they opened, the ratio kept. */
function reset(e: Editor): void {
    e.image.$resetTransform();
    e.image.$center(e.image.initialCenterSize || e.image.initialFit);

    if (opened === null) {
        e.selection.$reset();
    } else {
        writeSelection(e, opened);
    }
}

/** cropperjs 1 refitted on a window resize: the image scales with the canvas's width and the selection keeps the image's own pixels. */
function refit(e: Editor, from: number, to: number): void {
    const data = readData(e);
    const before = imageRect(e);
    const ratio = to / from;

    e.image.$scale(ratio);

    const after = imageRect(e);

    e.image.$move(before.x * ratio - after.x, before.y * ratio - after.y);
    writeSelection(e, data);
}

function fail(): void {
    emit("failed");
    emit("update:open", false);
}

function template(): string {
    const mode = props.options.mode ?? 1;
    const fit = mode === 2 ? ' min-fit="contain"' : mode === 3 ? ' min-fit="cover"' : "";
    const ratio = initialRatio.value;

    return '<cropper-canvas scale-step="0.02">'
        + `<cropper-image rotatable scalable translatable${fit}></cropper-image>`
        + '<cropper-shade hidden theme-color="color-mix(in oklab, var(--background) 50%, transparent)"></cropper-shade>'
        + '<cropper-handle action="select" plain></cropper-handle>'
        + `<cropper-selection initial-coverage="1" movable resizable outlined theme-color="var(--primary)"${Number.isFinite(ratio) ? ` aspect-ratio="${ratio}"` : ""}>`
        + '<cropper-grid aria-hidden="true" bordered covered theme-color="color-mix(in oklab, var(--primary) 50%, transparent)"></cropper-grid>'
        + '<cropper-crosshair centered theme-color="color-mix(in oklab, var(--primary) 75%, transparent)"></cropper-crosshair>'
        + '<cropper-handle action="move" theme-color="color-mix(in oklab, var(--background) 10%, transparent)"></cropper-handle>'
        + ["n", "e", "s", "w", "ne", "nw", "se", "sw"].map((edge) => `<cropper-handle action="${edge}-resize" theme-color="var(--primary)"></cropper-handle>`).join("")
        + "</cropper-selection></cropper-canvas>";
}

async function build(element: HTMLImageElement): Promise<void> {
    const mine = ++generation;
    let CropperClass: typeof Cropper;

    try {
        CropperClass = (await import("cropperjs")).default;
    } catch (error) {
        console.error("[oriel] The image editor could not load cropperjs, an optional peer dependency of @orielphp/vue3. If it is not installed: npm install cropperjs@^2.3", error);

        if (mine === generation) {
            fail();
        }

        return;
    }

    if (mine !== generation || image.value !== element) {
        return;
    }

    const aspectRatio = initialRatio.value;

    dragMode.value = "crop";
    activeRatio.value = ratios.value.findIndex(({ value }) => Object.is(value, aspectRatio) || value === aspectRatio);
    if (activeRatio.value === -1) {
        activeRatio.value = null;
    }

    const cropper = new CropperClass(element, { template: template() });
    const canvas = cropper.getCropperCanvas();
    const cropperImage = cropper.getCropperImage();
    const selection = cropper.getCropperSelection();
    const handle = canvas?.querySelector(":scope > cropper-handle") ?? null;

    if (canvas === null || cropperImage === null || selection === null || handle === null) {
        cropper.destroy();
        fail();

        return;
    }

    const e: Editor = { cropper, canvas, image: cropperImage, selection, handle };
    const settle = (): void => {
        queueMicrotask(() => {
            if (editor !== e) {
                return;
            }

            clampSelection(e);

            if (props.options.manualInputs === true) {
                sync(e);
            }
        });
    };

    selection.addEventListener("change", (event) => {
        if (!contains(imageRect(e), (event as CustomEvent<Rect>).detail)) {
            event.preventDefault();
        }
    });

    selection.addEventListener("change", (event) => {
        if (opened === null && !event.defaultPrevented && (event as CustomEvent<Rect>).detail.width > 0) {
            queueMicrotask(() => {
                if (editor === e && opened === null) {
                    opened = readData(e);
                }
            });
        }
    });
    selection.addEventListener("change", settle);
    cropperImage.addEventListener("transform", settle);
    editor = e;

    let width = canvas.getBoundingClientRect().width;

    resizes = new ResizeObserver(([entry]) => {
        const to = entry?.contentRect.width ?? width;

        if (editor === e && width > 0 && to > 0 && to !== width) {
            refit(e, width, to);
        }

        width = to;
    });
    resizes.observe(canvas);
}

function destroy(): void {
    generation++;
    resizes?.disconnect();
    resizes = null;
    editor?.cropper.destroy();
    editor = null;
    opened = null;
}

function releaseUrl(): void {
    if (url.value !== null && ownsUrl) {
        URL.revokeObjectURL(url.value);
    }

    url.value = null;
    ownsUrl = false;
}

function isCrossOrigin(href: string): boolean {
    try {
        return new URL(href, window.location.href).origin !== window.location.origin;
    } catch {
        return false;
    }
}

const crossOrigin = computed(() => (typeof props.source === "string" && url.value !== null && isCrossOrigin(url.value) ? "anonymous" : undefined));

const sourceMime = computed(() => (typeof props.source === "string" ? (props.sourceType ?? "") : props.source.type));

function outputType(): string {
    if (props.options.circle === true) {
        return "image/png";
    }

    return ["image/png", "image/jpeg", "image/webp"].includes(sourceMime.value) ? sourceMime.value : "image/png";
}

function onImageError(): void {
    if (props.open) {
        fail();
    }
}

watch(
    () => props.open,
    (open) => {
        if (open) {
            ownsUrl = typeof props.source !== "string";
            url.value = typeof props.source === "string" ? props.source : URL.createObjectURL(props.source);

            return;
        }

        destroy();
        releaseUrl();
    },
    { immediate: true },
);

watch(image, (element) => {
    if (element === null) {
        destroy();

        return;
    }

    if (props.open) {
        void nextTick(() => build(element));
    }
});

onBeforeUnmount(() => {
    destroy();
    releaseUrl();
});

function roundedCanvas(source: HTMLCanvasElement): HTMLCanvasElement {
    const { width, height } = source;
    const canvas = document.createElement("canvas");

    canvas.width = width;
    canvas.height = height;

    const context = canvas.getContext("2d");

    if (context === null) {
        throw new Error("no 2d context");
    }

    context.imageSmoothingEnabled = true;
    context.drawImage(source, 0, 0, width, height);
    context.globalCompositeOperation = "destination-in";
    context.beginPath();
    context.ellipse(width / 2, height / 2, width / 2, height / 2, 0, 0, 2 * Math.PI);
    context.fill();

    return canvas;
}

async function save(): Promise<void> {
    if (editor === null) {
        return;
    }

    const { image: cropperImage, selection } = editor;
    const { resizeWidth, resizeHeight, emptyFillColor } = props.options;
    const scale = scaleOf(cropperImage.$getTransform());
    const type = outputType();

    try {
        let canvas = await selection.$toCanvas({
            width: resizeWidth ?? (resizeHeight === undefined ? selection.width / scale : undefined),
            height: resizeHeight ?? (resizeWidth === undefined ? selection.height / scale : undefined),
            beforeDraw: (context, target) => {
                context.imageSmoothingEnabled = true;
                context.imageSmoothingQuality = "high";
                context.fillStyle = emptyFillColor ?? "transparent";
                context.fillRect(0, 0, target.width, target.height);
            },
        });

        if (props.options.circle === true) {
            canvas = roundedCanvas(canvas);
        }

        const blob = encodeCanvas(canvas, type);

        if (blob === null) {
            fail();

            return;
        }

        const resolved = blob.type !== "" ? blob.type : type;

        emit("save", new File([blob], editedFileName(props.name, resolved), { type: resolved }));
        emit("update:open", false);
    } catch {
        fail();
    }
}
</script>

<template>
    <Dialog :open="open" @update:open="emit('update:open', $event)">
        <DialogContent data-slot="oriel-image-editor" :class="['sm:max-w-3xl', DIALOG_SCROLL]">
            <DialogHeader>
                <DialogTitle>{{ text("editor_title", "Edit image") }}</DialogTitle>
                <DialogDescription class="sr-only">{{ name }}</DialogDescription>
            </DialogHeader>

            <div class="oriel-image-editor" :data-circle="options.circle === true || undefined">
                <div class="oriel-image-editor-stage" @dblclick="toggleDragMode">
                    <img v-if="url !== null" ref="image" :src="url" :crossorigin="crossOrigin" alt="" @error="onImageError">
                </div>
            </div>

            <template v-if="options.cropOnly !== true">
                <div class="flex flex-wrap items-center gap-2" role="toolbar" :aria-label="text('editor_title', 'Edit image')">
                    <div v-for="(group, index) in groups" :key="index" class="flex gap-1" role="group">
                        <Button
                            v-for="tool in group"
                            :key="tool.action"
                            type="button"
                            variant="outline"
                            size="icon-sm"
                            data-slot="oriel-editor-action"
                            :data-action="tool.action"
                            :aria-label="tool.label"
                            :title="tool.label"
                            :aria-pressed="tool.pressed === undefined ? undefined : tool.pressed()"
                            @click="editor !== null && tool.run(editor)"
                        >
                            <component :is="tool.icon" aria-hidden="true" />
                        </Button>
                    </div>
                </div>

                <div v-if="ratios.length > 0" class="flex flex-wrap items-center gap-1" role="group" :aria-label="text('editor_aspect_ratio', 'Aspect ratio')">
                    <Button
                        v-for="(entry, index) in ratios"
                        :key="index"
                        type="button"
                        variant="outline"
                        size="sm"
                        data-slot="oriel-editor-ratio"
                        :aria-pressed="activeRatio === index"
                        @click="chooseRatio(index)"
                    >
                        {{ entry.ratio ?? text("editor_no_fixed_ratio", "Free") }}
                    </Button>
                </div>

                <div v-if="options.manualInputs === true" class="grid grid-cols-5 gap-2">
                    <label v-for="input in inputs" :key="input.key" class="text-muted-foreground flex flex-col gap-1 text-xs">
                        {{ input.label }}
                        <Input type="number" :data-field="input.key" :model-value="fields[input.key]" @change="onField(input.key, $event)" />
                    </label>
                </div>

                <div>
                    <Button type="button" variant="link" size="sm" class="text-destructive px-0" data-slot="oriel-editor-reset" @click="editor !== null && reset(editor)">{{ text("editor_reset", "Reset") }}</Button>
                </div>
            </template>

            <DialogFooter>
                <Button type="button" variant="outline" data-slot="oriel-editor-cancel" @click="emit('update:open', false)">{{ text("editor_cancel", "Cancel") }}</Button>
                <Button type="button" data-slot="oriel-editor-save" @click="void save()">{{ text("editor_save", "Save") }}</Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>
</template>
