<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useId, watch } from "vue";
import { toast } from "vue-sonner";
import type { OrielFieldProps } from "@/lib/fieldProps";
import OrielFieldFrame from "@/components/fields/OrielFieldFrame.vue";
import { Button } from "@/components/ui/button";
import { messageFor, orielErrorMessages } from "@/composables/orielErrors";
import { useOrielField } from "@/composables/orielForm";
import { sendForm, type UploadProgress } from "@/lib/nonVisit";
import type { OrielNode } from "@/protocol";

/**
 * A file upload field (ADR-0042).
 *
 * The field's VALUE is a signed token string, never bytes, so the enclosing
 * form's submit stays exactly the JSON POST it has always been. This component
 * owns the one part that is not JSON: a multipart POST to the app-owned endpoint
 * the wire names, sent through the non-visit seam so it inherits the credentials,
 * the XSRF header, and the ADR-0035 Part B failure classification every other
 * Oriel request already has.
 *
 * The stored-value guarantee (U4a): a file the record already holds arrives in
 * the `files` prop as a descriptor, so an edit form renders its filename with
 * ZERO fetches. The same descriptor shape comes back from the upload endpoint,
 * so a just-uploaded file and a stored one render through one path.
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
}

defineOptions({ orielReceivesNode: true });

const props = defineProps<OrielFieldProps & {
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
    node?: OrielNode;}>();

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
    };

    const template = props.translations?.[key] ?? fallback[key];

    return Object.entries(replacements).reduce(
        (message, [token, replacement]) => message.replaceAll(`:${token}`, replacement),
        template,
    );
}

/**
 * A row the reader can see. `settled` rows are what the form state holds; a
 * `uploading` or `failed` row exists only here, because a file that never
 * reached the server has no token to submit.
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
}

let nextRowId = 0;

/**
 * Whether a row is an image, and where to draw it from. The decision is the
 * descriptor's `mime` and nothing else: a previewable() flag beside it would be
 * a second source of truth for one fact the disk already knows, and the two
 * would drift the first time an author set one and not the other.
 *
 * A file picked in this page previews from its own bytes, so the thumbnail is up
 * before the upload finishes and the network is never asked. A file the record
 * already held previews from the URL its descriptor arrived with, which is the
 * zero-fetch stored-value guarantee holding: no request asks the server what it
 * has already said.
 */
function isImage(row: Row): boolean {
    return row.descriptor?.mime?.startsWith("image/") === true || row.objectUrl !== undefined;
}

function thumbnailFor(row: Row): string | undefined {
    if (!isImage(row)) {
        return undefined;
    }

    return row.objectUrl ?? row.descriptor?.url;
}

function releaseObjectUrl(row: Row): void {
    if (row.objectUrl !== undefined) {
        URL.revokeObjectURL(row.objectUrl);
        row.objectUrl = undefined;
    }
}

// The wire's descriptors seed the rows, which is the whole of the zero-fetch
// stored-value render: nothing here asks the server what it already told us.
const rows = ref<Row[]>((props.files ?? []).map((descriptor) => ({
    id: nextRowId++,
    name: descriptor.name,
    state: "settled" as const,
    descriptor,
})));

// A reset (ADR-0005 resetOnSuccess) replaces the whole value, and the rows have
// to follow it back. Only a settled/value mismatch resyncs, so an in-flight
// upload is never torn down by an unrelated write to form state.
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

function humanSize(kilobytes: number): string {
    return kilobytes >= 1024 ? `${Math.round((kilobytes / 1024) * 10) / 10} MB` : `${kilobytes} KB`;
}

/**
 * The pre-flight refusal. It is an affordance, not the enforcement: the app's
 * endpoint validates the same constraints for real before it stores a byte, and
 * this only spares the reader a round trip that was always going to fail.
 */
function refuse(file: File): string | undefined {
    if (props.maxSize !== undefined && file.size > props.maxSize * 1024) {
        return tr("too_large", { max: humanSize(props.maxSize) });
    }

    if (props.minSize !== undefined && file.size < props.minSize * 1024) {
        return tr("wrong_type");
    }

    const accepted = props.acceptedFileTypes;

    if (accepted && accepted.length > 0 && !accepted.includes(file.type)) {
        return tr("wrong_type");
    }

    if (props.image === true && !file.type.startsWith("image/")) {
        return tr("wrong_type");
    }

    return undefined;
}

async function upload(file: File): Promise<void> {
    const url = props.uploadUrl;

    if (url === undefined || props.disabled === true) {
        return;
    }

    const refusal = refuse(file);

    if (refusal !== undefined) {
        rows.value = [...rows.value, { id: nextRowId++, name: file.name, state: "failed", message: refusal }];

        return;
    }

    const abort = new AbortController();
    const id = nextRowId++;
    const pending: Row = {
        id,
        name: file.name,
        state: "uploading",
        percentage: 0,
        abort,
        objectUrl: file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined,
    };
    const replaced = props.multiple === true ? [] : rows.value;
    rows.value = props.multiple === true ? [...rows.value, pending] : [pending];
    replaced.forEach(releaseObjectUrl);

    // Everything past this point reaches the row THROUGH rows.value by id. The
    // object literal above is not the object the ref holds: a ref deep-reactifies
    // its contents, so writing to the raw literal updates nothing the template
    // reads, and comparing it by identity against a proxy is always false.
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

    // The reader cancelled or removed the row while it was in flight, so there
    // is nothing to settle onto and nothing to say.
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

    // An upload rejected mid-form is NOT a form validation error, so it never
    // touches the error bag: it belongs to this file, and it says so beside it.
    // Everything else speaks the shared ADR-0035 Part B language, which is why a
    // 419 reads as an expired session rather than as a bad file.
    const failure = result.failure;

    row.message = failure.kind === "validation" ? validationMessage(failure.body) ?? tr("failed") : tr("failed");

    const shared = messageFor(failure, failureMessages);

    if (shared !== undefined) {
        toast.error(shared);
    }
}

/** Laravel's own {message, errors} body, read defensively because it is remote data. */
function validationMessage(body: unknown): string | undefined {
    if (typeof body !== "object" || body === null) {
        return undefined;
    }

    const message = (body as { message?: unknown }).message;

    return typeof message === "string" && message !== "" ? message : undefined;
}

function accepted(list: FileList | null): Promise<unknown> {
    if (list === null) {
        return Promise.resolve();
    }

    const incoming = [...list];
    const room = props.multiple === true && props.maxFiles !== undefined
        ? props.maxFiles - settledCount.value
        : incoming.length;

    if (room < incoming.length && props.maxFiles !== undefined) {
        rows.value = [...rows.value, {
            id: nextRowId++,
            name: incoming[incoming.length - 1]?.name ?? "",
            state: "failed",
            message: tr("too_many", { max: String(props.maxFiles) }),
        }];
    }

    return Promise.all(incoming.slice(0, Math.max(0, room)).map((file) => upload(file)));
}

function onPick(event: Event): void {
    const input = event.target as HTMLInputElement;

    // Clearing lets the same file be chosen twice in a row, which is otherwise
    // silently inert because the input's value has not changed. It waits for the
    // upload to settle because clearing detaches the File from the input, and a
    // request still reading that blob has no defined behaviour to rely on.
    void accepted(input.files).finally(() => {
        input.value = "";
    });
}

function remove(row: Row): void {
    // Removing drops the token from form state. It does NOT delete the stored
    // file: an unclaimed temporary is the prune command's to sweep, and a
    // retained one still belongs to the record until the submit says otherwise.
    row.abort?.abort();
    releaseObjectUrl(row);
    rows.value = rows.value.filter((entry) => entry !== row);
    commitFromRows();
}

// An object URL pins its blob until it is revoked, so a form left and returned to
// would leak one per file previewed. The row owns it and hands it back.
onBeforeUnmount(() => {
    rows.value.forEach(releaseObjectUrl);
});

const dragging = ref(false);

function onDrop(event: DragEvent): void {
    dragging.value = false;

    if (props.disabled === true) {
        return;
    }

    // A dropped file is not attached to the input, so there is nothing to clear
    // and nothing to wait for.
    void accepted(event.dataTransfer?.files ?? null);
}
</script>

<template>
    <OrielFieldFrame
        :label="label"
        :hidden-label="hiddenLabel"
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
            The real input sits INSIDE the decorated drop-zone <label>, so its
            implicit name would be that zone's own "Choose a file / or drop it
            here" copy. `aria-labelledby` against the frame's label overrides
            both that and the `for`-linked FieldLabel, which is exactly what this
            adapter did before the frame existed; the frame hands the id out as
            `labelledBy` so the override still has something to point at.
        -->
        <template #control="{ describedBy, labelledBy }">
            <!--
                The drop zone is a decorated LABEL around a real file input. The input
                is never hidden from assistive technology or from the tab order: drag
                and drop is the accelerator, and the keyboard path is the control.
            -->
            <!--
                Hidden rather than dimmed once the field is full. A single-file field
                at capacity was rendering a live-looking "Choose a file" panel that
                did nothing, which is the inert control the project doctrine says to
                omit rather than reproduce. Removing the file brings it back.
            -->
            <label
                v-if="!atCapacity"
                :for="inputId"
                class="border-input hover:bg-accent/40 flex cursor-pointer flex-col items-center justify-center gap-1 rounded-md border border-dashed px-4 py-6 text-sm transition-colors"
                :class="[
                    dragging ? 'border-primary bg-accent/60' : '',
                    disabled ? 'pointer-events-none opacity-60' : '',
                ]"
                data-slot="oriel-file-drop"
                @dragover.prevent="dragging = true"
                @dragleave.prevent="dragging = false"
                @drop.prevent="onDrop"
            >
                <span class="font-medium">{{ tr("browse") }}</span>
                <span class="text-muted-foreground">{{ tr("drop") }}</span>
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
                    @change="onPick"
                >
            </label>

            <ul v-if="rows.length > 0" class="flex flex-col gap-2" data-slot="oriel-file-list">
                <li
                    v-for="row in rows"
                    :key="row.id"
                    class="border-input flex items-center gap-3 rounded-md border px-3 py-2 text-sm"
                    :data-state="row.state"
                >
                    <!--
                        Decorative by construction: the filename beside it is already
                        the row's accessible name, so an alt repeating it would make a
                        screen reader say the same file twice.
                    -->
                    <img
                        v-if="thumbnailFor(row)"
                        :src="thumbnailFor(row)"
                        alt=""
                        class="border-input size-9 shrink-0 rounded border object-cover"
                        data-slot="oriel-file-thumbnail"
                    >

                    <span class="min-w-0 flex-1 truncate">
                        <a
                            v-if="row.state === 'settled' && row.descriptor?.url"
                            :href="row.descriptor.url"
                            class="underline underline-offset-4"
                            target="_blank"
                            rel="noopener"
                        >{{ row.name }}</a>
                        <template v-else>{{ row.name }}</template>
                        <span v-if="row.state === 'failed'" class="text-destructive block text-xs">{{ row.message }}</span>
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
                            ×
                        </Button>
                    </span>

                    <Button
                        v-else
                        type="button"
                        variant="ghost"
                        size="sm"
                        :disabled="disabled === true"
                        :aria-label="tr('remove', { name: row.name })"
                        @click="remove(row)"
                    >
                        ×
                    </Button>
                </li>
            </ul>
        </template>
    </OrielFieldFrame>
</template>
