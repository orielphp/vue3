<script setup lang="ts">
import { computed, inject, onMounted, onUnmounted, ref, shallowRef, useTemplateRef, watch } from "vue";
import { Card, CardContent } from "@/components/ui/card";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import { useOrielPoll } from "@/composables/orielPoll";
import { orielRegionNameKey } from "@/composables/orielPage";
import { chartColorValue, loadChart, onOrielThemeChange, type ChartLike } from "@/lib/chart";
import { textColor } from "@/lib/colorVariant";
import { resolveIcon } from "@/lib/iconRegistry";
import { navigableUrl } from "@/lib/navigableUrl";
import { ownEntry } from "@/lib/ownEntry";
import type { OrielNode } from "@/protocol";

/**
 * One tile of a stats overview. There is no widget container above it: v5's `StatsOverviewWidget`
 * is a Section with a computed column count and `contained(false)`, so the grouping is an ordinary
 * Grid and the card belongs to the tile. `ui/card` is the primitive OrielSection builds on.
 */
const props = defineProps<{
    /** The base `extraAttributes()`: the author's bag, bound last on the card. */
    extraAttributes?: Record<string, unknown>;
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

// Guarded rather than resolving an empty name: resolveIcon() warns on an unknown one, and no icon
// is not an unknown icon.
const href = computed(() => navigableUrl(props.url, `stat "${props.label ?? ""}"`));
const iconComponent = computed(() => (props.icon === undefined ? null : resolveIcon(props.icon)));
const descriptionIconComponent = computed(() => (props.descriptionIcon === undefined ? null : resolveIcon(props.descriptionIcon)));

// v5's color() reaches the description and the sparkline only, never the value or the icon.
const iconColorClass = computed(() => textColor(props.iconColor, "stat icon"));
const descriptionColorClass = computed(() => textColor(props.descriptionColor ?? props.color, "stat description"));

const weightClass = computed(() => ownEntry(WEIGHTS, props.weight ?? "") ?? "font-semibold");
const sizeClass = computed(() => ownEntry(SIZES, props.size ?? "") ?? "text-3xl");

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
    md: "text-base",
    lg: "text-lg",
};

const descriptionBefore = computed(() => props.descriptionIconPosition === "before");


const canvas = useTemplateRef<HTMLCanvasElement>("canvas");
const container = useTemplateRef<HTMLElement>("container");

// shallowRef, never a deep ref: a reactive Proxy around the Chart.js instance breaks its internal
// identity, as with the Tiptap editor.
const sparkline = shallowRef<ChartLike | undefined>();
const failed = ref(false);

/**
 * v5 marks this canvas `aria-hidden="true"` as decorative, since the label and value carry the
 * information, and so does this: unlike a chart node, whose numbers exist nowhere else, a
 * sparkline restates a trend the description usually names.
 */
async function draw(values: number[]): Promise<void> {
    const element = canvas.value;
    const box = container.value;

    if (element === undefined || element === null || box === undefined || box === null) {
        return;
    }

    try {
        // The whole body is guarded, not only the import: a throw inside an async draw() is an
        // unhandled rejection that surfaces nowhere and leaves the canvas silently blank.
        const Chart = await loadChart();

        // Unmounted while chart.js loaded: a chart built now would never be destroyed.
        if (unmounted) {
            return;
        }

        sparkline.value?.destroy();

        // v5's defaults: gray unless the stat or its chart names a colour, a light tint below the
        // line, and a series that never changes drawn flat along the bottom rather than mid-height
        // over a filled block.
        const stroke = chartColorValue(box, props.chartColor ?? props.color ?? "gray");
        const flat = values.every((value) => value === values[0]);

        sparkline.value = new Chart(element, {
            type: "line",
            data: {
                labels: values.map((_, index) => String(index)),
                datasets: [
                    {
                        data: values,
                        borderColor: stroke,
                        backgroundColor: `color-mix(in srgb, ${stroke} 10%, transparent)`,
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
                scales: { x: { display: false }, y: flat ? { display: false, min: values[0], max: (values[0] ?? 0) + 1 } : { display: false } },
                plugins: { legend: { display: false }, tooltip: { enabled: false } },
            },
        });
    } catch {
        // chart.js is an optional peer, so without it the tile shows no trend and the label and
        // value are untouched.
        failed.value = true;
    }
}

// onMounted for the first draw, never an immediate watcher, which runs before the template ref
// exists and leaves the canvas blank.
let unsubscribeTheme: (() => void) | undefined;

onMounted(() => {
    if ((props.chart?.length ?? 0) > 0) {
        void draw(props.chart ?? []);
    }

    // As for the chart: the stroke is a resolved literal, so a theme flip repaints.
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

let unmounted = false;

onUnmounted(() => {
    unmounted = true;
    unsubscribeTheme?.();
    sparkline.value?.destroy();
    sparkline.value = undefined;
});
</script>

<template>
    <!--
      h-full so tiles in one grid row share a height; a sparkline on one tile would otherwise make
      the row ragged.
    -->
    <Card data-slot="stat" class="h-full gap-0 py-4" v-bind="extraAttributes">
        <CardContent class="px-4">
            <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                    <p data-slot="stat-label" class="text-muted-foreground truncate text-sm font-medium">{{ label }}</p>

                    <!--
                      The value is the tile's content, so a url wraps it and not the card: an
                      anchor around a box that also holds an action would nest two controls.
                    -->
                    <component
                        :is="href === undefined ? 'p' : 'a'"
                        data-slot="stat-value"
                        :href="href"
                        :target="href !== undefined && urlInNewTab ? '_blank' : undefined"
                        :rel="href !== undefined && urlInNewTab ? 'noreferrer noopener' : undefined"
                        :class="[
                            'mt-1 block truncate tabular-nums',
                            sizeClass,
                            weightClass,
                            href !== undefined ? 'underline-offset-4 hover:underline' : '',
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

            <!-- Decorative, as v5 marks it: the label and value carry what the trend says. -->
            <div v-if="(props.chart?.length ?? 0) > 0 && !failed" ref="container" data-slot="stat-chart" class="mt-3 h-10">
                <canvas ref="canvas" aria-hidden="true" />
            </div>

            <div v-if="action !== undefined" class="mt-3">
                <OrielNodeRenderer :node="action" />
            </div>
        </CardContent>
    </Card>
</template>
