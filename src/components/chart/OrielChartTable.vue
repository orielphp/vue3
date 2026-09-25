<script setup lang="ts">
import { computed } from "vue";

/**
 * The chart's long description: the same numbers as a real table. Internal to OrielChart, never
 * registered or exported. Separate because the screen-reader and visible postures need the same
 * markup under different wrappers.
 */
const props = defineProps<{
    labels?: string[];
    datasets: Array<{ label?: string; data?: Array<number | null | { x: number; y: number; r?: number }> }>;
    plotsPoints: boolean;
    caption: string;
    // Server-resolved chrome, required: the parent always has it, defaults included, so an
    // optional prop would be a second place for English to live.
    chrome: Record<"data_table" | "label" | "point" | "value" | "no_data" | "series", string>;
}>();

/**
 * A label-based chart is one row per label with a cell per series; a point chart one row per
 * point, the only honest tabulation of an (x, y) pair.
 */
const tableRows = computed<Array<{ head: string; cells: string[] }>>(() => {
    if (props.plotsPoints) {
        return props.datasets.flatMap((dataset) =>
            (dataset.data ?? []).map((point, index) => ({
                head: `${dataset.label ?? ""} ${index + 1}`,
                cells: [formatPoint(point)],
            })),
        );
    }

    return (props.labels ?? []).map((label, index) => ({
        head: label,
        cells: props.datasets.map((dataset) => formatValue(dataset.data?.[index])),
    }));
});

const tableHeads = computed(() =>
    props.plotsPoints
        ? [props.chrome.value]
        : props.datasets.map((dataset, index) => dataset.label ?? props.chrome.series.replace(":number", String(index + 1))),
);

function formatValue(value: number | null | { x: number; y: number; r?: number } | undefined): string {
    if (value === null || value === undefined) {
        // A gap is null on the wire, and an empty cell would read as a zero to anyone hearing the
        // table read out.
        return props.chrome.no_data;
    }

    return typeof value === "number" ? String(value) : formatPoint(value);
}

function formatPoint(point: number | null | { x: number; y: number; r?: number } | undefined): string {
    if (point === null || point === undefined) {
        return props.chrome.no_data;
    }

    if (typeof point === "number") {
        return String(point);
    }

    return point.r === undefined ? `${point.x}, ${point.y}` : `${point.x}, ${point.y}, ${point.r}`;
}
</script>

<template>
    <!--
      No scroll container here. The visible posture wraps this in one; the screen-reader posture
      must not, because axe's scrollable-region-focusable rule fires on an `overflow-x-auto` box
      with nothing keyboard-reachable inside, and inside `sr-only` there is nothing to reach.
    -->
    <table class="w-full text-sm">
        <caption class="sr-only">{{ caption }}</caption>
        <thead>
            <tr>
                <th scope="col" class="text-muted-foreground py-1 pe-3 text-start font-medium">
                    {{ plotsPoints ? chrome.point : chrome.label }}
                </th>
                <th
                    v-for="head in tableHeads"
                    :key="head"
                    scope="col"
                    class="text-muted-foreground py-1 pe-3 text-start font-medium"
                >
                    {{ head }}
                </th>
            </tr>
        </thead>
        <tbody>
            <tr v-for="row in tableRows" :key="row.head" class="border-border border-t">
                <th scope="row" class="py-1 pe-3 text-start font-normal">{{ row.head }}</th>
                <td v-for="(cell, index) in row.cells" :key="index" class="py-1 pe-3 tabular-nums">{{ cell }}</td>
            </tr>
        </tbody>
    </table>
</template>
