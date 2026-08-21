<script setup lang="ts">
import { TriangleAlert } from "@lucide/vue";
import { computed } from "vue";
import type { TableTr } from "@/lib/tableTranslations";
import type { TableSavedViews } from "@/composables/orielTableState";
import type { TableTranslations } from "@/lib/tableTranslations";

// The D2 drift contract's SURFACE (ADR-0069). Filament v5 has no counterpart:
// its filters iterate the declared list so a dead key is never read, its dead
// sort falls through to defaultSort, and nothing anywhere tells the reader. This
// strip is the one place Oriel goes past v5 on this feature, and it exists
// because a named object raises the stakes: with a bookmark the reader typed the
// URL themselves, and with a view they trusted a name.
//
// A strip above the table rather than a toast, because it describes the state of
// what they are looking at for as long as they look at it, and a toast that has
// faded cannot answer "why is this view showing everything".
const props = defineProps<{
    savedViews: TableSavedViews;
    tr: TableTr;
}>();

// The wire carries family KEYS, and the labels are a map beside them, so nothing
// here parses English and a test asserts the keys rather than a sentence.
const FAMILY_KEYS: Record<string, keyof TableTranslations> = {
    sort: "savedViewFamilySort",
    group: "savedViewFamilyGroup",
    search: "savedViewFamilySearch",
    column_search: "savedViewFamilyColumnSearch",
    filter: "savedViewFamilyFilter",
    per_page: "savedViewFamilyPerPage",
};

const FAMILY_FALLBACKS: Record<string, string> = {
    sort: "sorting",
    group: "grouping",
    search: "search",
    column_search: "column search",
    filter: "filters",
    per_page: "page size",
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
            const key = FAMILY_KEYS[family];

            return key === undefined ? family : props.tr(key, FAMILY_FALLBACKS[family] ?? family);
        })
        .join(", ");

    return props
        .tr("savedViewUnresolved", 'Parts of ":label" no longer apply and were skipped: :families.')
        .replaceAll(":label", activeLabel.value)
        .replaceAll(":families", families);
});
</script>

<template>
    <!-- role="status" rather than "alert": the reader is being told why their
         view is not doing what its name says, which is information about the
         page they just loaded, not an interruption. -->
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
