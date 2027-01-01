<script setup lang="ts">
import { computed, inject, onMounted, onUnmounted, ref, shallowRef, useId, useTemplateRef, watch } from "vue";
import { ChevronDown } from "@lucide/vue";
import OrielChartTable from "@/components/chart/OrielChartTable.vue";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useOrielPoll } from "@/composables/orielPoll";
import { orielRegionNameKey } from "@/composables/orielPage";
import { CHART_SERIES_COLORS, chartChromeColors, chartColorValue, loadChart, onOrielThemeChange, type ChartLike } from "@/lib/chart";
import { resolveIcon } from "@/lib/iconRegistry";

/**
 * A chart. The fallback is the feature and the canvas the enhancement: a canvas exposes nothing to
 * assistive technology, and axe cannot see the problem (no axe rule references `canvas`). The one
 * rule that engages is `role-img-alt`, whose selector matches a canvas, so the role below turns a
 * missing name into a Serious failure rather than silence.
 *
 * Two halves, the WAI Complex Images shape. The short description is `role="img"` with an
 * `aria-label` from the heading and description, as v5 ships. The long description is a real table
 * of the same numbers, in one of three postures: `sr-only` by default, so the numbers stay in the
 * document and every assertion reads them without a disclosure control most readers never open;
 * `dataTable: "visible"` for a `<details>` disclosure; and `dataTable: "none"`, which removes it
 * and leaves the author owing the canvas an equivalent. The hidden data table is a convention
 * assembled from sources, not a documented standard.
 *
 * `dataTable` is a string because the state has three values and Vue coerces an absent boolean
 * prop to `false`, which would collapse the screen-reader default into "removed".
 */
const props = defineProps<{
    heading?: string;
    // The empty state's words and glyph, and the collapse pair, each absent unless asked for; the
    // heading falls back to the localized string in the translations bag.
    emptyStateHeading?: string;
    emptyStateDescription?: string;
    emptyStateIcon?: string;
    collapsible?: boolean;
    collapsed?: boolean;
    description?: string;
    type?: string;
    labels?: string[];
    datasets?: Array<{
        label?: string;
        data?: Array<number | null | { x: number; y: number; r?: number }>;
        color?: string;
        // Chart.js dataset options, merged under the keys mapped below; backgroundColor alone wins.
        options?: Record<string, unknown>;
    }>;
    maxHeight?: string;
    options?: Record<string, unknown>;
    pollingInterval?: number;
    dataTable?: "visible" | "none";
    // The data table's chrome, server-resolved; the English defaults are a fallback for a node
    // built without the bag, never the source.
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

// shallowRef, never a deep ref: a reactive Proxy around the instance breaks Chart.js's identity
// comparisons.
const chart = shallowRef<ChartLike | undefined>();
const unavailable = ref(false);

const series = computed(() => props.datasets ?? []);

/**
 * A chart with nothing to plot, as in v5. The server refuses a chart with no dataset, so empty
 * here is every series holding no points, what a query returning nothing produces.
 */
const isEmpty = computed(() => series.value.every((dataset) => (dataset.data?.length ?? 0) === 0));

const emptyHeading = computed(() => props.emptyStateHeading ?? tableChrome.value.no_data);
const emptyIcon = computed(() => (props.emptyStateIcon === undefined ? null : resolveIcon(props.emptyStateIcon)));

// The collapse pair, over the shared CanBeCollapsed vocabulary. A chart mandates a heading (the
// canvas has no other name), so the trigger is always named by it.
const isCollapsible = computed(() => props.collapsible === true || props.collapsed === true);
const open = ref(props.collapsed !== true);
const bodyId = useId();

/** The canvas's accessible name, built as v5 builds it. */
const accessibleLabel = computed(() =>
    [props.heading, props.description].filter((part): part is string => typeof part === "string" && part !== "").join(". "),
);

const plotsPoints = computed(() => props.type === "scatter" || props.type === "bubble");

/**
 * The long description's posture. Absent is the screen-reader default, and a chart whose canvas
 * could not be drawn promotes to the visible disclosure, open, since the table is then the only
 * rendering of the numbers. An explicit `none` is not promoted: the author declared they owe the
 * canvas an equivalent.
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
    let color;
    let merge;

    try {
        // Guarded around the whole construction, not only the import: a throw inside an async
        // draw() is an unhandled rejection, and a silently blank canvas passes presence, axe and
        // the data table alike.
        [Chart, { color, merge }] = await Promise.all([loadChart(), import("@/lib/chartRuntime")]);
    } catch {
        // chart.js is an optional peer dependency; without it the table remains.
        unavailable.value = true;

        return;
    }

    // Unmounted while chart.js loaded: a chart built now would sit on a detached canvas the
    // already-run unmount hook never destroys.
    if (unmounted) {
        return;
    }

    chart.value?.destroy();

    const chrome = chartChromeColors(box);
    const own = props.options ?? {};
    const sliced = props.type === "pie" || props.type === "doughnut" || props.type === "polarArea";
    // A slice chart colours each data point, since one fill per dataset paints every slice alike.
    const fills = series.value.map((dataset, index) =>
        sliced && dataset.color === undefined
            ? (dataset.data ?? []).map((_, point) => chartColorValue(box, CHART_SERIES_COLORS[point % CHART_SERIES_COLORS.length]))
            : chartColorValue(box, dataset.color ?? CHART_SERIES_COLORS[index % CHART_SERIES_COLORS.length]),
    );

    const type = props.type ?? "bar";
    // Every axis the chart draws takes the theme's colours, one the author names (y1, r) included.
    // v5's: no axis borders and no x grid, the themed grid on every chart with x and y axes.
    const axes = [...new Set([...(sliced ? [] : ["x", "y"]), ...Object.keys(own.scales ?? {})])];
    const themedScales = Object.fromEntries(
        axes.map((axis) => [
            axis,
            {
                ticks: { color: chrome.text },
                title: { color: chrome.text },
                grid: { color: chrome.grid, ...(axis === "x" ? { display: false } : {}) },
                ...(axis === "x" || axis === "y" ? { border: { display: false } } : {}),
            },
        ]),
    );
    const darken = (value: unknown, amount: number): unknown => {
        if (Array.isArray(value)) {
            return value.map((entry) => darken(entry, amount));
        }

        const parsed = typeof value === "string" ? color(value) : undefined;

        return parsed?.valid === true ? parsed.darken(amount).rgbString() : value;
    };

    chart.value = new Chart(element, {
        type,
        data: {
            labels: props.labels,
            datasets: series.value.map((dataset, index) => {
                const fill = dataset.options?.backgroundColor;
                // As v5's normalizeDatasets: the series' own outline, else a bar's own fill darkened
                // and a scatter's copied, else slices parted by the card behind them, else the
                // series colour, so a translucent area fill never thins its line.
                const borderColor = dataset.options?.borderColor ?? (fill !== undefined && type === "bar"
                    ? darken(fill, 0.2)
                    : fill !== undefined && type === "scatter" ? fill : (sliced ? chrome.surface : fills[index]));

                return {
                    borderWidth: 2,
                    tension: 0.3,
                    ...(fill !== undefined && type === "bar" ? { hoverBorderColor: darken(fill, 0.3) } : {}),
                    ...(type === "line" || type === "scatter" ? { pointBackgroundColor: borderColor } : {}),
                    ...dataset.options,
                    label: dataset.label,
                    data: dataset.data,
                    borderColor,
                    backgroundColor: fill ?? fills[index],
                };
            }),
        },
        // Merged deep, so an author setting one key of an axis or the legend keeps the theme on the rest.
        options: merge({
            responsive: true,
            maintainAspectRatio: false,
            // The canvas is decorative beside the table, so hover affordances stay but nothing
            // here is the only route to a number.
            plugins: {
                // v5 draws the legend for every chart, one series and every slice chart included, below it.
                legend: { display: true, position: "bottom", labels: { color: chrome.text } },
                tooltip: { enabled: true },
            },
            scales: axes.length === 0 ? undefined : themedScales,
        }, own),
    });
}

// The first draw is onMounted, not an immediate watcher: an immediate watcher runs during setup,
// before the template ref exists, so draw() would return early and never run again.
let unsubscribeTheme: (() => void) | undefined;
let unmounted = false;

onMounted(() => {
    void draw();

    // A canvas holds painted literals, so a theme flip redraws it. v5 watches the same pair of
    // sources.
    unsubscribeTheme = onOrielThemeChange(() => void draw());
});

watch(
    () => [props.datasets, props.labels, props.type] as const,
    () => void draw(),
    { deep: true, flush: "post" },
);

onUnmounted(() => {
    unmounted = true;
    unsubscribeTheme?.();
    chart.value?.destroy();
    chart.value = undefined;
});
</script>

<template>
    <Card data-slot="chart" class="gap-0">
        <CardHeader>
            <CardTitle data-slot="chart-heading">
                <h2 v-if="!isCollapsible">{{ heading }}</h2>
                <h2 v-else>
                    <button
                        type="button"
                        class="flex w-full items-center justify-between gap-2 text-start"
                        data-slot="chart-collapse-trigger"
                        :aria-expanded="open"
                        :aria-controls="bodyId"
                        @click="open = !open"
                    >
                        {{ heading }}
                        <ChevronDown class="size-4 shrink-0 transition-transform" :class="open ? '' : '-rotate-90 rtl:rotate-90'" aria-hidden="true" />
                    </button>
                </h2>
            </CardTitle>
            <CardDescription v-if="description !== undefined" data-slot="chart-description">{{ description }}</CardDescription>
        </CardHeader>

        <CardContent v-show="open" :id="bodyId" class="@container">
            <!--
              Nothing to plot draws the empty state instead of an empty canvas: a blank canvas
              with an accessible name announces a chart that is not there.
            -->
            <div
                v-if="isEmpty"
                data-slot="chart-empty-state"
                :class="['text-muted-foreground flex flex-col items-center justify-center gap-1 text-center', maxHeight === undefined ? 'aspect-square @sm:aspect-[1.5]' : undefined]"
                :style="maxHeight === undefined ? undefined : { minHeight: maxHeight }"
            >
                <component :is="emptyIcon" v-if="emptyIcon" class="mb-1 size-8" aria-hidden="true" data-slot="chart-empty-icon" />
                <p class="text-foreground font-medium">{{ emptyHeading }}</p>
                <p v-if="emptyStateDescription" class="text-sm">{{ emptyStateDescription }}</p>
            </div>

            <!--
              v5's frame: square below a 24rem wide body and 1.5 wide from it, unless maxHeight() sets the height.
              min-h-0 drops the aspect ratio's automatic minimum, which held the canvas's last painted height after a narrowing resize.
            -->
            <div
                v-else
                ref="container"
                data-slot="chart-canvas"
                :class="['relative w-full', maxHeight === undefined ? 'aspect-square min-h-0 @sm:aspect-[1.5]' : undefined]"
                :style="maxHeight === undefined ? undefined : { height: maxHeight }"
            >
                <canvas v-if="!unavailable" ref="canvas" role="img" :aria-label="accessibleLabel" />
            </div>

            <!--
              The long description in the posture the wire elected. Both rendered postures carry
              the same data-slot, so an assertion reads the numbers either way.
            -->
            <details v-if="tablePosture === 'visible'" data-slot="chart-table" class="mt-3" :open="unavailable">
                <summary class="text-muted-foreground w-fit cursor-pointer text-sm underline-offset-4 hover:underline">
                    {{ tableChrome.data_table }}
                </summary>

                <!--
                  The scroll container belongs to the visible posture only: a narrow viewport can
                  scroll a painted table sideways, and there is nothing to scroll inside
                  `sr-only`.
                -->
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
