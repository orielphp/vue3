<script setup lang="ts">
import { ChevronDown } from "@lucide/vue";
import { computed, ref, useId } from "vue";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import OrielGridContext from "@/components/layout/OrielGridContext";
import type { OrielNode } from "@/protocol";

// The section reads each child's columnSpan off the raw wire node (its
// content is a grid context), so it renders its own subtree.
defineOptions({ inheritAttrs: false, orielReceivesNode: true });

const props = defineProps<{
    heading?: string;
    description?: string;
    collapsible?: boolean;
    collapsed?: boolean;
    columns?: number | Record<string, unknown>;
    node: OrielNode;
}>();

const children = computed<OrielNode[]>(() => props.node.children ?? []);

// The collapse trigger's accessible name is the heading itself (ADR-0028 L5),
// so a heading-less section cannot offer a nameable trigger and ignores the
// collapse flags rather than shipping an unnamed button. A childless section
// has nothing to collapse (and no content element for aria-controls to name).
const wantsCollapse = props.collapsible === true || props.collapsed === true;

if (wantsCollapse && !props.heading) {
    console.warn("[oriel] A collapsible section needs a heading to name its trigger; ignoring the collapse flags.");
}

const isCollapsible = computed(() => wantsCollapse && !!props.heading && children.value.length > 0);

const open = ref(!(props.collapsed === true && isCollapsible.value));
const contentId = useId();
</script>

<template>
    <Card>
        <CardHeader v-if="heading || description">
            <CardTitle v-if="heading">
                <h2 v-if="!isCollapsible">{{ heading }}</h2>
                <h2 v-else>
                    <button
                        type="button"
                        class="flex w-full items-center justify-between gap-2 text-left"
                        :aria-expanded="open"
                        :aria-controls="contentId"
                        @click="open = !open"
                    >
                        {{ heading }}
                        <ChevronDown
                            class="size-4 shrink-0 transition-transform"
                            :class="open ? '' : '-rotate-90'"
                            aria-hidden="true"
                        />
                    </button>
                </h2>
            </CardTitle>
            <CardDescription v-if="description">{{ description }}</CardDescription>
        </CardHeader>
        <CardContent v-if="children.length > 0" v-show="open" :id="contentId">
            <OrielGridContext :nodes="children" :columns="props.columns" :default-columns="1" />
        </CardContent>
    </Card>
</template>
