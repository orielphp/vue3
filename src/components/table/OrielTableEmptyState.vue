<script setup lang="ts">
import { computed } from "vue";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import { Button } from "@/components/ui/button";
import { resolveIcon } from "@/lib/iconRegistry";
import type { TableTranslations } from "@/lib/tableTranslations";
import type { OrielNode } from "@/protocol";

/**
 * A table's empty state, in both rendering modes (ADR-0082).
 *
 * Extracted at its second consumer rather than its first: the headed table and
 * the ADR-0034 columns-layout mode each carried a byte-identical copy of this
 * block, and the icon and the actions would have been written twice. That is
 * the ADR-0016 rule for an internal child component, and the two copies are
 * exactly the drift it exists to stop.
 *
 * The FILTERED state is deliberately not the author's. When a search or a
 * filter is what emptied the table, the reader needs the way back rather than
 * the table's "nothing here yet" copy, so that branch keeps its own words and
 * its reset control and ignores every author-set member below.
 */
const props = defineProps<{
    isFiltered: boolean;
    heading?: string;
    description?: string;
    /** A curated-registry icon name (ADR-0024 D3), drawn above the heading. */
    icon?: string;
    /** Ordinary Action nodes, drawn under the description. */
    actions?: OrielNode[];
    tr: (key: keyof TableTranslations, fallback: string) => string;
    onReset: () => void;
}>();

// The icon is decorative: the heading beneath it carries the meaning, so a
// screen reader that announced both would say the same thing twice. This is
// the ADR-0024 IconColumn treatment, unchanged.
const icon = computed(() => (props.icon === undefined ? null : resolveIcon(props.icon)));

const actions = computed<OrielNode[]>(() => props.actions ?? []);
</script>

<template>
    <div v-if="isFiltered" class="flex flex-col items-center gap-2 text-center" data-slot="table-empty-filtered">
        <p class="font-medium">{{ tr('filteredEmptyHeading', 'No records match') }}</p>
        <p class="text-sm text-muted-foreground">
            {{ tr('filteredEmptyDescription', 'No records match your search or filters. Reset them to see every record.') }}
        </p>
        <Button data-slot="table-reset-filters" variant="outline" size="sm" @click="onReset">
            {{ tr('filteredEmptyReset', 'Reset') }}
        </Button>
    </div>
    <div v-else class="flex flex-col items-center gap-1 text-center" data-slot="table-empty-state">
        <component
            :is="icon"
            v-if="icon"
            class="mb-2 size-8 text-muted-foreground"
            aria-hidden="true"
            data-slot="table-empty-icon"
        />
        <p class="font-medium">{{ heading ?? "No records" }}</p>
        <p v-if="description" class="text-sm text-muted-foreground">
            {{ description }}
        </p>
        <div v-if="actions.length > 0" class="mt-3 flex flex-wrap items-center justify-center gap-2" data-slot="table-empty-actions">
            <OrielNodeRenderer v-for="(action, index) in actions" :key="index" :node="action" />
        </div>
    </div>
</template>
