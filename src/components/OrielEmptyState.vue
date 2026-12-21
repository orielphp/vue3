<script setup lang="ts">
import { computed } from "vue";
import { Card } from "@/components/ui/card";
import OrielContainerIcon from "@/components/layout/OrielContainerIcon.vue";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import { cn } from "@/lib/utils";
import type { OrielNode } from "@/protocol";

// The footer region comes off the wire node's slots.
defineOptions({ inheritAttrs: false, orielReceivesNode: true });

// `contained` defaults to true, as on Section, because Vue casts an absent boolean prop to false.
const props = withDefaults(defineProps<{
    /** The base `extraAttributes()`: the author's bag, bound last on the card. */
    extraAttributes?: Record<string, unknown>;
    heading: string;
    description?: string;
    icon?: string;
    iconColor?: string;
    iconSize?: string;
    compact?: boolean;
    contained?: boolean;
    node: OrielNode;
}>(), { contained: true });

const footer = computed<OrielNode[]>(() => props.node.slots?.footer ?? []);

/**
 * Compact turns the block on its side: the icon moves beside the text and everything aligns to the
 * start, as v5's `fi-compact` rules do. A different layout rather than tighter padding, unlike
 * compact on a section.
 */
const layout = computed(() =>
    props.compact
        ? "flex items-start gap-4 text-start"
        : "mx-auto grid max-w-lg justify-items-center text-center",
);
</script>

<template>
    <Card
        :class="cn(
            compact ? 'px-4 py-6' : 'px-6 py-12',
            contained ? '' : 'overflow-visible rounded-none bg-transparent px-0 ring-0',
        )"
        data-oriel-empty-state
        v-bind="extraAttributes"
    >
        <div :class="layout">
            <!--
              The icon sits in a tinted disc, v5's treatment: an empty state's icon is its largest
              element, and an untinted glyph floating over a card reads as a broken image.
            -->
            <div
                v-if="icon"
                :class="cn('shrink-0 rounded-full bg-muted p-3', compact ? '' : 'mb-4')"
                data-oriel-empty-state-icon
            >
                <OrielContainerIcon :icon="icon" :color="iconColor" :size="iconSize ?? 'xl'" />
            </div>
            <div :class="compact ? 'flex-1 text-start' : 'grid justify-items-center text-center'">
                <h2 class="text-base leading-6 font-semibold">{{ heading }}</h2>
                <p v-if="description" class="mt-1 text-sm text-muted-foreground">{{ description }}</p>
                <div
                    v-if="footer.length > 0"
                    :class="cn('flex flex-wrap items-center gap-2', compact ? 'mt-4' : 'mt-6 justify-center')"
                    data-oriel-empty-state-footer
                >
                    <OrielNodeRenderer v-for="child in footer" :key="child.key" :node="child" />
                </div>
            </div>
        </div>
    </Card>
</template>
