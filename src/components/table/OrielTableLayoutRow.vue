<script setup lang="ts">
import { ChevronDown } from "@lucide/vue";
import { computed, ref, useId } from "vue";
import { Checkbox } from "@/components/ui/checkbox";
import { isEditableCell, type WrappableRow } from "@/lib/cellWrapper";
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
 * One record in columns-layout mode (ADR-0034 L1).
 *
 * The shape mirrors v5's `fi-ta-record` exactly, and the chrome placement is
 * the substance of that: the selection checkbox is a SIBLING before the
 * content, the record actions are a SIBLING after it, and the collapse chevron
 * sits with them. Nothing interactive is nested inside the content region.
 *
 * There is no <table>, no <tr>, and no <td> here, so there is no cell count to
 * assert: v5 leaves the table element entirely in this mode, and a card list is
 * not tabular data. Geometry assertions therefore target the row's INTERNAL
 * layout (a Split's painted axis, a Stack's resolved gap) rather than any
 * relationship to a header that does not exist.
 *
 * Where Oriel diverges: v5 wraps the whole layout tree in one <a> when
 * recordUrl is set, which puts every url()-bearing cell inside a second anchor
 * and produces the nested <a> HTML5 forbids. Oriel keeps ADR-0033's rule
 * instead, DESCENDING to the first eligible text child and anchoring only that
 * cell, so the nesting stays unrepresentable at any depth.
 */
const props = defineProps<{
    nodes: LayoutNode[];
    row: WrappableRow;
    recordLinkKey?: string;
    identityKey?: string;
    openInNewTab?: boolean;
    hasSelection?: boolean;
    // ADR-0071's RecordActionsPosition, narrowed to the ONE case that means
    // anything in this mode. v5's default here is `after-content`, which is what
    // this row already did; `before-columns` is the case its own view still
    // honours, as an ordering class on the actions block
    // (`index.blade.php:1349`, v5.7.6). The two cell positions are refused at
    // construction, so they cannot arrive.
    actionsBeforeColumns?: boolean;
    isSelected?: boolean;
    recordActions?: RowActionNode[];
    /** The wire's `recordActionsAlignment`, passed to the actions row. */
    recordActionsAlignment?: string;
    tr: TableTr;
    onToggleSelect: (key: string) => void;
    onRecordLinkClick: (event: MouseEvent, url: string | undefined) => void;
    onRowClick: (event: MouseEvent, row: WrappableRow) => void;
}>();

const collapsible = computed(() => findCollapsibleContainer(props.nodes));

// The content region is everything except the disclosed container, which
// renders below the row's chrome instead of inline with it.
const contentNodes = computed(() => props.nodes.filter((node) => node !== collapsible.value));

const expanded = ref(collapsible.value?.collapsed !== true);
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
        class="flex flex-col gap-3 border-b border-border px-2 py-4 last:border-b-0 data-[state=selected]:bg-muted/40 data-[state=selected]:inset-shadow-[2px_0_0_0_var(--primary)] rtl:data-[state=selected]:inset-shadow-[-2px_0_0_0_var(--primary)]"
        :class="row._url !== undefined ? 'cursor-pointer hover:bg-muted dark:hover:bg-muted/50' : undefined"
        @click="onRowClick($event, row)"
    >
        <div class="flex items-start gap-3">
            <!--
              Sibling, not nested: a checkbox inside the content region would sit
              inside whatever anchor the descent chose. v5 places it here too.
            -->
            <Checkbox
                v-if="hasSelection"
                :model-value="isSelected"
                :aria-label="tr('selectRow', 'Select row')"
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
                />
                <!--
                  text-foreground, not text-muted-foreground: this is a control,
                  and the muted token measures 4.34:1 against the muted surface a
                  row sits on, which axe fails at 14px. The row-action buttons
                  beside it already resolve to the same full-contrast foreground.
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
          v-show rather than v-if: the region has to exist in the DOM for
          aria-controls to resolve to it, and a disclosure whose target appears
          only once opened announces nothing on the frame it is opened.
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
