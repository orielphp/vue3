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

// The A1-right-slot column manager (ADR-0025): visibility checkboxes for the
// toggleable columns and a reset. Reordering is a header interaction (the grip
// handle), not part of this dropdown, matching the ADR-0025 D2 divergence from
// Filament's in-dropdown reorder. Non-modal so the trigger stays in the tab
// order and the overlay does not aria-hidden the toolbar (the axe pattern the
// bulk-actions menu already follows).
//
// ADR-0082 adds the chrome around it: a staged mode behind an Apply control
// (the DEFAULT since that record, matching v5 and breaking what shipped
// before), a modal layout beside the dropdown, the reset's position, the
// list's own column count, and the trigger's icon.
const props = defineProps<{
    columns: { key: string; label?: string }[];
    isHidden: (key: string) => boolean;
    toggle: (key: string) => void;
    reset: () => void;
    tr: TableTr;
    /** ADR-0082's manager chrome, absent entirely on a table that set none. */
    chrome?: {
        deferred?: boolean;
        layout?: string;
        resetPosition?: string;
        columns?: number | Record<string, number>;
        triggerIcon?: string;
    };
}>();

const chrome = computed(() => props.chrome ?? {});

// Deferred is the DEFAULT since ADR-0082, so the wire carries only the opt-out
// and an absent key means staged. That polarity is the server's canonical form
// rather than a convenience: `deferred: false` is the departure.
const deferred = computed(() => chrome.value.deferred !== false);
const asModal = computed(() => chrome.value.layout === "modal");
// Footer is Oriel's default (a recorded divergence from v5's header: the reset
// has sat beneath the toggles since ADR-0025), so the wire carries only the
// header opt-in and an absent key means footer.
const resetInFooter = computed(() => chrome.value.resetPosition !== "header");
const triggerIcon = computed(() => (chrome.value.triggerIcon === undefined ? null : resolveIcon(chrome.value.triggerIcon)));

// The manager's own list grid, meaningful in the modal layout alone (the server
// refuses the pair otherwise), over the shared ADR-0028 grid vocabulary.
const listClasses = computed(() => (chrome.value.columns === undefined ? [] : gridColumnsClasses(chrome.value.columns, 1)));

/**
 * The STAGED set, which is what makes this deferred rather than instant: while
 * the surface is open the reader's clicks land here, and Apply replays them
 * onto the real state in one go. Keyed by column, holding the hidden-ness the
 * reader asked for, and seeded from the live state each time the surface opens
 * so a dismissal discards rather than half-applies.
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

// Apply walks the staged set and toggles only what actually differs, so the one
// real state change is the reader's whole intent rather than a replay of every
// column they happened to click twice.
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
    <!-- The MODAL layout (ADR-0082). The body is the same list of toggles the
    dropdown draws; what the modal buys is room, which is why the list's own
    column count is refused outside it. -->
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

            <!-- The header position for the reset. Both layouts honour it, and
            the modal branch carried only the footer one until the rule-3 pass
            found a table asking for the header and getting no reset at all. -->
            <Button
                v-if="!resetInFooter"
                variant="ghost"
                size="sm"
                class="w-fit"
                data-slot="table-column-manager-reset"
                @click="onReset"
            >
                {{ resetLabel }}
            </Button>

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

            <DialogFooter>
                <Button
                    v-if="resetInFooter"
                    variant="ghost"
                    size="sm"
                    data-slot="table-column-manager-reset"
                    @click="onReset"
                >
                    {{ resetLabel }}
                </Button>
                <Button v-if="deferred" size="sm" data-slot="table-column-manager-apply" @click="apply">
                    {{ applyLabel }}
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
                <DropdownMenuItem
                    v-if="resetInFooter"
                    data-slot="table-column-manager-reset"
                    @select="onReset()"
                >
                    {{ resetLabel }}
                </DropdownMenuItem>
                <DropdownMenuItem v-if="deferred" data-slot="table-column-manager-apply" @select="apply()">
                    {{ applyLabel }}
                </DropdownMenuItem>
            </template>
        </DropdownMenuContent>
    </DropdownMenu>
</template>
