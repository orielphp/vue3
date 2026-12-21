<script setup lang="ts">
import { computed, inject } from "vue";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import OrielTextBody from "@/components/layout/OrielTextBody.vue";
import { useOrielClipboard } from "@/composables/orielClipboard";
import { badgeFillKey, colorOnFill, textColor } from "@/lib/colorVariant";
import { sizeClass, weightClass } from "@/lib/displayTuners";
import { cn } from "@/lib/utils";

// A span, not a paragraph: text nodes also appear inline (a badge's label is a child text node),
// and block layout comes from the containers. Colour is inherited by default so context decides it
// (a badge label takes the variant foreground); an explicit colour maps to a semantic text token.
const props = defineProps<{
    /** The base `extraAttributes()`: the author's bag, bound last on the text element. */
    extraAttributes?: Record<string, unknown>;
    content?: string;
    color?: string;
    /** The tuners that complete v5's Text on a stateless node. */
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
 * The two families v5 names beside the inherited default, spelled out so the host's Tailwind scan
 * of `dist` finds them.
 */
const FONT_FAMILY_CLASS: Record<string, string> = {
    serif: "font-serif",
    mono: "font-mono",
};

const badgeFill = inject(badgeFillKey, undefined);

const textClass = computed(() =>
    cn(
        textColor(colorOnFill(props.color, badgeFill?.value), "text"),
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
 * A copyable text is a real button, reachable by keyboard and announced as something to press. Its
 * name is its own words; a table cell names its trigger separately only because its text may be
 * truncated.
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
      A reka tooltip rather than the native `title`, which is invisible to the keyboard and
      inconsistently announced. The provider sits here because a text node renders in every
      container.
    -->
    <TooltipProvider v-if="tooltip !== undefined">
        <Tooltip>
            <TooltipTrigger
                :as="copyable ? 'button' : 'span'"
                :type="copyable ? 'button' : undefined"
                :tabindex="copyable ? undefined : 0"
                :class="textClass"
                v-bind="extraAttributes"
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
        v-bind="extraAttributes"
        v-on="copyable ? { click: () => clipboard.copy() } : {}"
    >
        <OrielTextBody v-bind="body" />
    </component>
</template>
