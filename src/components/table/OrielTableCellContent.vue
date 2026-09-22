<script setup lang="ts">
import { cellUrl, isEditableCell, wrapperFor, type WrappableColumn, type WrappableRow } from "@/lib/cellWrapper";
import type { TableTranslations } from "@/lib/tableTranslations";
import OrielTableCell from "@/components/table/OrielTableCell.vue";
import OrielTableCellAction from "@/components/table/OrielTableCellAction.vue";
import OrielTableEditableCell from "@/components/table/OrielTableEditableCell.vue";

/**
 * One cell's content and the single wrapper it earns (ADR-0033 L1/L2).
 *
 * Extracted from OrielTable when ADR-0034 L1 added a second rendering mode:
 * the headed table renders this inside a <td>, columns-layout mode renders it
 * inside a container tree, and both go through the one wrapperFor() decision.
 * The alternative was a copy of four mutually exclusive branches in the layout
 * template, which is how a structural guarantee turns into a convention.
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
    /** Same-tab row navigation, intercepted for an Inertia visit by the table. */
    onRecordLinkClick: (event: MouseEvent, url: string | undefined) => void;
}>();

/**
 * The row's identity for a composed accessible name (ADR-0033 C1). A table of
 * switches announced as fifteen identical "Featured" controls is unusable, so
 * each one is named "{column label}, {this row}".
 */
function rowIdentity(): string {
    const cell = props.identityKey === undefined ? undefined : props.row[props.identityKey];
    const raw = typeof cell === "object" && cell !== null && "value" in cell ? (cell as { value: unknown }).value : cell;

    return raw === null || raw === undefined || raw === "" ? props.row._key : String(raw);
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
      A real <button>, not a div with a click handler: focusability, Enter and
      Space activation, and the announced role all come from the platform. The
      action's label is the accessible name because the cell's own text (a date,
      a number) is often not one; the visible content stays the cell's value,
      matching what v5 renders.
    -->
    <OrielTableCellAction
        v-else-if="wrapperFor(column, row, recordLinkKey) === 'cell-action'"
        :action="column.action!"
        :row-key="row._key"
    >
        <OrielTableCell :column="column" :value="row[column.key]" :copy-label="tr('copy', 'Copy :label')" :copy-failed-label="tr('copyFailed', 'Could not copy to the clipboard.')" />
    </OrielTableCellAction>
    <a
        v-else-if="wrapperFor(column, row, recordLinkKey) === 'row-link'"
        :href="row._url"
        :target="openInNewTab ? '_blank' : undefined"
        :rel="openInNewTab ? 'noopener noreferrer' : undefined"
        data-slot="table-row-link"
        @click="onRecordLinkClick($event, row._url)"
    ><OrielTableCell :column="column" :value="row[column.key]" :copy-label="tr('copy', 'Copy :label')" :copy-failed-label="tr('copyFailed', 'Could not copy to the clipboard.')" /></a>
    <OrielTableCell v-else :column="column" :value="row[column.key]" :copy-label="tr('copy', 'Copy :label')" :copy-failed-label="tr('copyFailed', 'Could not copy to the clipboard.')" />
</template>
