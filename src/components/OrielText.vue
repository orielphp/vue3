<script setup lang="ts">
import { computed } from "vue";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import OrielTextBody from "@/components/layout/OrielTextBody.vue";
import { useOrielClipboard } from "@/composables/orielClipboard";
import { textColor } from "@/lib/colorVariant";
import { sizeClass, weightClass } from "@/lib/displayTuners";
import { cn } from "@/lib/utils";

// A span, not a paragraph: text nodes also appear inline (a badge's label
// is a child text node); block layout comes from the containers. Color is
// inherited by default so context decides it (a badge label must take the
// variant foreground); an explicit wire color (ADR-0010) maps to a semantic
// text token, and an unset color stays inherited.
const props = defineProps<{
    content?: string;
    color?: string;
    /** The ADR-0086 tuners, completing v5's own Text on a stateless node. */
    weight?: string;
    size?: string;
    fontFamily?: string;
    icon?: string;
    iconPosition?: string;
    iconSize?: string;
    tooltip?: string;
    copyable?: boolean;
    copyMessage?: string;
}>();

/**
 * The two families v5 names beside the inherited default. Spelled out rather
 * than composed, so the host's Tailwind scan of the built `dist` finds them.
 */
const FONT_FAMILY_CLASS: Record<string, string> = {
    serif: "font-serif",
    mono: "font-mono",
};

const textClass = computed(() =>
    cn(
        textColor(props.color, "text"),
        weightClass(props.weight),
        sizeClass(props.size),
        props.fontFamily === undefined ? "" : (FONT_FAMILY_CLASS[props.fontFamily] ?? ""),
        (props.icon !== undefined || props.copyable === true) && "inline-flex items-center gap-1",
        props.copyable === true && "cursor-pointer rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
    ),
);

const body = computed(() => ({
    content: props.content,
    icon: props.icon,
    iconPosition: props.iconPosition,
    iconSize: props.iconSize,
}));

/**
 * A copyable text is a real BUTTON rather than a span with a handler, so it is
 * reachable by keyboard and announced as something to press. Its accessible
 * name is its own words, which is what a reader expects to be copying — the
 * table cell has to name its trigger separately only because its text may be
 * truncated, and a schema text node is never truncated.
 */
const copyable = computed(() => props.copyable === true);

const clipboard = useOrielClipboard({
    value: () => props.content ?? "",
    message: () => props.copyMessage,
    failedLabel: () => "Could not copy to the clipboard.",
});
</script>

<template>
    <!--
        A real reka tooltip rather than the native `title` (ADR-0049): `title`
        is invisible to the keyboard and announced inconsistently. The provider
        sits here because a text node renders in every container and only one
        it carries itself is present in all of them.
    -->
    <TooltipProvider v-if="tooltip !== undefined">
        <Tooltip>
            <TooltipTrigger
                :as="copyable ? 'button' : 'span'"
                :type="copyable ? 'button' : undefined"
                :tabindex="copyable ? undefined : 0"
                :class="textClass"
                v-on="copyable ? { click: () => clipboard.copy() } : {}"
            >
                <OrielTextBody v-bind="body" />
            </TooltipTrigger>
            <TooltipContent>{{ tooltip }}</TooltipContent>
        </Tooltip>
    </TooltipProvider>
    <component
        :is="copyable ? 'button' : 'span'"
        v-else
        :type="copyable ? 'button' : undefined"
        :class="textClass"
        v-on="copyable ? { click: () => clipboard.copy() } : {}"
    >
        <OrielTextBody v-bind="body" />
    </component>
</template>
