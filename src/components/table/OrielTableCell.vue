<script setup lang="ts">
import { computed } from "vue";
import OrielBadge from "@/components/OrielBadge.vue";
import { textColor } from "@/lib/colorVariant";
import { resolveIcon } from "@/lib/iconRegistry";
import { isDev } from "@/protocol";

// The subset of a column definition a cell reads: the display type and the
// column-wide static decoration (ADR-0024 D2). Per-record decoration arrives on
// the structured cell value instead and takes precedence over the column.
interface CellColumn {
    key: string;
    label?: string;
    type?: string;
    align?: string;
    wrap?: boolean;
    limit?: number;
    badge?: boolean;
    color?: string;
    tooltip?: string;
    circular?: boolean;
    size?: string;
}

const props = defineProps<{ column: CellColumn; value: unknown }>();

// inheritAttrs off so nothing leaks onto the DOM; the cell owns its markup.
defineOptions({ inheritAttrs: false });

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

function asString(value: unknown): string | undefined {
    return typeof value === "string" ? value : undefined;
}

// A structured cell is an object (ADR-0024 D2); a scalar cell is anything else.
const structured = computed<Record<string, unknown> | null>(() => (isRecord(props.value) ? props.value : null));

// The column type drives the renderer; an unknown type falls back to text with a
// development warning (ADR-0024 D6, extending the ADR-0002 tolerant runtime).
const kind = computed<"text" | "icon" | "image">(() => {
    const type = props.column.type ?? "text";

    if (type === "icon" || type === "image" || type === "text") {
        return type;
    }

    if (isDev()) {
        console.warn(`[oriel] Unknown column type "${type}" for "${props.column.key}"; rendering as text.`);
    }

    return "text";
});

// ---- text ----

const rawText = computed<string>(() => {
    const source = structured.value ? structured.value.value : props.value;

    return source === null || source === undefined ? "" : String(source);
});

// limit() truncates in the renderer (ADR-0024 D4) so the full value stays on the
// wire for the tooltip and honest sorting.
const text = computed<string>(() => {
    const limit = props.column.limit;
    const value = rawText.value;

    if (typeof limit === "number" && limit > 0 && value.length > limit) {
        return `${value.slice(0, limit)}…`;
    }

    return value;
});

// A per-record decoration on the structured cell overrides the column-wide one.
const color = computed<string | undefined>(() => asString(structured.value?.color) ?? props.column.color);
const isBadge = computed<boolean>(() => structured.value?.badge === true || props.column.badge === true);
const tooltip = computed<string | undefined>(() => asString(structured.value?.tooltip) ?? props.column.tooltip);
const textClass = computed<string>(() => textColor(color.value, "column"));

// ---- icon ----

const iconComponent = computed(() => (structured.value ? resolveIcon(asString(structured.value.icon) ?? "") : null));
const iconColorClass = computed<string>(() => textColor(asString(structured.value?.color), "icon column"));
const iconLabel = computed<string>(() => (structured.value ? String(structured.value.label ?? "") : ""));

// ---- image ----

const imageSrc = computed<string | undefined>(() => asString(structured.value?.value));
const imageAlt = computed<string>(() => (structured.value ? String(structured.value.alt ?? "") : ""));
const imageClass = computed<string[]>(() => {
    const size = props.column.size;
    const sizeClass = size === "sm" ? "size-6" : size === "lg" ? "size-12" : "size-9";

    return [sizeClass, "object-cover", props.column.circular ? "rounded-full" : "rounded-md"];
});
</script>

<template>
    <!-- Icon cell: the icon is decorative and the label is announced via an
         sr-only span, so a screen reader hears the state and the axe gate stays
         green regardless of the icon library's own aria defaults (ADR-0024 D5). -->
    <template v-if="kind === 'icon'">
        <component :is="iconComponent" v-if="iconComponent" :class="['inline-block size-4 align-middle', iconColorClass]" aria-hidden="true" />
        <span class="sr-only">{{ iconLabel }}</span>
    </template>

    <!-- Image cell: a plain img with a required, always-present alt (ADR-0024 D5). -->
    <img v-else-if="kind === 'image' && imageSrc !== undefined" :src="imageSrc" :alt="imageAlt" :class="imageClass">

    <!-- Text cell as a badge pill, reusing the shared color vocabulary. -->
    <OrielBadge v-else-if="isBadge" :color="color">{{ text }}</OrielBadge>

    <!-- Plain text cell; a static or per-record tooltip rides the native title. -->
    <span v-else :class="textClass" :title="tooltip">{{ text }}</span>
</template>
