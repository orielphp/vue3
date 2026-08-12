<script setup lang="ts">
import { computed, inject, onMounted, onUnmounted, ref, shallowRef, useTemplateRef, watch } from "vue";
import OrielChartTable from "@/components/chart/OrielChartTable.vue";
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
 * - the LONG description, a real table of the same numbers. AMENDED
 *   2026-08-11: it is now VISUALLY opt-in, with three states rather than one.
 *   By default the table renders `sr-only`, so the numbers stay in the
 *   document (and stay the surface every assertion reads) while the canvas is
 *   not followed by a disclosure control most readers never open.
 *   `dataTable: "visible"` reaches ADR-0059's shipped `<details>`, which is
 *   the posture the visible-beats-hidden argument was made for and which an
 *   author now elects per chart. `dataTable: "none"` removes the table
 *   altogether, and the author then owes the canvas an equivalent.
 *
 * The always-present hidden data table is CONVENTION assembled from parts (one
 * hedged WCAG 1.1.1 Understanding example, USWDS, Highcharts' on-demand
 * disclosure) rather than a documented standard, and it is recorded as
 * convention in ADR-0059 rather than cited as a rule.
 *
 * `dataTable` is a STRING on the wire rather than a boolean because the state
 * is three-valued and Vue coerces an absent boolean prop to `false` rather
 * than `undefined` — the trap the DatePicker's `native` and the TagsInput's
 * `showSuggestionsWhenEmpty` both recorded — which here would silently collapse
 * the screen-reader default into the "removed" case.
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
    dataTable?: "visible" | "none";
    // The data table's chrome (ADR-0061 Part 0b). Server-resolved through the
    // ADR-0014 bag; the English defaults below are the tolerance fallback for a
    // node built by something that predates the bag, never the source of truth.
    translations?: Partial<Record<"data_table" | "label" | "point" | "value" | "no_data" | "series", string>>;
}>();

const CHART_CHROME = {
    data_table: "View as data table",
    label: "Label",
    point: "Point",
    value: "Value",
    no_data: "No data",
    series: "Series :number",
} as const;

const tableChrome = computed(() => ({ ...CHART_CHROME, ...(props.translations ?? {}) }));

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
 * The long description's posture. An absent prop is the screen-reader default,
 * and a chart whose canvas could not be drawn PROMOTES to the visible
 * disclosure, open — because at that point the table is the only rendering of
 * the numbers there is, which is the whole meaning of the fallback being the
 * feature. An explicit `none` is not promoted: the author declared they owe the
 * canvas an equivalent, and quietly reinstating ours would make that promise
 * untestable for them.
 */
const tablePosture = computed<"visible" | "screen-reader" | "none">(() => {
    if (props.dataTable === "none") {
        return "none";
    }

    return props.dataTable === "visible" || unavailable.value ? "visible" : "screen-reader";
});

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

            <!-- The long description, in whichever of its three postures the
            wire elected. Both rendered postures carry the same data-slot, so an
            assertion that reads the numbers reads them either way; only the
            wrapper differs, which is the whole change. -->
            <details v-if="tablePosture === 'visible'" data-slot="chart-table" class="mt-3" :open="unavailable">
                <summary class="text-muted-foreground w-fit cursor-pointer text-sm underline-offset-4 hover:underline">
                    {{ tableChrome.data_table }}
                </summary>

                <!-- The scroll container belongs to the VISIBLE posture only:
                a narrow viewport can scroll a painted table sideways, and there
                is nothing to scroll inside `sr-only`. -->
                <div class="mt-2 overflow-x-auto">
                    <OrielChartTable :labels="labels" :datasets="series" :plots-points="plotsPoints" :caption="accessibleLabel" :chrome="tableChrome" />
                </div>
            </details>

            <div v-else-if="tablePosture === 'screen-reader'" data-slot="chart-table" class="sr-only">
                <OrielChartTable :labels="labels" :datasets="series" :plots-points="plotsPoints" :caption="accessibleLabel" :chrome="tableChrome" />
            </div>
        </CardContent>
    </Card>
</template>
