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

/**
 * The image editor's dialog, and the only module that loads cropperjs.
 *
 * cropperjs is an optional peer dependency at ^1.6 (cropperjs 2 is a rewrite to web components and is filed), externalised and imported here lazily,
 * so a page with no editor never fetches it. Nothing else names it, and what this file uses of it
 * is enumerated in `NoCropperApi`. Its stylesheet is not imported: the structural rules are
 * restated in `styles/oriel.css`, scoped to `.oriel-image-editor` and painted on the host's tokens.
 *
 * Cropper is pointer first, so every operation is also a real button, and the numeric inputs are
 * the keyboard path to the crop box. Its methods do nothing until the image has decoded and it is
 * ready, and the buttons are not disabled meanwhile, as v5's are not.
 */
interface CropData {
    x: number;
    y: number;
    width: number;
    height: number;
    rotate: number;
    scaleX?: number;
    scaleY?: number;
}

interface NoCropperApi {
    zoom(ratio: number): unknown;
    zoomTo(ratio: number): unknown;
    move(x: number, y: number): unknown;
    rotate(degree: number): unknown;
    scaleX(scale: number): unknown;
    scaleY(scale: number): unknown;
    setDragMode(mode: "move" | "crop"): unknown;
    setAspectRatio(ratio: number): unknown;
    getData(rounded?: boolean): CropData;
    setData(data: Partial<CropData>): unknown;
    getCroppedCanvas(options: object): HTMLCanvasElement | null;
    destroy(): unknown;
}

type NoCropperConstructor = new (image: HTMLImageElement, options: object) => NoCropperApi;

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

let cropper: NoCropperApi | null = null;
let generation = 0;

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
    run: (editor: NoCropperApi) => void;
    pressed?: () => boolean;
}

const groups = computed<Tool[][]>(() => [
    [
        { action: "drag-move", label: text("editor_drag_move", "Drag to move"), icon: Move, run: (e) => { e.setDragMode("move"); dragMode.value = "move"; }, pressed: () => dragMode.value === "move" },
        { action: "drag-crop", label: text("editor_drag_crop", "Drag to crop"), icon: Crop, run: (e) => { e.setDragMode("crop"); dragMode.value = "crop"; }, pressed: () => dragMode.value === "crop" },
        { action: "zoom-in", label: text("editor_zoom_in", "Zoom in"), icon: ZoomIn, run: (e) => e.zoom(0.1) },
        { action: "zoom-out", label: text("editor_zoom_out", "Zoom out"), icon: ZoomOut, run: (e) => e.zoom(-0.1) },
        { action: "zoom-100", label: text("editor_zoom_100", "Zoom to 100%"), icon: Scan, run: (e) => e.zoomTo(1) },
    ],
    [
        { action: "move-left", label: text("editor_move_left", "Move left"), icon: ArrowLeft, run: (e) => e.move(-10, 0) },
        { action: "move-right", label: text("editor_move_right", "Move right"), icon: ArrowRight, run: (e) => e.move(10, 0) },
        { action: "move-up", label: text("editor_move_up", "Move up"), icon: ArrowUp, run: (e) => e.move(0, -10) },
        { action: "move-down", label: text("editor_move_down", "Move down"), icon: ArrowDown, run: (e) => e.move(0, 10) },
    ],
    [
        { action: "rotate-left", label: text("editor_rotate_left", "Rotate left"), icon: RotateCcw, run: (e) => e.rotate(-90) },
        { action: "rotate-right", label: text("editor_rotate_right", "Rotate right"), icon: RotateCw, run: (e) => e.rotate(90) },
        { action: "flip-horizontal", label: text("editor_flip_horizontal", "Flip horizontal"), icon: FlipHorizontal, run: (e) => e.scaleX(-(e.getData().scaleX ?? 0) || -1) },
        { action: "flip-vertical", label: text("editor_flip_vertical", "Flip vertical"), icon: FlipVertical, run: (e) => e.scaleY(-(e.getData().scaleY ?? 0) || -1) },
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

function onCrop(event: { detail: CropData }): void {
    const { x, y, width, height, rotate } = event.detail;

    fields.x = round(x);
    fields.y = round(y);
    fields.width = round(width);
    fields.height = round(height);
    fields.rotate = round(rotate);
}

function onField(key: keyof typeof fields, event: Event): void {
    const raw = (event.target as HTMLInputElement).value.trim();
    const value = Number(raw);

    if (cropper === null || raw === "" || !Number.isFinite(value)) {
        return;
    }

    cropper.setData({ [key]: value });
}

function chooseRatio(index: number): void {
    activeRatio.value = index;
    cropper?.setAspectRatio(ratios.value[index]!.value);
}

function fail(): void {
    emit("failed");
    emit("update:open", false);
}

async function build(element: HTMLImageElement): Promise<void> {
    const mine = ++generation;
    let Cropper: NoCropperConstructor;

    try {
        Cropper = (await import("cropperjs")).default as unknown as NoCropperConstructor;
    } catch (error) {
        console.error("[oriel] The image editor could not load cropperjs, an optional peer dependency of @oriel/vue3. If it is not installed: npm install cropperjs@^1.6", error);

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

    cropper = new Cropper(element, {
        aspectRatio,
        autoCropArea: 1,
        center: true,
        checkCrossOrigin: false,
        checkOrientation: false,
        cropBoxResizable: true,
        guides: true,
        highlight: true,
        responsive: true,
        toggleDragModeOnDblclick: true,
        viewMode: props.options.mode ?? 1,
        wheelZoomRatio: 0.02,
        ...(props.options.manualInputs === true ? { crop: onCrop } : {}),
    });
}

function destroy(): void {
    generation++;
    cropper?.destroy();
    cropper = null;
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

function save(): void {
    if (cropper === null) {
        return;
    }

    const circle = props.options.circle === true;
    const type = outputType();

    try {
        let canvas = cropper.getCroppedCanvas({
            fillColor: props.options.emptyFillColor ?? "transparent",
            width: props.options.resizeWidth,
            height: props.options.resizeHeight,
            imageSmoothingEnabled: true,
            imageSmoothingQuality: "high",
        });

        if (canvas === null) {
            fail();

            return;
        }

        if (circle) {
            canvas = roundedCanvas(canvas);
        }

        canvas.toBlob((blob) => {
            if (blob === null) {
                fail();

                return;
            }

            const resolved = blob.type !== "" ? blob.type : type;

            emit("save", new File([blob], editedFileName(props.name, resolved), { type: resolved }));
            emit("update:open", false);
        }, type);
    } catch {
        fail();
    }
}
</script>

<template>
    <Dialog :open="open" @update:open="emit('update:open', $event)">
        <DialogContent data-slot="oriel-image-editor" class="sm:max-w-3xl">
            <DialogHeader>
                <DialogTitle>{{ text("editor_title", "Edit image") }}</DialogTitle>
                <DialogDescription class="sr-only">{{ name }}</DialogDescription>
            </DialogHeader>

            <div class="oriel-image-editor">
                <div class="oriel-image-editor-stage">
                    <img v-if="url !== null" ref="image" :src="url" :crossorigin="crossOrigin" alt="" @error="onImageError">
                </div>
            </div>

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
                        @click="cropper !== null && tool.run(cropper)"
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

            <DialogFooter>
                <Button type="button" variant="outline" data-slot="oriel-editor-cancel" @click="emit('update:open', false)">{{ text("editor_cancel", "Cancel") }}</Button>
                <Button type="button" data-slot="oriel-editor-save" @click="save">{{ text("editor_save", "Save") }}</Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>
</template>
