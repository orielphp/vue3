<script setup lang="ts">
import { computed } from "vue";
import { Card } from "@/components/ui/card";
import OrielContainerIcon from "@/components/layout/OrielContainerIcon.vue";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import { cn } from "@/lib/utils";
import type { OrielNode } from "@/protocol";

// The footer region comes off the wire node's slots.
defineOptions({ inheritAttrs: false, orielReceivesNode: true });

// `contained` defaults to true, the same shape Section uses and for the same
// reason: Vue casts an absent boolean prop to false.
const props = withDefaults(defineProps<{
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
 * Compact turns the block on its side: the icon moves beside the text instead
 * of above it and everything aligns to the start, which is what v5's own
 * `fi-compact` rules do. It is a different LAYOUT rather than tighter padding,
 * unlike compact on a section.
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
    >
        <div :class="layout">
            <!--
                The icon sits in a tinted disc, which is v5's own treatment and
                the reason it is drawn here rather than left bare: an empty
                state's icon is the largest thing on it, and an untinted glyph
                floating over a card reads as a broken image.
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
