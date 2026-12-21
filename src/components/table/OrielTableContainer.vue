<script setup lang="ts">
import { computed } from "vue";
import { flexItemClasses, gridColumnsClasses, panelClasses, splitClasses, stackClasses } from "@/lib/gridClasses";
import {
    isLayoutContainer,
    isKnownContainer,
    type LayoutContainer,
    type LayoutNode,
    warnUnknownContainer,
} from "@/lib/layoutColumns";
import { isEditableCell, type WrappableColumn, type WrappableRow } from "@/lib/cellWrapper";
import type { TableTranslations } from "@/lib/tableTranslations";
import OrielTableCellContent from "@/components/table/OrielTableCellContent.vue";

/**
 * One layout container and its subtree, recursive. Every container resolves its classes through
 * the same bounded tables the layout nodes use: Split through FLEX_FROM's breakpoints, Grid
 * through gridColumnsClasses, Stack's cross-axis alignment through the Flex vertical-alignment
 * table. No second mechanism, which keeps `check:classes` able to prove the literals survive into
 * dist.
 */
const props = defineProps<{
    node: LayoutContainer;
    row: WrappableRow;
    recordLinkKey?: string;
    identityKey?: string;
    openInNewTab?: boolean;
    tr: (key: keyof TableTranslations, fallback: string) => string;
    onRecordLinkClick: (event: MouseEvent, url: string | undefined) => void;
    /** Set on the disclosed container so the row's chevron can control it. */
    regionId?: string;
}>();

const containerClasses = computed<string[]>(() => {
    switch (props.node.type) {
        case "split":
            return splitClasses(props.node.from);
        case "stack":
            return stackClasses(props.node.align, props.node.space);
        case "grid":
            return ["grid", ...gridColumnsClasses(props.node.columns, 2)];
        case "panel":
            return panelClasses();
        case undefined:
        default:
            return [];
    }
});

/**
 * Whether this container lays children along a main axis, so whether a child's grow(false) means
 * anything. Only a Split does; inside a Stack, Grid or Panel the flag is inert.
 */
const isSplit = computed(() => props.node.type === "split");

function childClasses(child: LayoutNode): string[] {
    if (!isSplit.value) {
        return [];
    }

    // A Split child that grows fills the free space; one that opts out keeps its natural width,
    // through the Flex node's own helper.
    return flexItemClasses(child.grow, undefined);
}

function childOf(node: LayoutNode): LayoutContainer | undefined {
    if (!isLayoutContainer(node)) {
        return undefined;
    }

    if (!isKnownContainer(node)) {
        warnUnknownContainer(node.type);

        return undefined;
    }

    return node;
}

function columnOf(node: LayoutNode): (WrappableColumn & { label?: string; type?: string }) | undefined {
    return isLayoutContainer(node) ? undefined : (node as WrappableColumn & { label?: string; type?: string });
}
</script>

<template>
    <div v-bind="node.extraAttributes" :id="regionId" :class="containerClasses" :data-oriel-container="node.type">
        <template v-for="(child, index) in node.children" :key="index">
            <!--
              A known container recurses; an unknown one resolved to undefined above, having
              warned once, and renders nothing rather than an empty box that reads as missing
              data.
            -->
            <OrielTableContainer
                v-if="childOf(child)"
                :node="childOf(child)!"
                :class="childClasses(child)"
                :row="row"
                :record-link-key="recordLinkKey"
                :identity-key="identityKey"
                :open-in-new-tab="openInNewTab"
                :tr="tr"
                :on-record-link-click="onRecordLinkClick"
            />
            <div
                v-else-if="columnOf(child)"
                :class="childClasses(child)"
                :data-oriel-col-key="columnOf(child)!.key"
                :data-oriel-editable-cell="isEditableCell(columnOf(child)!) ? '' : undefined"
            >
                <OrielTableCellContent
                    :column="columnOf(child)!"
                    :row="row"
                    :record-link-key="recordLinkKey"
                    :identity-key="identityKey"
                    :open-in-new-tab="openInNewTab"
                    :tr="tr"
                    :on-record-link-click="onRecordLinkClick"
                />
            </div>
        </template>
    </div>
</template>
