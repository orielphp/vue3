<script setup lang="ts">
import { Slot, TooltipTrigger } from "reka-ui";
import { Tooltip, TooltipContent, TooltipProvider } from "@/components/ui/tooltip";

/**
 * An action's tooltip, wrapped around its control (a button, a menu trigger or a menu item), or
 * nothing when it has none. The vendored tooltip opens on focus as well as hover, as v5's does,
 * and names its content through aria-describedby. The trigger is reka's own rather than the
 * vendored wrapper so the wrapped control keeps its data-slot. Internal: never registered.
 *
 * It goes INSIDE a popper trigger (a dropdown menu's), forwarding that trigger's attributes to the
 * control: a popper anchor registers with the nearest popper root, so a tooltip around the menu's
 * trigger would take the menu's anchor and leave the menu unpositioned.
 */
defineOptions({ inheritAttrs: false });
defineProps<{ text?: string }>();
</script>

<template>
    <TooltipProvider v-if="text">
        <Tooltip>
            <TooltipTrigger as-child v-bind="$attrs">
                <slot />
            </TooltipTrigger>
            <TooltipContent>{{ text }}</TooltipContent>
        </Tooltip>
    </TooltipProvider>
    <Slot v-else v-bind="$attrs">
        <slot />
    </Slot>
</template>
