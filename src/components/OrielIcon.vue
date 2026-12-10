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
    icon?: string;
    color?: string;
    size?: string;
    label?: string;
    tooltip?: string;
}>();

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
                    :role="label ? 'img' : undefined"
                    :aria-label="label"
                    :aria-hidden="label ? undefined : 'true'"
                />
            </TooltipTrigger>
            <TooltipContent>{{ tooltip }}</TooltipContent>
        </Tooltip>
    </TooltipProvider>
    <component
        :is="component"
        v-else-if="component"
        :class="iconClass"
        :role="label ? 'img' : undefined"
        :aria-label="label"
        :aria-hidden="label ? undefined : 'true'"
    />
</template>
