<script setup lang="ts">
import { TriangleAlert } from "@lucide/vue";
import { computed } from "vue";
import { ownEntry } from "@/lib/ownEntry";
import type { TableTr } from "@/lib/tableTranslations";
import type { TableSavedViews } from "@/composables/orielTableState";
import type { TableTranslations } from "@/lib/tableTranslations";

// The drift contract's surface. v5 has no counterpart: dead filter keys are never read, a dead
// sort falls through to defaultSort, and nothing tells the reader. This strip goes past v5 because
// a named view raises the stakes: the reader trusted a name.
//
// A strip rather than a toast, because it describes the state of what they are looking at for as
// long as they look, and a faded toast cannot answer "why is this view showing everything".
const props = defineProps<{
    savedViews: TableSavedViews;
    tr: TableTr;
}>();

// The wire carries family keys, with labels in a map beside them, so nothing parses English and a
// test asserts keys rather than a sentence.
const FAMILY_KEYS: Record<string, keyof TableTranslations> = {
    sort: "savedViewFamilySort",
    group: "savedViewFamilyGroup",
    search: "savedViewFamilySearch",
    column_search: "savedViewFamilyColumnSearch",
    filter: "savedViewFamilyFilter",
    per_page: "savedViewFamilyPerPage",
    tab: "savedViewFamilyTab",
};

const FAMILY_FALLBACKS: Record<string, string> = {
    sort: "sorting",
    group: "grouping",
    search: "search",
    column_search: "column search",
    filter: "filters",
    per_page: "page size",
    tab: "tab",
};

const activeLabel = computed(
    () => (props.savedViews.items ?? []).find((item) => item.key === props.savedViews.active)?.label ?? "",
);

const message = computed<string | null>(() => {
    if (props.savedViews.unknown !== undefined) {
        return props.tr("savedViewUnknown", 'The view ":key" no longer exists, so nothing was applied.').replaceAll(
            ":key",
            props.savedViews.unknown,
        );
    }

    const unresolved = props.savedViews.unresolved ?? [];

    if (unresolved.length === 0) {
        return null;
    }

    const families = unresolved
        .map((family) => {
            const key = ownEntry(FAMILY_KEYS, family);

            return key === undefined ? family : props.tr(key, ownEntry(FAMILY_FALLBACKS, family) ?? family);
        })
        .join(", ");

    return props
        .tr("savedViewUnresolved", 'Parts of ":label" no longer apply and were skipped: :families.')
        .replaceAll(":label", activeLabel.value)
        .replaceAll(":families", families);
});
</script>

<template>
    <!--
      role="status" rather than "alert": it explains why the view is not doing what its name says,
      information about the page just loaded rather than an interruption.
    -->
    <div
        v-if="message !== null"
        role="status"
        data-slot="table-saved-view-notice"
        class="rounded-lg bg-muted/40 p-4 ring-1 ring-border ring-inset"
    >
        <p class="text-muted-foreground flex items-start gap-2">
            <TriangleAlert class="size-4 shrink-0" aria-hidden="true" />
            <span>{{ message }}</span>
        </p>
    </div>
</template>
