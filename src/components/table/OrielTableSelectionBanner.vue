<script setup lang="ts">
import { computed } from "vue";
import { Button } from "@/components/ui/button";
import type { TableTr } from "../../lib/tableTranslations";

// The selection summary strip directly above the table (ADR-0020): the live
// count on the left and the clear control on the right, mirroring Filament's
// placement. The parent mounts it only once a selection exists, so count is
// always at least one. The count template is interpolated client side, the
// ADR-0019 D6 :count precedent.
const props = defineProps<{
    count: number;
    clearSelection: () => void;
    tr: TableTr;
}>();

const selectedLabel = computed(() =>
    props.tr("selectedCount", ":count selected").replaceAll(":count", String(props.count)),
);
</script>

<template>
    <div
        data-slot="table-selection"
        class="mb-2 flex items-center justify-between gap-2 rounded-md border bg-muted/40 px-3 py-2 text-sm"
    >
        <span data-slot="table-selection-count" class="text-muted-foreground">{{ selectedLabel }}</span>
        <Button variant="ghost" size="sm" data-slot="table-clear-selection" @click="props.clearSelection">
            {{ props.tr('clearSelection', 'Clear selection') }}
        </Button>
    </div>
</template>
