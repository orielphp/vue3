<script lang="ts">
import type { GridBreakpoint } from "@/lib/richContentBelt";

export interface GridDraft {
    preset: string;
    fromBreakpoint: GridBreakpoint;
    asymmetric: boolean;
    columnCount: number;
    start: number;
    end: number;
}
</script>

<script setup lang="ts">
import { X } from "@lucide/vue";
import { ref, watch } from "vue";
import { Button } from "@/components/ui/button";
import { GRID_BREAKPOINTS, MAX_GRID_TRACKS } from "@/lib/richContentBelt";
import { BREAKPOINT_LABELS, GRID_PRESETS } from "@/lib/richToolbarData";

/**
 * The rich editor's columns panel. It works on its own copy of the six choices and hands each
 * change back to the editor, which keeps them, so a half-made choice survives closing and
 * reopening the panel, which unmounts this component.
 */
const props = defineProps<{
    draft: GridDraft;
    t: (key: string) => string;
    disabled?: boolean;
}>();

const emit = defineEmits<{
    close: [];
    insert: [options: { columns: number[]; fromBreakpoint: GridBreakpoint }];
    "update:draft": [draft: GridDraft];
}>();

// Columns: v5's preset list, breakpoint, count and the asymmetric pair.

const gridPreset = ref(props.draft.preset);
const gridFromBreakpoint = ref<GridBreakpoint>(props.draft.fromBreakpoint);
const gridAsymmetric = ref(props.draft.asymmetric);
const gridColumnCount = ref(props.draft.columnCount);
const gridStart = ref(props.draft.start);
const gridEnd = ref(props.draft.end);

// Synchronous, so the editor holds every change before anything can close the panel.
watch(
    [gridPreset, gridFromBreakpoint, gridAsymmetric, gridColumnCount, gridStart, gridEnd],
    ([preset, fromBreakpoint, asymmetric, columnCount, start, end]) => {
        emit("update:draft", { preset, fromBreakpoint, asymmetric, columnCount, start, end });
    },
    { flush: "sync" },
);

function applyGridPreset() {
    const preset = GRID_PRESETS[gridPreset.value];

    if (preset === undefined) {
        return;
    }

    gridAsymmetric.value = preset.columns === undefined;
    gridColumnCount.value = preset.columns ?? gridColumnCount.value;
    gridStart.value = preset.start ?? gridStart.value;
    gridEnd.value = preset.end ?? gridEnd.value;
}

/**
 * The two widths share the twelve tracks the stylesheet defines, so each is capped by the
 * other.
 */
function clampSpans(changed: "start" | "end") {
    const clamp = (value: number, max: number) => Math.min(Math.max(Math.trunc(value) || 1, 1), max);

    if (changed === "start") {
        gridStart.value = clamp(gridStart.value, MAX_GRID_TRACKS - 1);
        gridEnd.value = clamp(gridEnd.value, MAX_GRID_TRACKS - gridStart.value);
    } else {
        gridEnd.value = clamp(gridEnd.value, MAX_GRID_TRACKS - 1);
        gridStart.value = clamp(gridStart.value, MAX_GRID_TRACKS - gridEnd.value);
    }
}

function insertGrid() {
    const count = Math.min(Math.max(Math.trunc(gridColumnCount.value) || 2, 2), MAX_GRID_TRACKS);
    const columns = gridAsymmetric.value ? [gridStart.value, gridEnd.value] : Array.from({ length: count }, () => 1);
    const fromBreakpoint = gridFromBreakpoint.value;

    emit("insert", { columns, fromBreakpoint });
}
</script>

<template>
    <div
        role="region"
        :aria-label="t('grid')"
        data-slot="rich-grid"
        class="border border-b-0 border-input bg-background px-3 py-2"
    >
        <div class="flex items-center justify-between gap-2">
            <p class="text-sm font-medium text-foreground">{{ t("grid") }}</p>
            <Button
                type="button"
                variant="ghost"
                size="icon"
                class="size-7 text-muted-foreground hover:text-foreground"
                :aria-label="t('closePanel')"
                @click="emit('close')"
            >
                <X aria-hidden="true" />
            </Button>
        </div>
        <div class="mt-1 grid gap-3 sm:grid-cols-2">
            <label class="grid gap-1 text-sm text-foreground">
                {{ t("gridPreset") }}
                <select v-model="gridPreset" class="h-8 rounded-md border border-input bg-background px-2 text-sm" @change="applyGridPreset">
                    <option value="">{{ t("gridPresetPlaceholder") }}</option>
                    <option v-for="(preset, presetName) in GRID_PRESETS" :key="presetName" :value="presetName">{{ t(preset.key) }}</option>
                </select>
            </label>
            <label class="grid gap-1 text-sm text-foreground">
                {{ t("gridFromBreakpoint") }}
                <select v-model="gridFromBreakpoint" class="h-8 rounded-md border border-input bg-background px-2 text-sm">
                    <option v-for="breakpoint in GRID_BREAKPOINTS" :key="breakpoint" :value="breakpoint">{{ t(BREAKPOINT_LABELS[breakpoint]) }}</option>
                </select>
            </label>
            <label class="flex items-center gap-2 text-sm text-foreground sm:col-span-2">
                <input v-model="gridAsymmetric" type="checkbox" class="size-4">
                {{ t("gridAsymmetric") }}
            </label>
            <label v-if="!gridAsymmetric" class="grid gap-1 text-sm text-foreground">
                {{ t("gridColumns") }}
                <input v-model.number="gridColumnCount" type="number" min="2" :max="MAX_GRID_TRACKS" class="h-8 rounded-md border border-input bg-background px-2 text-sm">
            </label>
            <template v-else>
                <label class="grid gap-1 text-sm text-foreground">
                    {{ t("gridStartSpan") }}
                    <input v-model.number="gridStart" type="number" min="1" :max="MAX_GRID_TRACKS - 1" class="h-8 rounded-md border border-input bg-background px-2 text-sm" @change="clampSpans('start')">
                </label>
                <label class="grid gap-1 text-sm text-foreground">
                    {{ t("gridEndSpan") }}
                    <input v-model.number="gridEnd" type="number" min="1" :max="MAX_GRID_TRACKS - 1" class="h-8 rounded-md border border-input bg-background px-2 text-sm" @change="clampSpans('end')">
                </label>
            </template>
        </div>
        <div class="mt-2">
            <Button type="button" variant="outline" size="sm" :disabled="disabled" @click="insertGrid">{{ t("gridInsert") }}</Button>
        </div>
    </div>
</template>
