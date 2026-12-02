<script setup lang="ts">
import { ChevronDown } from "@lucide/vue";
import { computed, ref, useId, watch } from "vue";
import { Checkbox } from "@/components/ui/checkbox";
import { isEditableCell, recordUrl, type WrappableRow } from "@/lib/cellWrapper";
import {
    findCollapsibleContainer,
    isKnownContainer,
    isLayoutContainer,
    type LayoutContainer,
    type LayoutNode,
    warnUnknownContainer,
} from "@/lib/layoutColumns";
import type { RowActionNode } from "@/lib/rowActions";
import type { TableTr } from "@/lib/tableTranslations";
import OrielTableCellContent from "@/components/table/OrielTableCellContent.vue";
import OrielTableContainer from "@/components/table/OrielTableContainer.vue";
import OrielTableRowActions from "@/components/table/OrielTableRowActions.vue";

/**
 * One record in columns-layout mode, mirroring v5's `fi-ta-record`: the selection checkbox is a
 * sibling before the content, the record actions a sibling after it, and the collapse chevron sits
 * with them. Nothing interactive is nested inside the content region.
 *
 * There is no <table>, <tr> or <td>, so no cell count to assert: geometry assertions target the
 * row's internal layout (a Split's painted axis, a Stack's gap).
 *
 * A divergence: v5 wraps the whole layout tree in one <a> when recordUrl is set, putting every
 * url()-bearing cell inside a second anchor. Oriel descends to the first eligible text child and
 * anchors only that cell, so nested anchors stay unrepresentable at any depth.
 */
const props = defineProps<{
    nodes: LayoutNode[];
    row: WrappableRow;
    recordLinkKey?: string;
    identityKey?: string;
    openInNewTab?: boolean;
    hasSelection?: boolean;
    // contentGrid() draws each record as a card in a grid, instead of a row in a divided list.
    card?: boolean;
    // Where row actions sit, narrowed to the one case meaningful in this mode: v5's default here
    // is `after-content`, and `before-columns` is the case its view still honours, as an ordering
    // class. The two cell positions are refused at construction.
    actionsBeforeColumns?: boolean;
    isSelected?: boolean;
    // The cap message when ticking this record is refused, as the headed row draws it.
    selectRefusedTitle?: string;
    recordActions?: RowActionNode[];
    recordActionsAlignment?: string;
    tr: TableTr;
    onToggleSelect: (key: string) => void;
    onRecordLinkClick: (event: MouseEvent, url: string | undefined) => void;
    onRowClick: (event: MouseEvent, row: WrappableRow) => void;
}>();

const collapsible = computed(() => findCollapsibleContainer(props.nodes));

// The content region is everything but the disclosed container, which renders below the row's
// chrome.
const contentNodes = computed(() => props.nodes.filter((node) => node !== collapsible.value));

const expanded = ref(collapsible.value?.collapsed !== true);

// A disclosure the viewport has taken off appears later with its author's default, not the open
// state a row that never had it would have seeded.
watch(collapsible, (current, previous) => {
    if (previous === undefined && current !== undefined) {
        expanded.value = current.collapsed !== true;
    }
});
const regionId = `oriel-row-details-${useId()}`;

const hasActions = computed(() => (props.recordActions ?? []).length > 0);

function containerOf(node: LayoutNode): LayoutContainer | undefined {
    if (!isLayoutContainer(node)) {
        return undefined;
    }

    if (!isKnownContainer(node)) {
        warnUnknownContainer(node.type);

        return undefined;
    }

    return node;
}

function columnOf(node: LayoutNode) {
    return isLayoutContainer(node) ? undefined : node;
}
</script>

<template>
    <div
        role="listitem"
        data-slot="table-layout-row"
        :data-state="hasSelection && isSelected ? 'selected' : undefined"
        class="flex flex-col gap-3 text-sm"
        :class="[
            card
                ? 'rounded-xl bg-card p-4 text-card-foreground shadow-sm ring-1 ring-border data-[state=selected]:bg-muted/40 data-[state=selected]:ring-2 data-[state=selected]:ring-primary'
                : 'border-b border-border px-2 py-4 last:border-b-0 data-[state=selected]:bg-muted/40 data-[state=selected]:inset-shadow-[2px_0_0_0_var(--primary)] rtl:data-[state=selected]:inset-shadow-[-2px_0_0_0_var(--primary)]',
            recordUrl(row) !== undefined || row._recordAction !== undefined ? 'cursor-pointer hover:bg-muted dark:hover:bg-muted/50' : undefined,
            typeof row._class === 'string' && row._class !== '' ? row._class : undefined,
        ]"
        @click="onRowClick($event, row)"
    >
        <div class="flex items-start gap-3">
            <!--
              A sibling, not nested: inside the content region a checkbox would sit in whatever
              anchor the descent chose. v5 places it here too.
            -->
            <Checkbox
                v-if="hasSelection"
                :model-value="isSelected"
                :aria-label="selectRefusedTitle ?? tr('selectRow', 'Select row')"
                :title="selectRefusedTitle"
                :disabled="selectRefusedTitle !== undefined"
                data-slot="table-select-row"
                class="mt-0.5"
                @click.stop
                @update:model-value="onToggleSelect(row._key)"
            />

            <div
                v-if="actionsBeforeColumns === true && hasActions"
                class="flex shrink-0 items-center gap-1"
                data-slot="table-layout-actions"
                @click.stop
            >
                <OrielTableRowActions
                    :actions="recordActions ?? []"
                    :row-key="row._key"
                    :align="recordActionsAlignment"
                    :hidden-actions="row._hiddenActions"
                    :action-urls="row._actionUrls"
                    :action-props="row._actionProps"
                />
            </div>

            <div class="min-w-0 flex-1" data-slot="table-layout-content">
                <template v-for="(node, index) in contentNodes" :key="index">
                    <OrielTableContainer
                        v-if="containerOf(node)"
                        :node="containerOf(node)!"
                        :row="row"
                        :record-link-key="recordLinkKey"
                        :identity-key="identityKey"
                        :open-in-new-tab="openInNewTab"
                        :tr="tr"
                        :on-record-link-click="onRecordLinkClick"
                    />
                    <div
                        v-else-if="columnOf(node)"
                        :data-oriel-col-key="columnOf(node)!.key"
                        :data-oriel-editable-cell="isEditableCell(columnOf(node)!) ? '' : undefined"
                    >
                        <OrielTableCellContent
                            :column="columnOf(node)!"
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

            <div v-if="(hasActions && actionsBeforeColumns !== true) || collapsible" class="flex shrink-0 items-center gap-1" data-slot="table-layout-actions" @click.stop>
                <OrielTableRowActions
                    v-if="hasActions && actionsBeforeColumns !== true"
                    :actions="recordActions ?? []"
                    :row-key="row._key"
                    :align="recordActionsAlignment"
                    :hidden-actions="row._hiddenActions"
                    :action-urls="row._actionUrls"
                    :action-props="row._actionProps"
                />
                <!--
                  text-foreground, not text-muted-foreground: this is a control, and the muted
                  token measures 4.34:1 on the muted surface a row sits on, which axe fails at
                  14px.
                -->
                <button
                    v-if="collapsible"
                    type="button"
                    class="inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm text-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    data-slot="table-row-details-toggle"
                    :aria-expanded="expanded"
                    :aria-controls="regionId"
                    @click="expanded = !expanded"
                >
                    {{ tr("toggleRowDetails", "Details") }}
                    <ChevronDown class="size-4 transition-transform" :class="expanded ? 'rotate-180' : undefined" />
                </button>
            </div>
        </div>

        <!--
          v-show rather than v-if: the region must exist for aria-controls to resolve, and a
          disclosure whose target appears only once opened announces nothing on the frame it
          opens.
        -->
        <OrielTableContainer
            v-if="collapsible"
            v-show="expanded"
            :node="collapsible"
            :region-id="regionId"
            :row="row"
            :record-link-key="recordLinkKey"
            :identity-key="identityKey"
            :open-in-new-tab="openInNewTab"
            :tr="tr"
            :on-record-link-click="onRecordLinkClick"
        />
    </div>
</template>
