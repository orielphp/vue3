<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { SlidersHorizontal } from "@lucide/vue";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog";
import {
    DropdownMenu,
    DropdownMenuCheckboxItem,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { gridColumnsClasses } from "@/lib/gridClasses";
import { resolveIcon } from "@/lib/iconRegistry";
import type { TableTr } from "@/lib/tableTranslations";

// The column manager: visibility checkboxes for the toggleable columns and a reset. Reordering is
// a header interaction (the grip), not part of this dropdown, a divergence from v5's in-dropdown
// reorder. Non-modal so the trigger stays in the tab order and the overlay does not aria-hide the
// toolbar. Its chrome: a staged mode behind an Apply control (the default, as in v5), a modal
// layout beside the dropdown, the reset's position, the list's column count, and the trigger's
// icon.
const props = defineProps<{
    columns: { key: string; label?: string }[];
    isHidden: (key: string) => boolean;
    toggle: (key: string) => void;
    reset: () => void;
    tr: TableTr;
    /** The manager chrome, absent on a table that set none. */
    chrome?: {
        deferred?: boolean;
        layout?: string;
        resetPosition?: string;
        columns?: number | Record<string, number>;
        triggerIcon?: string;
    };
}>();

const chrome = computed(() => props.chrome ?? {});

// Staged is the default, so the wire carries only the opt-out, `deferred: false`, and an absent
// key means staged.
const deferred = computed(() => chrome.value.deferred !== false);
const asModal = computed(() => chrome.value.layout === "modal");
// Header is the default, v5's, so the wire carries only the footer opt-in.
const resetInFooter = computed(() => chrome.value.resetPosition === "footer");
const triggerIcon = computed(() => (chrome.value.triggerIcon === undefined ? null : resolveIcon(chrome.value.triggerIcon)));

// The manager's list grid, meaningful in the modal layout alone (the server refuses it otherwise),
// over the shared grid vocabulary.
const listClasses = computed(() => (chrome.value.columns === undefined ? [] : gridColumnsClasses(chrome.value.columns, 1)));

/**
 * The staged set, which makes this deferred rather than instant: while the surface is open the
 * reader's clicks land here, and Apply replays them onto the real state at once. Keyed by column,
 * holding the requested hidden-ness, and seeded from live state each time the surface opens so a
 * dismissal discards rather than half-applies.
 */
const staged = ref(new Map<string, boolean>());
const open = ref(false);

watch(open, (isOpen) => {
    if (isOpen) {
        staged.value = new Map(props.columns.map((column) => [column.key, props.isHidden(column.key)]));
    }
});

function isChecked(key: string): boolean {
    if (!deferred.value) {
        return !props.isHidden(key);
    }

    return !(staged.value.get(key) ?? props.isHidden(key));
}

function onToggle(key: string): void {
    if (!deferred.value) {
        props.toggle(key);

        return;
    }

    const next = new Map(staged.value);
    next.set(key, !(next.get(key) ?? props.isHidden(key)));
    staged.value = next;
}

// Apply toggles only what differs, so the one real state change is the reader's whole intent
// rather than a replay of every column clicked twice.
function apply(): void {
    for (const [key, hidden] of staged.value) {
        if (hidden !== props.isHidden(key)) {
            props.toggle(key);
        }
    }

    open.value = false;
}

function onReset(): void {
    props.reset();

    if (deferred.value) {
        staged.value = new Map(props.columns.map((column) => [column.key, props.isHidden(column.key)]));
    }
}

function toggleAria(column: { key: string; label?: string }): string {
    return props.tr("toggleColumn", "Toggle :label").replaceAll(":label", column.label ?? column.key);
}

const managerLabel = computed(() => props.tr("columnManager", "Columns"));
const resetLabel = computed(() => props.tr("columnManagerReset", "Reset to default"));
const applyLabel = computed(() => props.tr("filtersApply", "Apply"));
</script>

<template>
    <!--
      The modal layout. The body is the dropdown's list of toggles; what the modal buys is room,
      which is why the list's column count is refused outside it.
    -->
    <Dialog v-if="asModal" v-model:open="open">
        <DialogTrigger as-child>
            <Button variant="outline" size="icon" data-slot="table-column-manager-trigger" :aria-label="managerLabel" :title="managerLabel">
                <component :is="triggerIcon ?? SlidersHorizontal" class="size-4" />
            </Button>
        </DialogTrigger>
        <DialogContent data-slot="table-column-manager" class="sm:max-w-lg">
            <DialogHeader>
                <DialogTitle>{{ managerLabel }}</DialogTitle>
                <DialogDescription class="sr-only">{{ managerLabel }}</DialogDescription>
            </DialogHeader>

            <div class="grid gap-2" :class="listClasses">
                <label
                    v-for="column in props.columns"
                    :key="column.key"
                    class="flex items-center gap-2 text-sm"
                    data-slot="table-column-toggle"
                    :data-column-key="column.key"
                >
                    <Checkbox
                        :model-value="isChecked(column.key)"
                        :aria-label="toggleAria(column)"
                        @update:model-value="onToggle(column.key)"
                    />
                    {{ column.label ?? column.key }}
                </label>
            </div>

            <!--
              Apply, then Reset: v5's footer order, and the filter form's. The modal always puts
              its reset here whatever the position says, as v5's modal does; the server refuses a
              position on this layout.
            -->
            <DialogFooter>
                <Button v-if="deferred" size="sm" data-slot="table-column-manager-apply" @click="apply">
                    {{ applyLabel }}
                </Button>
                <Button
                    variant="ghost"
                    size="sm"
                    data-slot="table-column-manager-reset"
                    @click="onReset"
                >
                    {{ resetLabel }}
                </Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>

    <DropdownMenu v-else v-model:open="open" :modal="false">
        <DropdownMenuTrigger as-child>
            <Button variant="outline" size="icon" data-slot="table-column-manager-trigger" :aria-label="managerLabel" :title="managerLabel">
                <component :is="triggerIcon ?? SlidersHorizontal" class="size-4" />
            </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" data-slot="table-column-manager">
            <DropdownMenuLabel>{{ managerLabel }}</DropdownMenuLabel>
            <DropdownMenuItem
                v-if="!resetInFooter"
                data-slot="table-column-manager-reset"
                @select="onReset()"
            >
                {{ resetLabel }}
            </DropdownMenuItem>
            <DropdownMenuSeparator v-if="!resetInFooter" />
            <DropdownMenuCheckboxItem
                v-for="column in props.columns"
                :key="column.key"
                :model-value="isChecked(column.key)"
                :aria-label="toggleAria(column)"
                data-slot="table-column-toggle"
                :data-column-key="column.key"
                @update:model-value="onToggle(column.key)"
                @select.prevent
            >
                {{ column.label ?? column.key }}
            </DropdownMenuCheckboxItem>
            <template v-if="resetInFooter || deferred">
                <DropdownMenuSeparator />
                <DropdownMenuItem v-if="deferred" data-slot="table-column-manager-apply" @select="apply()">
                    {{ applyLabel }}
                </DropdownMenuItem>
                <DropdownMenuItem
                    v-if="resetInFooter"
                    data-slot="table-column-manager-reset"
                    @select="onReset()"
                >
                    {{ resetLabel }}
                </DropdownMenuItem>
            </template>
        </DropdownMenuContent>
    </DropdownMenu>
</template>
