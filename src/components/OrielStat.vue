<script setup lang="ts">
import { computed, inject, onMounted, onUnmounted, ref, shallowRef, useTemplateRef, watch } from "vue";
import { Card, CardContent } from "@/components/ui/card";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import { useOrielPoll } from "@/composables/orielPoll";
import { orielRegionNameKey } from "@/composables/orielPage";
import { chartColorValue, loadChart, onOrielThemeChange, type ChartLike } from "@/lib/chart";
import { textColor } from "@/lib/colorVariant";
import { resolveIcon } from "@/lib/iconRegistry";
import type { OrielNode } from "@/protocol";

/**
 * ADR-0059: one tile of a stats overview.
 *
 * There is no widget container above this, which is the composition finding
 * rather than an omission: v5's `StatsOverviewWidget` is a Section with a
 * computed column count and `contained(false)`, so the grouping is an ordinary
 * ADR-0028 Grid and the card belongs to the tile. `ui/card` is the same
 * vendored primitive `OrielSection` builds on.
 */
const props = defineProps<{
    label?: string;
    value?: string | number;
    description?: string;
    descriptionIcon?: string;
    descriptionIconPosition?: string;
    descriptionColor?: string;
    icon?: string;
    iconColor?: string;
    color?: string;
    badge?: boolean;
    weight?: string;
    size?: string;
    chart?: number[];
    chartColor?: string;
    url?: string;
    urlInNewTab?: boolean;
    action?: OrielNode;
    pollingInterval?: number;
}>();

const region = inject(orielRegionNameKey, undefined);

useOrielPoll(
    region,
    computed(() => props.pollingInterval),
);

// Guarded rather than resolving an empty name: resolveIcon() warns on an
// unknown one, and "no icon declared" is not an unknown icon.
const iconComponent = computed(() => (props.icon === undefined ? null : resolveIcon(props.icon)));
const descriptionIconComponent = computed(() => (props.descriptionIcon === undefined ? null : resolveIcon(props.descriptionIcon)));

const valueColorClass = computed(() => textColor(props.color, "stat"));
const iconColorClass = computed(() => textColor(props.iconColor ?? props.color, "stat icon"));
const descriptionColorClass = computed(() => textColor(props.descriptionColor, "stat description"));

const weightClass = computed(() => WEIGHTS[props.weight ?? ""] ?? "font-semibold");
const sizeClass = computed(() => SIZES[props.size ?? ""] ?? "text-3xl");

const WEIGHTS: Record<string, string> = {
    thin: "font-thin",
    extralight: "font-extralight",
    light: "font-light",
    normal: "font-normal",
    medium: "font-medium",
    semibold: "font-semibold",
    bold: "font-bold",
    extrabold: "font-extrabold",
    black: "font-black",
};

const SIZES: Record<string, string> = {
    xs: "text-xs",
    sm: "text-sm",
    base: "text-base",
    lg: "text-lg",
    xl: "text-xl",
};

const descriptionBefore = computed(() => props.descriptionIconPosition === "before");

// ---- the sparkline ----

const canvas = useTemplateRef<HTMLCanvasElement>("canvas");
const container = useTemplateRef<HTMLElement>("container");

// shallowRef and never a deep ref: Chart.js keeps internal identity across
// updates, and a reactive Proxy around the instance breaks it, the same trap
// ADR-0057 recorded for the Tiptap editor.
const sparkline = shallowRef<ChartLike | undefined>();
const failed = ref(false);

/**
 * v5 marks this canvas `aria-hidden="true"` and comments it decorative, on the
 * reasoning that the label and value already carry the information. That is
 * right, and it is reproduced verbatim: unlike the chart node, whose numbers
 * exist nowhere else on the page, a sparkline is a restatement of a trend the
 * description usually names in words.
 */
async function draw(values: number[]): Promise<void> {
    const element = canvas.value;
    const box = container.value;

    if (element === undefined || element === null || box === undefined || box === null) {
        return;
    }

    try {
        // The WHOLE body is guarded, not only the import: a throw inside an
        // async draw() is an unhandled rejection that surfaces nowhere, which
        // is how a getComputedStyle() call against a component instance rather
        // than an element left this canvas silently blank while every test in
        // the suite stayed green.
        const Chart = await loadChart();

        sparkline.value?.destroy();

        const stroke = chartColorValue(box, props.chartColor ?? props.color);

        sparkline.value = new Chart(element, {
            type: "line",
            data: {
                labels: values.map((_, index) => String(index)),
                datasets: [
                    {
                        data: values,
                        borderColor: stroke,
                        backgroundColor: stroke,
                        fill: "start",
                        tension: 0.5,
                        borderWidth: 2,
                        pointRadius: 0,
                    },
                ],
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                animation: false,
                scales: { x: { display: false }, y: { display: false } },
                plugins: { legend: { display: false }, tooltip: { enabled: false } },
            },
        });
    } catch {
        // chart.js is an OPTIONAL peer, so a consumer who renders a sparkline
        // without installing it gets a tile with no trend rather than a broken
        // page. The label and value, which are what the tile is for, are
        // untouched.
        failed.value = true;
    }
}

// onMounted for the first draw, never an immediate watcher: an immediate one
// runs before the template ref exists and leaves a permanently blank canvas.
let unsubscribeTheme: (() => void) | undefined;

onMounted(() => {
    if ((props.chart?.length ?? 0) > 0) {
        void draw(props.chart ?? []);
    }

    // Same reason as the chart: the stroke is a resolved literal, so a theme
    // flip repaints rather than recolours.
    unsubscribeTheme = onOrielThemeChange(() => {
        if ((props.chart?.length ?? 0) > 0) {
            void draw(props.chart ?? []);
        }
    });
});

watch(
    () => props.chart,
    (values) => {
        if (values === undefined || values.length === 0) {
            sparkline.value?.destroy();
            sparkline.value = undefined;

            return;
        }

        void draw(values);
    },
    { flush: "post" },
);

onUnmounted(() => {
    unsubscribeTheme?.();
    sparkline.value?.destroy();
    sparkline.value = undefined;
});
</script>

<template>
    <!-- h-full so tiles in one grid row share a height: a sparkline on one
    tile would otherwise make its whole row ragged. -->
    <Card data-slot="stat" class="h-full gap-0 py-4">
        <CardContent class="px-4">
            <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                    <p data-slot="stat-label" class="text-muted-foreground truncate text-sm font-medium">{{ label }}</p>

                    <!-- The value is the tile's content, so a url wraps IT and
                    not the card: an anchor around a box that also holds an
                    action would nest two interactive controls. -->
                    <component
                        :is="url === undefined ? 'p' : 'a'"
                        data-slot="stat-value"
                        :href="url"
                        :target="url !== undefined && urlInNewTab ? '_blank' : undefined"
                        :rel="url !== undefined && urlInNewTab ? 'noreferrer noopener' : undefined"
                        :class="[
                            'mt-1 block truncate tabular-nums',
                            sizeClass,
                            weightClass,
                            valueColorClass,
                            url !== undefined ? 'underline-offset-4 hover:underline' : '',
                            badge ? 'w-fit rounded-md px-2 py-0.5 ring-1 ring-border ring-inset' : '',
                        ]"
                    >
                        {{ value }}
                    </component>

                    <p
                        v-if="description !== undefined"
                        data-slot="stat-description"
                        :class="['mt-1 flex items-center gap-1 text-xs', descriptionColorClass]"
                    >
                        <component
                            :is="descriptionIconComponent"
                            v-if="descriptionIconComponent && descriptionBefore"
                            class="size-3.5 shrink-0"
                            aria-hidden="true"
                        />
                        <span class="truncate">{{ description }}</span>
                        <component
                            :is="descriptionIconComponent"
                            v-if="descriptionIconComponent && !descriptionBefore"
                            class="size-3.5 shrink-0"
                            aria-hidden="true"
                        />
                    </p>
                </div>

                <component
                    :is="iconComponent"
                    v-if="iconComponent"
                    data-slot="stat-icon"
                    :class="['size-5 shrink-0', iconColorClass]"
                    aria-hidden="true"
                />
            </div>

            <!-- Decorative, exactly as v5 marks its own: the label and value
            above already carry what the trend says. -->
            <div v-if="(props.chart?.length ?? 0) > 0 && !failed" ref="container" data-slot="stat-chart" class="mt-3 h-10">
                <canvas ref="canvas" aria-hidden="true" />
            </div>

            <div v-if="action !== undefined" class="mt-3">
                <OrielNodeRenderer :node="action" />
            </div>
        </CardContent>
    </Card>
</template>
