<script setup lang="ts">
import { inject } from "vue";
import { cellUrl, isEditableCell, wrapperFor, type WrappableColumn, type WrappableRow } from "@/lib/cellWrapper";
import { recordActionNodeKey, recordLinkAttributesKey } from "@/lib/recordLink";
import type { TableTranslations } from "@/lib/tableTranslations";
import OrielAction from "@/components/OrielAction.vue";
import OrielTableCell from "@/components/table/OrielTableCell.vue";
import OrielTableCellAction from "@/components/table/OrielTableCellAction.vue";
import OrielTableEditableCell from "@/components/table/OrielTableEditableCell.vue";

/**
 * One cell's content and the single wrapper it earns. The headed table renders this inside a <td>
 * and columns-layout mode inside a container tree, both through the one wrapperFor() decision, so
 * the guarantee is structural rather than a convention.
 */
const props = defineProps<{
    column: WrappableColumn & { label?: string; type?: string };
    row: WrappableRow;
    /** The column whose cell carries the row anchor, or undefined when none is eligible. */
    recordLinkKey?: string;
    /** The column supplying the row's human identity for a composed control name. */
    identityKey?: string;
    openInNewTab?: boolean;
    tr: (key: keyof TableTranslations, fallback: string) => string;
    /** Same-tab row navigation, intercepted by the table for an Inertia visit. */
    onRecordLinkClick: (event: MouseEvent, url: string | undefined) => void;
}>();

// The table's raw bag for the row anchor, absent outside a table that set one.
const recordLinkAttributes = inject(recordLinkAttributesKey, undefined);
const recordActionNode = inject(recordActionNodeKey, () => undefined);

// The row link's look on a real button: no surface, the cell's own text.
const ROW_ACTION_CLASS =
    "h-auto w-auto justify-start border-0 bg-transparent dark:bg-transparent p-0 font-normal text-inherit shadow-none hover:bg-transparent dark:hover:bg-transparent";

/**
 * The row's identity for a composed accessible name: fifteen switches all announced "Featured" are
 * unusable, so each is named "{column label}, {this row}".
 */
function rowIdentity(): string {
    const cell = props.identityKey === undefined ? undefined : props.row[props.identityKey];
    const raw = typeof cell === "object" && cell !== null && "value" in cell ? (cell as { value: unknown }).value : cell;

    return raw === null || raw === undefined || raw === "" ? props.row._key : String(raw);
}

/**
 * A button over a cell is named by its action and the text it shows, so "View" on every row is
 * told apart and the visible text is in the name (WCAG 2.5.3); a label that already holds it
 * stands alone.
 */
function actionName(label: unknown): string | undefined {
    const cell = props.row[props.column.key];
    const raw = typeof cell === "object" && cell !== null && "value" in cell ? (cell as { value: unknown }).value : cell;
    const text = raw === null || raw === undefined ? "" : String(raw);

    if (typeof label !== "string") {
        return undefined;
    }

    return text === "" || label.includes(text) ? label : `${label}, ${text}`;
}

function cellAriaLabel(): string {
    return props
        .tr("editCell", ":label for :record")
        .replace(":label", props.column.label ?? props.column.key)
        .replace(":record", rowIdentity());
}
</script>

<template>
    <OrielTableEditableCell
        v-if="isEditableCell(column)"
        :column="column"
        :cell="row[column.key]"
        :row-key="row._key"
        :control-label="cellAriaLabel()"
        :saving-label="tr('editSaving', 'Saving')"
        :failed-label="tr('editFailed', 'Could not save :label').replace(':label', column.label ?? column.key)"
        :expired-label="tr('editExpired', 'Your session has expired. Reload the page and try again.')"
        :options-loading-label="tr('editOptionsLoading', 'Loading…')"
        :options-empty-label="tr('editOptionsEmpty', 'No options')"
        :options-no-results-label="tr('editOptionsNoResults', 'No results found')"
    />
    <a
        v-else-if="wrapperFor(column, row, recordLinkKey) === 'cell-link'"
        :href="cellUrl(column, row)"
        :target="column.urlInNewTab ? '_blank' : undefined"
        :rel="column.urlInNewTab ? 'noopener noreferrer' : undefined"
        class="underline-offset-4 hover:underline"
        data-slot="table-cell-link"
    ><OrielTableCell :column="column" :value="row[column.key]" :copy-label="tr('copy', 'Copy :label')" :copy-failed-label="tr('copyFailed', 'Could not copy to the clipboard.')" /></a>
    <!--
      A real <button>: focusability, Enter and Space and the announced role come from the
      platform. The action's label and the cell's text are the accessible name, since the cell's
      text (a date, a number) alone often is not one; the visible content stays the cell's value.
    -->
    <OrielTableCellAction
        v-else-if="wrapperFor(column, row, recordLinkKey) === 'cell-action'"
        :action="column.action!"
        :row-key="row._key"
        :content-name="actionName(column.action!.props?.label)"
    >
        <OrielTableCell :column="column" :value="row[column.key]" :copy-label="tr('copy', 'Copy :label')" :copy-failed-label="tr('copyFailed', 'Could not copy to the clipboard.')" />
    </OrielTableCellAction>
    <a
        v-else-if="wrapperFor(column, row, recordLinkKey) === 'row-link'"
        :href="row._url"
        :target="openInNewTab ? '_blank' : undefined"
        :rel="openInNewTab ? 'noopener noreferrer' : undefined"
        v-bind="recordLinkAttributes"
        data-slot="table-row-link"
        @click="onRecordLinkClick($event, row._url)"
    ><OrielTableCell :column="column" :value="row[column.key]" :copy-label="tr('copy', 'Copy :label')" :copy-failed-label="tr('copyFailed', 'Could not copy to the clipboard.')" /></a>
    <!--
      recordAction()'s keyboard path, as the row link's anchor is recordUrl()'s: a real <button>
      firing the row's action, named by the action's label and the cell's text. The row click finds
      this button.
    -->
    <span v-else-if="wrapperFor(column, row, recordLinkKey) === 'row-action' && recordActionNode(row)" data-slot="table-record-action" class="contents">
        <OrielAction :node="recordActionNode(row)!" :class="ROW_ACTION_CLASS" :content-name="actionName(recordActionNode(row)!.props?.label)">
            <template #content><OrielTableCell :column="column" :value="row[column.key]" :copy-label="tr('copy', 'Copy :label')" :copy-failed-label="tr('copyFailed', 'Could not copy to the clipboard.')" /></template>
        </OrielAction>
    </span>
    <OrielTableCell v-else :column="column" :value="row[column.key]" :copy-label="tr('copy', 'Copy :label')" :copy-failed-label="tr('copyFailed', 'Could not copy to the clipboard.')" />
</template>
