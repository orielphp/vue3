<script setup lang="ts">
import { SlidersHorizontal } from "@lucide/vue";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuCheckboxItem,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { TableTr } from "@/lib/tableTranslations";

// The A1-right-slot column manager (ADR-0025): visibility checkboxes for the
// toggleable columns and a reset. Reordering is a header interaction (the grip
// handle), not part of this dropdown, matching the ADR-0025 D2 divergence from
// Filament's in-dropdown reorder. Non-modal so the trigger stays in the tab
// order and the overlay does not aria-hidden the toolbar (the axe pattern the
// bulk-actions menu already follows).
const props = defineProps<{
    columns: { key: string; label?: string }[];
    isHidden: (key: string) => boolean;
    toggle: (key: string) => void;
    reset: () => void;
    tr: TableTr;
}>();

function toggleAria(column: { key: string; label?: string }): string {
    return props.tr("toggleColumn", "Toggle :label").replaceAll(":label", column.label ?? column.key);
}
</script>

<template>
    <DropdownMenu :modal="false">
        <DropdownMenuTrigger as-child>
            <Button
                variant="outline"
                size="icon"
                data-slot="table-column-manager-trigger"
                :aria-label="props.tr('columnManager', 'Columns')"
                :title="props.tr('columnManager', 'Columns')"
            >
                <SlidersHorizontal class="size-4" />
            </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" data-slot="table-column-manager">
            <DropdownMenuLabel>{{ props.tr('columnManager', 'Columns') }}</DropdownMenuLabel>
            <DropdownMenuCheckboxItem
                v-for="column in props.columns"
                :key="column.key"
                :model-value="!props.isHidden(column.key)"
                :aria-label="toggleAria(column)"
                data-slot="table-column-toggle"
                :data-column-key="column.key"
                @update:model-value="props.toggle(column.key)"
                @select.prevent
            >
                {{ column.label ?? column.key }}
            </DropdownMenuCheckboxItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem data-slot="table-column-manager-reset" @select="props.reset()">
                {{ props.tr('columnManagerReset', 'Reset to default') }}
            </DropdownMenuItem>
        </DropdownMenuContent>
    </DropdownMenu>
</template>
