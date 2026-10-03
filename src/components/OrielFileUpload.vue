<script setup lang="ts">
import { ArrowDown, ArrowUp, Download, ExternalLink, GripVertical, Pencil, X } from "@lucide/vue";
import { useSortable } from "@vueuse/integrations/useSortable";
import { computed, inject, markRaw, onBeforeUnmount, ref, useId, watch } from "vue";
import { toast } from "vue-sonner";
import type { OrielFieldProps } from "@/lib/fieldProps";
import OrielFieldFrame from "@/components/fields/OrielFieldFrame.vue";
import OrielImageEditor, { type ImageEditorOptions } from "@/components/fields/OrielImageEditor.vue";
import { Button } from "@/components/ui/button";
import { messageFor, orielErrorMessages } from "@/composables/orielErrors";
import { orielFormKey, useOrielField } from "@/composables/orielForm";
import { safeDownloadName } from "@/lib/editedFileName";
import { isActiveContent, ratioOf, safeFileUrl, safeLength } from "@/lib/fileBelts";
import { imageRatio, transformImage } from "@/lib/imageTransform";
import { sendForm, type UploadProgress } from "@/lib/nonVisit";
import type { OrielNode } from "@/protocol";

/**
 * A file upload field. Its value is a signed token string, never bytes, so the enclosing form's
 * submit stays a JSON POST. This component owns the one part that is not JSON: a multipart POST to
 * the app-owned endpoint the wire names, sent through the non-visit seam so it carries the
 * credentials, the XSRF header and the shared failure classification.
 *
 * A file the record already holds arrives in the `files` prop as a descriptor, so an edit form
 * renders its filename with no fetch. The upload endpoint returns the same shape, so a
 * just-uploaded file and a stored one render through one path.
 */

interface FileDescriptor {
    value: string;
    name: string;
    size?: number;
    mime?: string;
    url?: string;
}

interface Translations {
    browse: string;
    drop: string;
    remove: string;
    uploading: string;
    cancel: string;
    failed: string;
    too_large: string;
    wrong_type: string;
    too_many: string;
    wrong_ratio: string;
    open: string;
    download: string;
    edit: string;
    move_up: string;
    move_down: string;
    editor_failed: string;
    editor_svg_confirm: string;
    editor_svg_disabled: string;
}

defineOptions({ orielReceivesNode: true });

const props = withDefaults(defineProps<OrielFieldProps & {
    uploadUrl?: string;
    multiple?: boolean;
    maxFiles?: number;
    minFiles?: number;
    acceptedFileTypes?: string[];
    image?: boolean;
    maxSize?: number;
    minSize?: number;
    default?: string | string[];
    files?: FileDescriptor[];
    translations?: Partial<Translations>;
    node?: OrielNode;
    placeholder?: string;
    avatar?: boolean;
    imagePreviewHeight?: string;
    panelLayout?: string;
    panelAspectRatio?: string;
    itemPanelAspectRatio?: number;
    previewable?: boolean;
    openable?: boolean;
    downloadable?: boolean;
    reorderable?: boolean;
    deletable?: boolean;
    pasteable?: boolean;
    appendFiles?: boolean;
    maxParallelUploads?: number;
    imageAspectRatio?: string[];
    automaticallyCropImagesToAspectRatio?: boolean;
    automaticallyResizeImagesMode?: "cover" | "contain" | "force";
    automaticallyResizeImagesToHeight?: number;
    automaticallyResizeImagesToWidth?: number;
    automaticallyUpscaleImagesWhenResizing?: boolean;
    orientImagesFromExif?: boolean;
    imageEditor?: boolean;
    circleCropper?: boolean;
    editableSvgs?: boolean;
    confirmSvgEditing?: boolean;
    automaticallyOpenImageEditorForAspectRatio?: boolean;
    imageEditorViewportWidth?: number;
    imageEditorViewportHeight?: number;
    imageEditorMode?: 1 | 2 | 3;
    imageEditorEmptyFillColor?: string;
    imageEditorAspectRatioOptions?: (string | null)[];
}>(), {
    previewable: true,
    deletable: true,
    pasteable: true,
    editableSvgs: true,
    automaticallyUpscaleImagesWhenResizing: true,
    orientImagesFromExif: true,
});

type Value = string | string[];

const inputId = useId();
const emptyValue = (): Value => (props.multiple === true ? [] : "");

const { model, errors, validate } = useOrielField<Value>(() => props.name, props.default ?? emptyValue());
const displayErrors = computed(() => (errors.value.length > 0 ? errors.value : undefined));

const failureMessages = orielErrorMessages();

function tr(key: keyof Translations, replacements: Record<string, string> = {}): string {
    const fallback: Translations = {
        browse: "Choose a file",
        drop: "or drop it here",
        remove: "Remove :name",
        uploading: "Uploading :name",
        cancel: "Cancel upload of :name",
        failed: "That file could not be uploaded. Try again.",
        too_large: "That file is larger than :max.",
        wrong_type: "That file type is not accepted.",
        too_many: "You can attach at most :max files.",
        wrong_ratio: "That image does not have the required aspect ratio.",
        open: "Open :name",
        download: "Download :name",
        edit: "Edit :name",
        move_up: "Move :name up",
        move_down: "Move :name down",
        editor_failed: "That image could not be opened for editing.",
        editor_svg_confirm: "Saving an edited SVG turns it into a PNG. Continue?",
        editor_svg_disabled: "SVG files cannot be edited.",
    };

    const template = props.translations?.[key] ?? fallback[key];

    return Object.entries(replacements).reduce(
        (message, [token, replacement]) => message.replaceAll(`:${token}`, replacement),
        template,
    );
}

/**
 * A row the reader can see. `settled` rows are what the form state holds; an `uploading` or
 * `failed` row exists only here, because a file that never reached the server has no token to
 * submit.
 */
interface Row {
    id: number;
    name: string;
    state: "settled" | "uploading" | "failed";
    descriptor?: FileDescriptor;
    percentage?: number;
    message?: string;
    abort?: AbortController;
    /** An object URL for a file picked in this page, revoked when the row goes. */
    objectUrl?: string;
    /** The file as this page sent it, kept so an edit starts from the reader's own bytes. */
    file?: File;
}

let nextRowId = 0;

/**
 * Whether a row is an image, and where to draw it from. The descriptor's `mime` alone decides: a
 * previewable() flag beside it would be a second source of truth for a fact the disk already
 * knows.
 *
 * A file picked on this page previews from its own bytes, so the thumbnail appears before the
 * upload finishes. A file the record held previews from its descriptor's URL, so no request asks
 * the server what it already said.
 */
function isImage(row: Row): boolean {
    return row.descriptor?.mime?.startsWith("image/") === true || row.objectUrl !== undefined;
}

function thumbnailFor(row: Row): string | undefined {
    if (!isImage(row)) {
        return undefined;
    }

    return row.objectUrl ?? safeFileUrl(row.descriptor?.url);
}

/** Where a link or a download for the row points: its descriptor's URL, or its own bytes while it is only in this page. */
function linkFor(row: Row): string | undefined {
    return row.descriptor?.url !== undefined ? safeFileUrl(row.descriptor.url) : row.objectUrl;
}

function mimeOf(row: Row): string | undefined {
    return row.descriptor?.mime ?? row.file?.type;
}

const canOpen = (row: Row): boolean =>
    props.openable === true && row.state === "settled" && linkFor(row) !== undefined && !isActiveContent(mimeOf(row));

const canDownload = (row: Row): boolean => props.downloadable === true && row.state === "settled" && linkFor(row) !== undefined;

const showsThumbnail = (row: Row): boolean => props.previewable && thumbnailFor(row) !== undefined;

function releaseObjectUrl(row: Row): void {
    if (row.objectUrl !== undefined) {
        URL.revokeObjectURL(row.objectUrl);
        row.objectUrl = undefined;
    }
}

// The wire's descriptors seed the rows: nothing here asks the server what it already said.
const rows = ref<Row[]>((props.files ?? []).map((descriptor) => ({
    id: nextRowId++,
    name: descriptor.name,
    state: "settled" as const,
    descriptor,
})));

// A reset replaces the whole value and the rows must follow it. Only a settled-versus-value
// mismatch resyncs, so an in-flight upload is never torn down by an unrelated write.
watch(
    () => model.value,
    (value) => {
        const tokens = Array.isArray(value) ? value : value === "" ? [] : [value];
        const settled = rows.value.filter((row) => row.state === "settled");

        if (settled.length === tokens.length && settled.every((row, index) => row.descriptor?.value === tokens[index])) {
            return;
        }

        rows.value = [
            ...tokens.map((token) => {
                const known = settled.find((row) => row.descriptor?.value === token);

                return known ?? { id: nextRowId++, name: token, state: "settled" as const, descriptor: { value: token, name: token } };
            }),
            ...rows.value.filter((row) => row.state !== "settled"),
        ];
    },
);

const accept = computed(() => {
    if (props.acceptedFileTypes && props.acceptedFileTypes.length > 0) {
        return props.acceptedFileTypes.join(",");
    }

    return props.image === true ? "image/*" : undefined;
});

const settledCount = computed(() => rows.value.filter((row) => row.state === "settled").length);
const heldCount = computed(() => rows.value.filter((row) => row.state !== "failed").length);

const atCapacity = computed(() => {
    if (props.multiple !== true) {
        return settledCount.value >= 1;
    }

    return props.maxFiles !== undefined && settledCount.value >= props.maxFiles;
});

function commit(tokens: string[]): void {
    model.value = props.multiple === true ? tokens : (tokens[0] ?? "");

    if (props.live === true) {
        validate();
    }
}

function commitFromRows(): void {
    commit(
        rows.value
            .filter((row) => row.state === "settled")
            .map((row) => row.descriptor?.value ?? "")
            .filter((token) => token !== ""),
    );
}

/** An accepted entry is an exact type or a family such as image/*. */
function matchesType(accepted: string[], type: string): boolean {
    return accepted.some((entry) => entry === type || (entry.endsWith("/*") && type.startsWith(entry.slice(0, -1))));
}

function humanSize(kilobytes: number): string {
    return kilobytes >= 1024 ? `${Math.round((kilobytes / 1024) * 10) / 10} MB` : `${kilobytes} KB`;
}

/**
 * The pre-flight refusal, an affordance rather than the enforcement: the app's endpoint validates
 * the same constraints before storing a byte, and this only spares the reader a round trip that
 * would fail.
 */
function refuse(file: File): string | undefined {
    if (props.maxSize !== undefined && file.size > props.maxSize * 1024) {
        return tr("too_large", { max: humanSize(props.maxSize) });
    }

    if (props.minSize !== undefined && file.size < props.minSize * 1024) {
        return tr("wrong_type");
    }

    const accepted = props.acceptedFileTypes;

    if (accepted && accepted.length > 0 && !matchesType(accepted, file.type)) {
        return tr("wrong_type");
    }

    if (props.image === true && !file.type.startsWith("image/")) {
        return tr("wrong_type");
    }

    return undefined;
}

const ratios = computed(() => (props.imageAspectRatio ?? []).map(ratioOf).filter((ratio): ratio is number => ratio !== undefined));

/** v5 compares to one hundredth, so a 1920 by 1080 file is 16:9. */
const RATIO_TOLERANCE = 0.01;

async function mismatchesRatio(file: File): Promise<boolean> {
    if (ratios.value.length === 0 || !file.type.startsWith("image/")) {
        return false;
    }

    const actual = await imageRatio(file);

    return actual !== undefined && !ratios.value.some((ratio) => Math.abs(actual - ratio) <= RATIO_TOLERANCE);
}

const cropRatio = computed(() => (props.automaticallyCropImagesToAspectRatio === true ? ratios.value[0] : undefined));

const form = inject(orielFormKey, undefined);

/**
 * At most maxParallelUploads run at once; the rest wait their turn as rows already drawn as
 * uploading, so the reader sees every file they chose.
 */
let running = 0;
const waiting: Array<() => void> = [];

function schedule(task: () => Promise<void>): Promise<void> {
    return new Promise((resolve) => {
        const start = (): void => {
            running++;
            void task().finally(() => {
                running--;
                waiting.shift()?.();
                resolve();
            });
        };

        if (props.maxParallelUploads !== undefined && running >= props.maxParallelUploads) {
            waiting.push(start);

            return;
        }

        start();
    });
}

/**
 * Where a new row lands. A single field holds one, so it replaces. A multiple one puts new files
 * first, as v5's FilePond does, unless appendFiles() sends them to the end.
 */
function insertRow(pending: Row, at?: number, always = false): Row[] {
    if (props.multiple !== true && !always) {
        return rows.value;
    }

    const next = [...rows.value];

    next.splice(at ?? (props.appendFiles === true ? next.length : 0), 0, pending);
    rows.value = next;

    return [];
}

interface Placement {
    at?: number;
    // An edit: the new row goes beside the original, which stays until the new one settles.
    keepOriginal?: boolean;
}

async function upload(file: File, placement: Placement = {}): Promise<number | undefined> {
    const url = props.uploadUrl;

    if (url === undefined || props.disabled === true) {
        return undefined;
    }

    const refusal = refuse(file);

    if (refusal !== undefined) {
        rows.value = [...rows.value, { id: nextRowId++, name: file.name, state: "failed", message: refusal }];

        return undefined;
    }

    const abort = new AbortController();
    const id = nextRowId++;
    const pending: Row = {
        id,
        name: file.name,
        state: "uploading",
        percentage: 0,
        abort,
        // Raw: the editor needs the File itself, and a reactive wrapper is not one.
        file: markRaw(file),
        objectUrl: file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined,
    };
    const replaced = props.multiple === true || placement.keepOriginal === true ? insertRow(pending, placement.at, placement.keepOriginal) : rows.value;

    if (props.multiple !== true && placement.keepOriginal !== true) {
        rows.value = [pending];
    }

    replaced.forEach(releaseObjectUrl);

    const release = form?.trackWork?.();

    await schedule(() => send(file, url, id, abort));
    release?.();

    return id;
}

async function send(file: File, url: string, id: number, abort: AbortController): Promise<void> {
    if (abort.signal.aborted) {
        return;
    }

    // From here the row is reached through rows.value by id: a ref deep-reactifies its contents,
    // so writing to the raw literal above updates nothing the template reads, and an identity
    // comparison against the proxy is always false.
    const rowById = (): Row | undefined => rows.value.find((entry) => entry.id === id);

    const body = new FormData();
    body.append("file", file);
    body.append("field", props.name ?? "");

    const result = await sendForm(url, body, {
        signal: abort.signal,
        onProgress: (progress: UploadProgress) => {
            const live = rowById();

            if (live !== undefined) {
                live.percentage = progress.percentage ?? 0;
            }
        },
    });

    // The reader cancelled or removed the row while it was in flight, so there is nothing to
    // settle.
    const row = rowById();

    if (row === undefined) {
        return;
    }

    if (result.ok) {
        const descriptor = result.data as FileDescriptor | null;

        if (descriptor && typeof descriptor.value === "string") {
            row.state = "settled";
            row.descriptor = descriptor;
            row.name = descriptor.name ?? file.name;
            row.abort = undefined;
            commitFromRows();

            return;
        }
    }

    row.state = "failed";
    row.abort = undefined;

    if (result.ok) {
        row.message = tr("failed");

        return;
    }

    // A rejected upload is not a form validation error, so it never touches the error bag: it
    // belongs to this file and says so beside it. Everything else speaks the shared failure
    // language, so a 419 reads as an expired session rather than a bad file.
    const failure = result.failure;

    row.message = failure.kind === "validation" ? validationMessage(failure.body) ?? tr("failed") : tr("failed");

    const shared = messageFor(failure, failureMessages);

    if (shared !== undefined) {
        toast.error(shared);
    }
}

/** Laravel's {message, errors} body, read defensively because it is remote data. */
function validationMessage(body: unknown): string | undefined {
    if (typeof body !== "object" || body === null) {
        return undefined;
    }

    const message = (body as { message?: unknown }).message;

    return typeof message === "string" && message !== "" ? message : undefined;
}

function transformOptions() {
    return {
        cropRatio: cropRatio.value,
        resizeMode: props.automaticallyResizeImagesMode,
        width: props.automaticallyResizeImagesToWidth,
        height: props.automaticallyResizeImagesToHeight,
        upscale: props.automaticallyUpscaleImagesWhenResizing,
        orient: props.orientImagesFromExif,
    };
}

/**
 * One chosen file on its way to the endpoint: refused early where the field can tell, held for the
 * editor when the field asked for a ratio it does not have, otherwise cropped and resized as asked
 * and uploaded. The endpoint validates what arrives either way (ADR-0127 T1).
 */
async function prepare(file: File, placement: Placement = {}): Promise<number | undefined> {
    const edited = placement.keepOriginal === true;

    if (refuse(file) === undefined && (await mismatchesRatio(file))) {
        if (!edited && props.automaticallyOpenImageEditorForAspectRatio === true && svgGate(file.type) === "open") {
            editing.value = { source: file, name: file.name, sourceType: file.type, pending: file };

            return undefined;
        }

        if (cropRatio.value === undefined) {
            rows.value = [...rows.value, { id: nextRowId++, name: file.name, state: "failed", message: tr("wrong_ratio") }];

            return undefined;
        }
    }

    return upload(await transformImage(file, transformOptions()), placement);
}

function accepted(list: FileList | File[] | null): Promise<unknown> {
    if (list === null) {
        return Promise.resolve();
    }

    // The work starts at the pick, not at the request: a file is cropped and measured first, and a
    // save pressed meanwhile must still wait for it.
    const release = form?.trackWork?.();

    const incoming = [...list];
    const room = props.multiple === true && props.maxFiles !== undefined
        ? props.maxFiles - heldCount.value
        : incoming.length;

    if (room < incoming.length && props.maxFiles !== undefined) {
        rows.value = [...rows.value, {
            id: nextRowId++,
            name: incoming[incoming.length - 1]?.name ?? "",
            state: "failed",
            message: tr("too_many", { max: String(props.maxFiles) }),
        }];
    }

    return Promise.all(incoming.slice(0, Math.max(0, room)).map((file) => prepare(file))).finally(() => release?.());
}

function onPick(event: Event): void {
    const input = event.target as HTMLInputElement;

    // Clearing lets the same file be chosen twice in a row, which is otherwise inert because the
    // input's value has not changed. It waits for the upload to settle, since clearing detaches
    // the File from the input and a request still reading that blob has no defined behaviour.
    void accepted(input.files).finally(() => {
        input.value = "";
    });
}

function remove(row: Row): void {
    // Removing drops the token from form state but does not delete the stored file: an unclaimed
    // temporary is the prune command's to sweep, and a retained one belongs to the record until
    // the submit says otherwise.
    row.abort?.abort();
    releaseObjectUrl(row);
    rows.value = rows.value.filter((entry) => entry !== row);
    commitFromRows();
}

/** A settled file may be removed unless deletable(false); a file still uploading may always be cancelled. */
const canRemove = (row: Row): boolean => row.state !== "settled" || props.deletable;

// An object URL pins its blob until revoked, so the row revokes its own.
onBeforeUnmount(() => {
    rows.value.forEach(releaseObjectUrl);
});

const dragging = ref(false);

function onDrop(event: DragEvent): void {
    dragging.value = false;

    if (props.disabled === true) {
        return;
    }

    // A dropped file is not attached to the input, so there is nothing to clear or wait for.
    void accepted(event.dataTransfer?.files ?? null);
}

/** A pasted image is a chosen file, when focus is somewhere inside this field. */
function onPaste(event: ClipboardEvent): void {
    if (props.pasteable === false || props.disabled === true || atCapacity.value) {
        return;
    }

    const files = [...(event.clipboardData?.files ?? [])];

    if (files.length === 0) {
        return;
    }

    event.preventDefault();
    void accepted(files);
}

// Reordering. Move up and down are the keyboard and single pointer path; the drag handle is the
// accelerator. Sortable moves DOM nodes, so each drop is reverted and the order written to state,
// which Vue then re-renders: the rows stay the source of truth, as the table's column drag does.
function move(row: Row, direction: -1 | 1): void {
    const index = rows.value.indexOf(row);
    const target = index + direction;

    if (index === -1 || target < 0 || target >= rows.value.length) {
        return;
    }

    const next = [...rows.value];

    next.splice(index, 1);
    next.splice(target, 0, row);
    rows.value = next;
    commitFromRows();
}

const listRef = ref<HTMLElement | null>(null);
let dragOrigin: { item: HTMLElement; next: Node | null } | null = null;

useSortable(listRef, [], {
    watchElement: true,
    handle: "[data-oriel-file-handle]",
    draggable: "li[data-state='settled']",
    animation: 150,
    disabled: !(props.reorderable === true && props.multiple === true) || props.disabled === true,
    onStart: (event) => {
        dragOrigin = { item: event.item, next: event.item.nextSibling };
    },
    onUpdate: (event) => {
        const sequence = Array.from(event.from.querySelectorAll<HTMLElement>("li[data-row-id]")).map((item) => Number(item.dataset.rowId));

        if (dragOrigin !== null) {
            event.from.insertBefore(dragOrigin.item, dragOrigin.next);
            dragOrigin = null;
        }

        rows.value = sequence.map((id) => rows.value.find((row) => row.id === id)).filter((row): row is Row => row !== undefined);
        commitFromRows();
    },
});

// The image editor. Its output is a new File that goes through prepare()'s upload step like any
// other, so the endpoint validates it again, and the row it replaces is dropped from state.
interface Editing {
    source: Blob | string;
    name: string;
    sourceType?: string;
    row?: Row;
    pending?: File;
}

const editing = ref<Editing | null>(null);

const editorOpen = computed({
    get: () => editing.value !== null,
    set: (open: boolean) => {
        if (!open) {
            editing.value = null;
        }
    },
});

const editorOptions = computed<ImageEditorOptions>(() => ({
    viewportWidth: props.imageEditorViewportWidth,
    viewportHeight: props.imageEditorViewportHeight,
    mode: props.imageEditorMode,
    emptyFillColor: props.imageEditorEmptyFillColor,
    circle: props.circleCropper === true,
    aspectRatios: props.imageEditorAspectRatioOptions,
    fixedRatio: editing.value?.pending !== undefined ? ratios.value[0] : undefined,
    manualInputs: props.imageEditor === true,
    resizeWidth: props.automaticallyResizeImagesToWidth,
    resizeHeight: props.automaticallyResizeImagesToHeight,
}));

const editorNotice = ref<{ id: number; message: string } | null>(null);

function svgGate(type: string | undefined): "open" | "disabled" | "declined" {
    if (type !== "image/svg+xml") {
        return "open";
    }

    if (props.editableSvgs === false) {
        return "disabled";
    }

    return props.confirmSvgEditing === true && !window.confirm(tr("editor_svg_confirm")) ? "declined" : "open";
}

function edit(row: Row): void {
    if (props.disabled === true || row.state !== "settled") {
        return;
    }

    const type = mimeOf(row);

    const gate = svgGate(type);

    if (gate === "disabled") {
        editorNotice.value = { id: row.id, message: tr("editor_svg_disabled") };

        return;
    }

    if (gate === "declined") {
        return;
    }

    const source = row.file ?? linkFor(row);

    if (source === undefined) {
        editorNotice.value = { id: row.id, message: tr("editor_failed") };

        return;
    }

    editorNotice.value = null;
    editing.value = { source, name: row.name, sourceType: type, row };
}

async function onEdited(file: File): Promise<void> {
    const current = editing.value;

    editing.value = null;

    if (current === null) {
        return;
    }

    if (current.row === undefined) {
        await upload(file);

        return;
    }

    const original = current.row;
    const at = rows.value.findIndex((row) => row.id === original.id);
    const release = form?.trackWork?.();
    const id = await prepare(file, { at: at === -1 ? undefined : at, keepOriginal: true });

    release?.();

    // The edited file replaces the original only once the endpoint has accepted it.
    if (id !== undefined && rows.value.find((row) => row.id === id)?.state === "settled") {
        const live = rows.value.find((row) => row.id === original.id);

        if (live !== undefined) {
            remove(live);
        }
    }
}

function onEditorFailed(): void {
    const current = editing.value;

    editing.value = null;

    if (current?.row !== undefined) {
        editorNotice.value = { id: current.row.id, message: tr("editor_failed") };
    }
}

const canEdit = (row: Row): boolean => props.imageEditor === true && row.state === "settled" && isImage(row) && props.disabled !== true;

const reorderable = computed(() => props.reorderable === true && props.multiple === true && props.disabled !== true);

// Layout. The panel's vocabulary is v5's, its drawing is Oriel's.
const layout = computed(() => props.panelLayout ?? "compact");
const isCircle = computed(() => layout.value.includes("circle"));
const isGrid = computed(() => layout.value === "grid");
const isIntegrated = computed(() => layout.value === "integrated");
const previewHeight = computed(() => safeLength(props.imagePreviewHeight));
const panelRatio = computed(() => ratioOf(props.panelAspectRatio));
const tileRatio = computed(() => (typeof props.itemPanelAspectRatio === "number" && props.itemPanelAspectRatio > 0 ? props.itemPanelAspectRatio : isGrid.value ? 1 : undefined));
</script>

<template>
    <OrielFieldFrame
        :label="label"
        :hidden-label="hiddenLabel"
        :inline-label="inlineLabel"
        :required="required"
        :helper-text="helperText"
        :hint="hint"
        :hint-icon="hintIcon"
        :hint-icon-tooltip="hintIconTooltip"
        :hint-color="hintColor"
        :extra-field-wrapper-attributes="extraFieldWrapperAttributes"
        :error="displayErrors?.[0]"
        :errors="displayErrors"
        :control-id="inputId"
        :slots="node?.slots"
    >
        <!--
          The real input sits inside the decorated drop-zone <label>, so its implicit name would
          be the zone's "Choose a file / or drop it here" copy. `aria-labelledby` against the
          frame's label overrides both that and the `for`-linked FieldLabel.
        -->
        <template #control="{ describedBy, labelledBy }">
            <!--
              The panel: a drop zone and a list, drawn as the layout says. The default is the
              layout this field always had; integrated, grid and circle are v5's other shapes.
            -->
            <div
                class="flex flex-col"
                :class="isIntegrated ? 'border-input rounded-md border' : 'gap-2'"
                :data-panel-layout="layout"
                data-slot="oriel-file-panel"
                @paste="onPaste"
            >
                <!--
                  The drop zone is a decorated label around a real file input, never hidden from
                  assistive technology or the tab order: drag and drop is the accelerator, and the
                  keyboard path is the control.
                -->
                <!--
                  Hidden rather than dimmed once the field is full: a full single-file field would
                  otherwise show a live-looking "Choose a file" panel that does nothing. Removing the
                  file brings it back.
                -->
                <label
                    v-if="!atCapacity"
                    :for="inputId"
                    class="hover:bg-accent/40 flex cursor-pointer flex-col items-center justify-center gap-1 text-sm transition-colors"
                    :class="[
                        isCircle ? 'border-input mx-auto size-32 rounded-full border border-dashed p-4 text-center' : isIntegrated ? 'border-input rounded-t-md border-b border-dashed px-4 py-6' : 'border-input rounded-md border border-dashed px-4 py-6',
                        dragging ? 'border-primary bg-accent/60' : '',
                        disabled ? 'pointer-events-none opacity-60' : '',
                    ]"
                    :style="panelRatio !== undefined && !isCircle ? { aspectRatio: String(panelRatio) } : undefined"
                    data-slot="oriel-file-drop"
                    @dragover.prevent="dragging = true"
                    @dragleave.prevent="dragging = false"
                    @drop.prevent="onDrop"
                >
                    <span class="font-medium">{{ placeholder ?? tr("browse") }}</span>
                    <span v-if="placeholder === undefined && !isCircle" class="text-muted-foreground">{{ tr("drop") }}</span>
                    <input
                        :id="inputId"
                        type="file"
                        class="sr-only"
                        :name="name"
                        :accept="accept"
                        :multiple="multiple === true"
                        :disabled="disabled === true"
                        :aria-labelledby="labelledBy"
                        :aria-invalid="displayErrors ? true : undefined"
                        :aria-describedby="describedBy"
                        v-bind="extraInputAttributes"
                        @change="onPick"
                    >
                </label>

                <ul
                    v-if="rows.length > 0"
                    ref="listRef"
                    :class="[
                        isGrid ? 'grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4' : isCircle ? 'flex flex-col items-center gap-2' : isIntegrated ? 'divide-border flex flex-col divide-y' : 'flex flex-col gap-2',
                    ]"
                    data-slot="oriel-file-list"
                >
                    <li
                        v-for="row in rows"
                        :key="row.id"
                        :data-row-id="row.id"
                        class="text-sm"
                        :class="[
                            isGrid ? 'border-input flex min-w-0 flex-col gap-2 rounded-md border p-2' : isCircle ? 'flex max-w-full flex-col items-center gap-2' : isIntegrated ? 'flex items-center gap-3 px-3 py-2' : 'border-input flex items-center gap-3 rounded-md border px-3 py-2',
                        ]"
                        :data-state="row.state"
                    >
                        <!--
                          Decorative: the filename beside it is the row's accessible name, so an alt
                          repeating it would announce the file twice.
                        -->
                        <img
                            v-if="showsThumbnail(row)"
                            :src="thumbnailFor(row)"
                            alt=""
                            :class="isCircle ? 'border-input size-32 shrink-0 rounded-full border object-cover' : isGrid ? 'border-input w-full rounded border object-cover' : previewHeight !== undefined ? 'border-input w-auto max-w-40 shrink-0 rounded border object-cover' : 'border-input size-9 shrink-0 rounded border object-cover'"
                            :style="isGrid && tileRatio !== undefined ? { aspectRatio: String(tileRatio) } : !isCircle && !isGrid && previewHeight !== undefined ? { height: previewHeight } : undefined"
                            data-slot="oriel-file-thumbnail"
                        >

                        <span class="min-w-0 max-w-full truncate" :class="isGrid || isCircle ? '' : 'flex-1'">
                            <a
                                v-if="canOpen(row)"
                                :href="linkFor(row)"
                                class="underline underline-offset-4"
                                target="_blank"
                                rel="noopener noreferrer"
                                :aria-label="tr('open', { name: row.name })"
                                data-slot="oriel-file-open"
                            >{{ row.name }}</a>
                            <template v-else>{{ row.name }}</template>
                            <span v-if="row.state === 'failed'" class="text-destructive block text-xs">{{ row.message }}</span>
                            <span v-if="editorNotice?.id === row.id" class="text-destructive block text-xs" role="status">{{ editorNotice.message }}</span>
                        </span>

                        <span v-if="row.state === 'uploading'" class="flex items-center gap-2">
                            <progress
                                class="h-1 w-24"
                                :value="row.percentage ?? 0"
                                max="100"
                                :aria-label="tr('uploading', { name: row.name })"
                            />
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                :aria-label="tr('cancel', { name: row.name })"
                                @click="remove(row)"
                            >
                                <X class="size-4" aria-hidden="true" />
                            </Button>
                        </span>

                        <span
                            v-else
                            class="flex items-center gap-1"
                            :class="isGrid || isCircle ? 'max-w-full flex-wrap justify-center' : 'shrink-0'"
                            data-slot="oriel-file-actions"
                        >
                            <span
                                v-if="reorderable && row.state === 'settled'"
                                class="text-muted-foreground cursor-grab"
                                aria-hidden="true"
                                data-oriel-file-handle
                            >
                                <GripVertical class="size-4" />
                            </span>
                            <Button
                                v-if="reorderable && row.state === 'settled'"
                                type="button"
                                variant="ghost"
                                size="sm"
                                :disabled="rows.indexOf(row) === 0"
                                :aria-label="tr('move_up', { name: row.name })"
                                data-slot="oriel-file-move-up"
                                @click="move(row, -1)"
                            >
                                <ArrowUp class="size-4" />
                            </Button>
                            <Button
                                v-if="reorderable && row.state === 'settled'"
                                type="button"
                                variant="ghost"
                                size="sm"
                                :disabled="rows.indexOf(row) === rows.length - 1"
                                :aria-label="tr('move_down', { name: row.name })"
                                data-slot="oriel-file-move-down"
                                @click="move(row, 1)"
                            >
                                <ArrowDown class="size-4" />
                            </Button>
                            <a
                                v-if="canOpen(row) && (isGrid || isCircle)"
                                :href="linkFor(row)"
                                target="_blank"
                                rel="noopener noreferrer"
                                class="text-foreground hover:bg-muted inline-flex size-8 items-center justify-center rounded-md"
                                :aria-label="tr('open', { name: row.name })"
                            >
                                <ExternalLink class="size-4" />
                            </a>
                            <a
                                v-if="canDownload(row)"
                                :href="linkFor(row)"
                                :download="safeDownloadName(row.name)"
                                rel="noopener noreferrer"
                                class="text-foreground hover:bg-muted inline-flex size-8 items-center justify-center rounded-md"
                                :aria-label="tr('download', { name: row.name })"
                                data-slot="oriel-file-download"
                            >
                                <Download class="size-4" />
                            </a>
                            <Button
                                v-if="canEdit(row)"
                                type="button"
                                variant="ghost"
                                size="sm"
                                :aria-label="tr('edit', { name: row.name })"
                                data-slot="oriel-file-edit"
                                @click="edit(row)"
                            >
                                <Pencil class="size-4" />
                            </Button>
                            <Button
                                v-if="canRemove(row)"
                                type="button"
                                variant="ghost"
                                size="sm"
                                :disabled="disabled === true"
                                :aria-label="tr('remove', { name: row.name })"
                                @click="remove(row)"
                            >
                                <X class="size-4" aria-hidden="true" />
                            </Button>
                        </span>
                    </li>
                </ul>
            </div>

            <OrielImageEditor
                v-if="editing !== null"
                v-model:open="editorOpen"
                :source="editing.source"
                :source-type="editing.sourceType"
                :name="editing.name"
                :options="editorOptions"
                :translations="props.translations ?? {}"
                @save="onEdited"
                @failed="onEditorFailed"
            />
        </template>
    </OrielFieldFrame>
</template>
