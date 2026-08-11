<script setup lang="ts">
import { computed, inject, onMounted, onUnmounted, ref, shallowRef, useTemplateRef, watch } from "vue";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useOrielPoll } from "@/composables/orielPoll";
import { orielRegionNameKey } from "@/composables/orielPage";
import { CHART_SERIES_COLORS, chartChromeColors, chartColorValue, loadChart, onOrielThemeChange, type ChartLike } from "@/lib/chart";

/**
 * ADR-0059: a chart.
 *
 * THE FALLBACK IS THE FEATURE, and the canvas is the enhancement over it. A
 * canvas exposes nothing to assistive technology, and axe cannot even see the
 * problem: axe-core contains no rule that references `canvas` at all, so a
 * nameless, roleless one passes a serious-level scan cleanly. The one rule that
 * does engage is `role-img-alt`, whose selector
 * `[role='img']:not(img, area, input, object)` DOES match a canvas, so adding
 * the role below turns a missing name into a Serious failure rather than
 * silence. That is why the role is added rather than avoided.
 *
 * Two halves, which is the WAI Complex Images shape (a W3C non-normative
 * tutorial, cited as such):
 *
 * - the SHORT description, `role="img"` plus an `aria-label` built from the
 *   heading and description. This is exactly what v5.7.6 ships, and v5.6.7
 *   shipped nothing at all.
 * - the LONG description, a real table of the same numbers behind a disclosure.
 *   v5 has no equivalent. It is visible rather than screen-reader-only,
 *   because a hidden table serves assistive technology alone and leaves
 *   sighted keyboard, zoom and cognitive users without the same drill-down.
 *
 * The always-present hidden data table is CONVENTION assembled from parts (one
 * hedged WCAG 1.1.1 Understanding example, USWDS, Highcharts' on-demand
 * disclosure) rather than a documented standard, and it is recorded as
 * convention in ADR-0059 rather than cited as a rule.
 */
const props = defineProps<{
    heading?: string;
    description?: string;
    type?: string;
    labels?: string[];
    datasets?: Array<{ label?: string; data?: Array<number | null | { x: number; y: number; r?: number }>; color?: string }>;
    maxHeight?: string;
    options?: Record<string, unknown>;
    pollingInterval?: number;
}>();

const region = inject(orielRegionNameKey, undefined);

useOrielPoll(
    region,
    computed(() => props.pollingInterval),
);

const canvas = useTemplateRef<HTMLCanvasElement>("canvas");
const container = useTemplateRef<HTMLElement>("container");

// shallowRef, never a deep ref: a reactive Proxy around the instance breaks
// Chart.js's own identity comparisons (the ADR-0057 Tiptap trap, same shape).
const chart = shallowRef<ChartLike | undefined>();
const unavailable = ref(false);

const series = computed(() => props.datasets ?? []);

/** The canvas's accessible name, built the way v5.7.6 builds its own. */
const accessibleLabel = computed(() =>
    [props.heading, props.description].filter((part): part is string => typeof part === "string" && part !== "").join(". "),
);

const plotsPoints = computed(() => props.type === "scatter" || props.type === "bubble");

/**
 * The long description's rows. For a label-based chart that is one row per
 * label with a cell per series; for a point chart it is one row per point,
 * which is the only honest tabulation of an (x, y) pair.
 */
const tableRows = computed<Array<{ head: string; cells: string[] }>>(() => {
    if (plotsPoints.value) {
        return series.value.flatMap((dataset) =>
            (dataset.data ?? []).map((point, index) => ({
                head: `${dataset.label ?? ""} ${index + 1}`,
                cells: [formatPoint(point)],
            })),
        );
    }

    return (props.labels ?? []).map((label, index) => ({
        head: label,
        cells: series.value.map((dataset) => formatValue(dataset.data?.[index])),
    }));
});

const tableHeads = computed(() =>
    plotsPoints.value ? ["Value"] : series.value.map((dataset, index) => dataset.label ?? `Series ${index + 1}`),
);

function formatValue(value: number | null | { x: number; y: number; r?: number } | undefined): string {
    if (value === null || value === undefined) {
        // A gap is expressed as null on the wire, and an empty cell would read
        // as a zero to anyone hearing the table read out.
        return "No data";
    }

    return typeof value === "number" ? String(value) : formatPoint(value);
}

function formatPoint(point: number | null | { x: number; y: number; r?: number } | undefined): string {
    if (point === null || point === undefined) {
        return "No data";
    }

    if (typeof point === "number") {
        return String(point);
    }

    return point.r === undefined ? `${point.x}, ${point.y}` : `${point.x}, ${point.y}, ${point.r}`;
}

async function draw(): Promise<void> {
    const element = canvas.value;
    const box = container.value;

    if (element === undefined || element === null || box === undefined || box === null || series.value.length === 0) {
        return;
    }

    let Chart;

    try {
        // Guarded around the whole construction, not only the import: a throw
        // anywhere inside an async draw() is an unhandled rejection nothing
        // surfaces, and a silently blank canvas passes presence, axe and the
        // data table alike.
        Chart = await loadChart();
    } catch {
        // The peer dependency is optional. A consumer who renders a chart
        // without installing chart.js keeps the table, which is the whole
        // point of the fallback being the feature.
        unavailable.value = true;

        return;
    }

    chart.value?.destroy();

    const chrome = chartChromeColors(box);
    const fills = series.value.map((dataset, index) =>
        chartColorValue(box, dataset.color ?? CHART_SERIES_COLORS[index % CHART_SERIES_COLORS.length]),
    );

    chart.value = new Chart(element, {
        type: props.type ?? "bar",
        data: {
            labels: props.labels,
            datasets: series.value.map((dataset, index) => ({
                label: dataset.label,
                data: dataset.data,
                borderColor: fills[index],
                backgroundColor: fills[index],
                borderWidth: 2,
                tension: 0.3,
            })),
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            // The canvas is decorative given the table beneath it, so the
            // hover affordances stay, but nothing here is the only route to a
            // number.
            plugins: {
                legend: { display: series.value.length > 1, labels: { color: chrome.text } },
                tooltip: { enabled: true },
            },
            scales: plotsPoints.value || props.type === "pie" || props.type === "doughnut" || props.type === "polarArea"
                ? undefined
                : {
                      x: { ticks: { color: chrome.text }, grid: { color: chrome.grid } },
                      y: { ticks: { color: chrome.text }, grid: { color: chrome.grid } },
                  },
            ...props.options,
        },
    });
}

// The first draw is onMounted and NOT an immediate watcher, which is the
// distinction a blank canvas taught: an immediate watcher runs during setup,
// before the template ref exists, so draw() returned early and nothing ever
// triggered it again. Presence, axe and the data table all passed on that,
// which is rule 3(c) one level deeper than a layout flag.
let unsubscribeTheme: (() => void) | undefined;

onMounted(() => {
    void draw();

    // A canvas holds painted literals, so a theme flip has to redraw it. v5
    // watches the same pair of sources.
    unsubscribeTheme = onOrielThemeChange(() => void draw());
});

watch(
    () => [props.datasets, props.labels, props.type] as const,
    () => void draw(),
    { deep: true, flush: "post" },
);

onUnmounted(() => {
    unsubscribeTheme?.();
    chart.value?.destroy();
    chart.value = undefined;
});
</script>

<template>
    <Card data-slot="chart" class="gap-0">
        <CardHeader>
            <CardTitle data-slot="chart-heading">{{ heading }}</CardTitle>
            <CardDescription v-if="description !== undefined" data-slot="chart-description">{{ description }}</CardDescription>
        </CardHeader>

        <CardContent>
            <div ref="container" data-slot="chart-canvas" class="relative w-full" :style="{ height: maxHeight ?? '16rem' }">
                <canvas v-if="!unavailable" ref="canvas" role="img" :aria-label="accessibleLabel" />
            </div>

            <!-- The long description. Open by default when the canvas could not
            be drawn, so the data is never one interaction further away than it
            has to be. -->
            <details data-slot="chart-table" class="mt-3" :open="unavailable">
                <summary class="text-muted-foreground w-fit cursor-pointer text-sm underline-offset-4 hover:underline">
                    View as data table
                </summary>

                <div class="mt-2 overflow-x-auto">
                    <table class="w-full text-sm">
                        <caption class="sr-only">{{ accessibleLabel }}</caption>
                        <thead>
                            <tr>
                                <th scope="col" class="text-muted-foreground py-1 pe-3 text-start font-medium">
                                    {{ plotsPoints ? "Point" : "Label" }}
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
                </div>
            </details>
        </CardContent>
    </Card>
</template>
