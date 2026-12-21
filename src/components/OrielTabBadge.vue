<script setup lang="ts">
import OrielBadge from "@/components/OrielBadge.vue";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { resolveIcon } from "@/lib/iconRegistry";

/**
 * A tab's badge, shared by the layout tab strip and the list tab strip. A tooltip rides a
 * non-focusable trigger, since the tab itself is the focus stop, and its text is also read after
 * the badge so a keyboard or screen reader user gets it without hovering.
 */
defineProps<{ badge: { label: string; color?: string; icon?: string; iconPosition?: "after"; tooltip?: string } }>();
</script>

<template>
    <TooltipProvider v-if="badge.tooltip">
        <Tooltip>
            <TooltipTrigger as="span" class="inline-flex" data-slot="tab-badge-tooltip">
                <OrielBadge :color="badge.color">
                    <component :is="resolveIcon(badge.icon ?? '')" v-if="badge.icon && badge.iconPosition !== 'after'" aria-hidden="true" />
                    {{ badge.label }}
                    <component :is="resolveIcon(badge.icon ?? '')" v-if="badge.icon && badge.iconPosition === 'after'" aria-hidden="true" />
                    <span class="sr-only">({{ badge.tooltip }})</span>
                </OrielBadge>
            </TooltipTrigger>
            <TooltipContent>{{ badge.tooltip }}</TooltipContent>
        </Tooltip>
    </TooltipProvider>
    <OrielBadge v-else :color="badge.color">
        <component :is="resolveIcon(badge.icon ?? '')" v-if="badge.icon && badge.iconPosition !== 'after'" aria-hidden="true" />
        {{ badge.label }}
        <component :is="resolveIcon(badge.icon ?? '')" v-if="badge.icon && badge.iconPosition === 'after'" aria-hidden="true" />
    </OrielBadge>
</template>
