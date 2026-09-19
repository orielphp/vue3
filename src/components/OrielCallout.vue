<script setup lang="ts">
import { computed } from "vue";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert";
import OrielContainerIcon from "@/components/layout/OrielContainerIcon.vue";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import { calloutSurface } from "@/lib/colorVariant";
import { cn } from "@/lib/utils";
import type { OrielNode } from "@/protocol";

// The callout renders its own footer and control regions from the wire node's
// slots, so it takes the node rather than only its props.
defineOptions({ inheritAttrs: false, orielReceivesNode: true });

const props = defineProps<{
    heading?: string;
    description?: string;
    /** Free-form: `status()` accepts any string (ADR-0086). */
    status?: string;
    /**
     * Resolved server-side, and present only for the four statuses v5
     * translates. It is the whole of what a screen reader gets from a status,
     * since the colour and the icon reach nobody else.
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
 * The tint rides the vendored alert's own `cn()` merge, and the ring comes
 * with it: the vendored variant draws a neutral `border`, which the tint's
 * `ring-*` sits beside rather than fights, so `ring-1` is added here and the
 * vendored cva stays untouched (ADR-0010's packaging rule).
 */
const surface = computed(() => {
    const tint = calloutSurface(props.color);

    return tint === "" ? "" : cn(tint, "border-transparent ring-1");
});

/** v5 falls the icon's colour back to the callout's own, not to `gray`. */
const resolvedIconColor = computed(() => props.iconColor ?? props.color);
</script>

<template>
    <!--
        role="note" rather than the vendored alert's own role="alert"
        (ADR-0086). A callout is static page content; `alert` is a live region,
        so every callout on a page would announce itself on arrival and
        interrupt whatever was being read. v5's callout carries no role at all,
        and `note` is the passive role for exactly this content — ancillary to
        what sits beside it. A fallthrough attribute replaces the vendored
        template's own, so this needs no vendored edit.
    -->
    <Alert role="note" :class="surface">
        <OrielContainerIcon :icon="icon" :color="resolvedIconColor" :size="iconSize" />
        <AlertTitle v-if="heading">
            <span v-if="statusLabel" class="sr-only">{{ `${statusLabel} ` }}</span>{{ heading }}
        </AlertTitle>
        <!--
            A tinted callout takes the ordinary foreground for its description
            rather than the vendored alert's muted one. Muted text is tuned for
            contrast against the page background, and the tint sits between the
            two: axe's colour-contrast rule raised `serious` on exactly this
            element before the override, at the same time as the heading tint
            came out for the same reason.
        -->
        <AlertDescription v-if="description" :class="surface ? 'text-foreground' : ''">
            <!--
                The status announcement rides the description only when there
                is no heading to carry it, which is v5's own rule: two copies
                would announce the status twice.
            -->
            <span v-if="statusLabel && !heading" class="sr-only">{{ `${statusLabel} ` }}</span>{{ description }}
        </AlertDescription>
        <!--
            A grid rather than a flex row, so a single child spans the region.
            The footer's documented use is an aligned `Flex` around the
            actions, and `align('end')` has nothing to push against if the
            region shrink-wraps its child.
        -->
        <div v-if="footer.length > 0" class="col-start-2 mt-2 grid gap-2" data-oriel-callout-footer>
            <OrielNodeRenderer v-for="child in footer" :key="child.key" :node="child" />
        </div>
        <AlertAction v-if="controls.length > 0" data-oriel-callout-controls>
            <OrielNodeRenderer v-for="child in controls" :key="child.key" :node="child" />
        </AlertAction>
    </Alert>
</template>
