<script setup lang="ts">
import { computed, inject } from "vue";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { badgeFillKey, colorOnFill, textColorClass } from "@/lib/colorVariant";
import { iconSizeClass } from "@/lib/displayTuners";
import { resolveIcon } from "@/lib/iconRegistry";
import { cn } from "@/lib/utils";

/**
 * A bare icon in a schema. Its naming inverts every other icon here: an icon beside words is
 * decorative and hidden, while this one has no words, so a `label` becomes its accessible name
 * through `role="img"`, and an unlabelled one stays hidden as decoration. OrielTableCell applies
 * the same rule to an icon column.
 */
const props = defineProps<{
    /** The base `extraAttributes()`: the author's bag, bound last on the svg. */
    extraAttributes?: Record<string, unknown>;
    icon?: string;
    color?: string;
    size?: string;
    label?: string;
    tooltip?: string;
}>();

// v5 moves an `aria-label` off the svg, whose own aria-hidden would drop it, into a text
// alternative; here the label names the icon through role="img", the same effect.
const name = computed(() => props.label ?? (typeof props.extraAttributes?.["aria-label"] === "string" ? props.extraAttributes["aria-label"] : undefined));
const component = computed(() => (props.icon ? resolveIcon(props.icon) : null));
const badgeFill = inject(badgeFillKey, undefined);
const iconClass = computed(() => cn("shrink-0", iconSizeClass(props.size ?? "md"), textColorClass(colorOnFill(props.color, badgeFill?.value))));
</script>

<template>
    <TooltipProvider v-if="tooltip !== undefined && component">
        <Tooltip>
            <TooltipTrigger as="span" tabindex="0" class="inline-flex rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                <component
                    :is="component"
                    :class="iconClass"
                    :role="name ? 'img' : undefined"
                    :aria-label="name"
                    :aria-hidden="name ? undefined : 'true'"
                    v-bind="extraAttributes"
                />
            </TooltipTrigger>
            <TooltipContent>{{ tooltip }}</TooltipContent>
        </Tooltip>
    </TooltipProvider>
    <component
        :is="component"
        v-else-if="component"
        :class="iconClass"
        :role="name ? 'img' : undefined"
        :aria-label="name"
        :aria-hidden="name ? undefined : 'true'"
                    v-bind="extraAttributes"
    />
</template>
