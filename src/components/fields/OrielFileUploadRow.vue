<script lang="ts">
import { safeFileUrl } from "@/lib/fileBelts";

export interface FileDescriptor {
    value: string;
    name: string;
    size?: number;
    mime?: string;
    url?: string;
}

/**
 * A row the reader can see. `settled` rows are what the form state holds; an `uploading` or
 * `failed` row exists only here, because a file that never reached the server has no token to
 * submit.
 */
export interface Row {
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

/**
 * Whether a row is an image, and where to draw it from. The descriptor's `mime` alone decides: a
 * previewable() flag beside it would be a second source of truth for a fact the disk already
 * knows.
 *
 * A file picked on this page previews from its own bytes, so the thumbnail appears before the
 * upload finishes. A file the record held previews from its descriptor's URL, so no request asks
 * the server what it already said.
 */
export function isImage(row: Row): boolean {
    return row.descriptor?.mime?.startsWith("image/") === true || row.objectUrl !== undefined;
}

function thumbnailFor(row: Row): string | undefined {
    if (!isImage(row)) {
        return undefined;
    }

    return row.objectUrl ?? safeFileUrl(row.descriptor?.url);
}

/**
 * Where a link or a download for the row points: its descriptor's URL, or its own bytes while
 * it is only in this page.
 */
export function linkFor(row: Row): string | undefined {
    return row.descriptor?.url !== undefined ? safeFileUrl(row.descriptor.url) : row.objectUrl;
}

export function mimeOf(row: Row): string | undefined {
    return row.descriptor?.mime ?? row.file?.type;
}
</script>

<script setup lang="ts">
import { ArrowDown, ArrowUp, Download, ExternalLink, GripVertical, Pencil, X } from "@lucide/vue";
import { Button } from "@/components/ui/button";
import { safeDownloadName } from "@/lib/editedFileName";
import { isActiveContent } from "@/lib/fileBelts";

/** One file in the upload field's list, with its thumbnail, progress and row actions. */
const props = defineProps<{
    row: Row;
    index: number;
    count: number;
    grid: boolean;
    circle: boolean;
    integrated: boolean;
    previewHeight?: string;
    tileRatio?: number;
    reorderable: boolean;
    disabled: boolean;
    openable: boolean;
    downloadable: boolean;
    previewable: boolean;
    editable: boolean;
    removable: boolean;
    notice?: string;
    tr: (key: "open" | "uploading" | "cancel" | "move_up" | "move_down" | "download" | "edit" | "remove", replacements?: Record<string, string>) => string;
}>();

const emit = defineEmits<{
    remove: [];
    move: [direction: -1 | 1];
    edit: [];
}>();

const canOpen = (row: Row): boolean =>
    props.openable === true && row.state === "settled" && linkFor(row) !== undefined && !isActiveContent(mimeOf(row));

const canDownload = (row: Row): boolean => props.downloadable === true && row.state === "settled" && linkFor(row) !== undefined;

const showsThumbnail = (row: Row): boolean => props.previewable && thumbnailFor(row) !== undefined;
</script>

<template>
    <li
        :data-row-id="row.id"
        class="text-sm"
        :class="[
            grid ? 'border-input flex min-w-0 flex-col gap-2 rounded-md border p-2' : circle ? 'flex max-w-full flex-col items-center gap-2' : integrated ? 'flex items-center gap-3 px-3 py-2' : 'border-input flex items-center gap-3 rounded-md border px-3 py-2',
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
            :class="circle ? 'border-input size-32 shrink-0 rounded-full border object-cover' : grid ? 'border-input w-full rounded border object-cover' : previewHeight !== undefined ? 'border-input w-auto max-w-40 shrink-0 rounded border object-cover' : 'border-input size-9 shrink-0 rounded border object-cover'"
            :style="grid && tileRatio !== undefined ? { aspectRatio: String(tileRatio) } : !circle && !grid && previewHeight !== undefined ? { height: previewHeight } : undefined"
            data-slot="oriel-file-thumbnail"
        >

        <span class="min-w-0 max-w-full truncate" :class="grid || circle ? '' : 'flex-1'">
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
            <span v-if="notice !== undefined" class="text-destructive block text-xs" role="status">{{ notice }}</span>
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
                @click="emit('remove')"
            >
                <X class="size-4" aria-hidden="true" />
            </Button>
        </span>

        <span
            v-else
            class="flex items-center gap-1"
            :class="grid || circle ? 'max-w-full flex-wrap justify-center' : 'shrink-0'"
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
                :disabled="index === 0"
                :aria-label="tr('move_up', { name: row.name })"
                data-slot="oriel-file-move-up"
                @click="emit('move', -1)"
            >
                <ArrowUp class="size-4" />
            </Button>
            <Button
                v-if="reorderable && row.state === 'settled'"
                type="button"
                variant="ghost"
                size="sm"
                :disabled="index === count - 1"
                :aria-label="tr('move_down', { name: row.name })"
                data-slot="oriel-file-move-down"
                @click="emit('move', 1)"
            >
                <ArrowDown class="size-4" />
            </Button>
            <a
                v-if="canOpen(row) && (grid || circle)"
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
                v-if="editable"
                type="button"
                variant="ghost"
                size="sm"
                :aria-label="tr('edit', { name: row.name })"
                data-slot="oriel-file-edit"
                @click="emit('edit')"
            >
                <Pencil class="size-4" />
            </Button>
            <Button
                v-if="removable"
                type="button"
                variant="ghost"
                size="sm"
                :disabled="disabled"
                :aria-label="tr('remove', { name: row.name })"
                @click="emit('remove')"
            >
                <X class="size-4" aria-hidden="true" />
            </Button>
        </span>
    </li>
</template>
