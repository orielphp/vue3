<script setup lang="ts">
import { computed } from "vue";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert";
import OrielContainerIcon from "@/components/layout/OrielContainerIcon.vue";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import { calloutSurface } from "@/lib/colorVariant";
import { cn } from "@/lib/utils";
import type { OrielNode } from "@/protocol";

// The callout renders its footer and control regions from the node's slots, so it takes the node.
defineOptions({ inheritAttrs: false, orielReceivesNode: true });

const props = defineProps<{
    /** The base `extraAttributes()`: the author's bag, bound last on the alert. */
    extraAttributes?: Record<string, unknown>;
    heading?: string;
    description?: string;
    /** Free-form: `status()` accepts any string. */
    status?: string;
    /**
     * Resolved server side, present only for the four statuses v5 translates. It is all a screen
     * reader gets from a status, since the colour and icon reach nobody else.
     */
    statusLabel?: string;
    color?: string;
    icon?: string;
    iconColor?: string;
    iconSize?: string;
    node: OrielNode;
}>();

const footer = computed<OrielNode[]>(() => props.node.slots?.footer ?? []);
const controls = computed<OrielNode[]>(() => props.node.slots?.controls ?? []);

/**
 * The tint rides the vendored alert's cn() merge with its ring: the vendored variant draws a
 * neutral `border` that the tint's `ring-*` sits beside, so `ring-1` is added here and the
 * vendored cva stays untouched.
 */
const surface = computed(() => {
    const tint = calloutSurface(props.color);

    return tint === "" ? "" : cn(tint, "border-transparent ring-1");
});

/** v5 falls the icon's colour back to the callout's, not to `gray`. */
const resolvedIconColor = computed(() => props.iconColor ?? props.color);
</script>

<template>
    <!--
      role="note" rather than the vendored alert's role="alert": a callout is static content, and
      `alert` is a live region, so every callout would announce itself on arrival and interrupt
      the reader. v5's callout has no role; `note` is the passive role for ancillary content. A
      fallthrough attribute replaces the vendored one, so no vendored edit is needed.
    -->
    <Alert role="note" :class="surface" v-bind="extraAttributes">
        <OrielContainerIcon :icon="icon" :color="resolvedIconColor" :size="iconSize" />
        <AlertTitle v-if="heading">
            <span v-if="statusLabel" class="sr-only">{{ `${statusLabel} ` }}</span>{{ heading }}
        </AlertTitle>
        <!--
          A tinted callout uses the ordinary foreground for its description rather than the
          vendored muted one: muted text is tuned for contrast against the page background, and
          against the tint it fails axe's colour-contrast rule.
        -->
        <AlertDescription v-if="description" :class="surface ? 'text-foreground' : ''">
            <!--
              The status announcement rides the description only when there is no heading to carry
              it, v5's rule, so it is never announced twice.
            -->
            <span v-if="statusLabel && !heading" class="sr-only">{{ `${statusLabel} ` }}</span>{{ description }}
        </AlertDescription>
        <!--
          A grid rather than a flex row, so a single child spans the region: the footer's
          documented use is an aligned `Flex` around the actions, and `align('end')` has nothing
          to push against if the region shrink-wraps its child.
        -->
        <div v-if="footer.length > 0" class="col-start-2 mt-2 grid gap-2" data-oriel-callout-footer>
            <OrielNodeRenderer v-for="child in footer" :key="child.key" :node="child" />
        </div>
        <AlertAction v-if="controls.length > 0" data-oriel-callout-controls>
            <OrielNodeRenderer v-for="child in controls" :key="child.key" :node="child" />
        </AlertAction>
    </Alert>
</template>
