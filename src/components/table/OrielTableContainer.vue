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
 * One layout container and its subtree (ADR-0034 L1), recursive.
 *
 * Every container resolves its classes through the SAME bounded tables the
 * ADR-0028/0032 nodes already use: Split rides FLEX_FROM's breakpoint
 * vocabulary, Grid rides gridColumnsClasses, Stack's cross-axis alignment rides
 * the Flex vertical-alignment table. Nothing here invents a second mechanism,
 * which is what keeps `check:classes` able to prove the literals survive into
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
        default:
            return [];
    }
});

/**
 * Whether this container lays its children out along a main axis, and so
 * whether a child's grow(false) means anything. Only a Split does; inside a
 * Stack, a Grid, or a Panel the flag is inert, which is the documented
 * inertness ADR-0028 L2 established for columnSpan() inside a Flex.
 */
const isSplit = computed(() => props.node.type === "split");

function childClasses(child: LayoutNode): string[] {
    if (!isSplit.value) {
        return [];
    }

    // A Split child that grows fills the free space; one that opts out keeps
    // its natural width. flexItemClasses is the same helper the Flex node uses.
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
    <div :id="regionId" :class="containerClasses" :data-oriel-container="node.type">
        <template v-for="(child, index) in node.children" :key="index">
            <!--
              A known container recurses. An unknown one resolves to undefined
              above, having warned once, and renders nothing at all: the
              ADR-0002 tolerant runtime skips what it cannot draw rather than
              emitting an empty box that reads as missing data.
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
