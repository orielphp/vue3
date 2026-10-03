<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { Check, Minus, SlidersHorizontal } from "@lucide/vue";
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
    DropdownMenuGroup,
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
// icon. A column group is one entry whose members nest beneath it, and its checkbox toggles every
// toggleable member at once, as v5's does.
const props = defineProps<{
    columns: { key: string; label?: string }[];
    /**
     * The column groups, by heading: the toggleable members' keys, which are the group's checkbox
     * to move, and how many members cannot be toggled, which stay drawn whatever the checkbox says.
     */
    groups?: { label: string; keys: string[]; pinned: number }[];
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

type ManagerColumn = { key: string; label?: string };
type ManagerItem = { id: string; group?: { label: string; pinned: number }; members: ManagerColumn[] };

// The list as drawn: a toggleable ungrouped column is an entry of its own, and a group's
// toggleable members are one entry under its heading. A group is whole in the order, so its
// members are adjacent here; a group with nothing toggleable has no entry, as an ungrouped column
// that cannot be toggled has none.
const items = computed<ManagerItem[]>(() => {
    const groupOf = new Map((props.groups ?? []).flatMap((group) => group.keys.map((key) => [key, group] as const)));
    const result: ManagerItem[] = [];

    for (const column of props.columns) {
        const group = groupOf.get(column.key);
        const last = result.at(-1);

        if (group === undefined) {
            result.push({ id: `column:${column.key}`, members: [column] });
        } else if (last?.group === group) {
            last.members.push(column);
        } else {
            result.push({ id: `group:${group.label}`, group, members: [column] });
        }
    }

    return result;
});

// v5's rule. A member that cannot be toggled stays drawn, so a group with every toggleable
// member off is still partly on, and reads as mixed rather than off.
function groupState(item: ManagerItem): boolean | "indeterminate" {
    const on = item.members.filter((column) => isChecked(column.key)).length;

    if (on === 0) {
        return (item.group?.pinned ?? 0) > 0 ? "indeterminate" : false;
    }

    return on === item.members.length ? true : "indeterminate";
}

// A mixed group turns fully on, a fully on group turns off, and an off group turns on: v5's
// toggleGroup(). Only the members that differ are toggled, so a member already there is not
// flipped back.
function onToggleGroup(item: ManagerItem): void {
    const next = groupState(item) === "indeterminate" ? true : !item.members.some((column) => isChecked(column.key));

    for (const column of item.members) {
        if (isChecked(column.key) !== next) {
            onToggle(column.key);
        }
    }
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
                <template v-for="item in items" :key="item.id">
                    <div v-if="item.group" class="grid gap-2" role="group" :aria-label="item.group.label" data-slot="table-column-group">
                        <label class="flex items-center gap-2 text-sm font-medium" data-slot="table-column-group-toggle">
                            <Checkbox
                                :model-value="groupState(item)"
                                :aria-label="toggleAria({ key: item.id, label: item.group.label })"
                                @update:model-value="onToggleGroup(item)"
                            >
                                <Minus v-if="groupState(item) === 'indeterminate'" class="size-3.5" />
                                <Check v-else class="size-3.5" />
                            </Checkbox>
                            {{ item.group.label }}
                        </label>
                        <label
                            v-for="column in item.members"
                            :key="column.key"
                            class="flex items-center gap-2 ps-6 text-sm"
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
                    <template v-else>
                        <label
                            v-for="column in item.members"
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
                    </template>
                </template>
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
            <template v-for="item in items" :key="item.id">
                <DropdownMenuGroup v-if="item.group" :aria-label="item.group.label" data-slot="table-column-group">
                    <DropdownMenuCheckboxItem
                        :model-value="groupState(item)"
                        :aria-label="toggleAria({ key: item.id, label: item.group.label })"
                        class="font-medium"
                        data-slot="table-column-group-toggle"
                        @update:model-value="onToggleGroup(item)"
                        @select.prevent
                    >
                        {{ item.group.label }}
                        <template #indicator-icon>
                            <Minus v-if="groupState(item) === 'indeterminate'" />
                            <Check v-else />
                        </template>
                    </DropdownMenuCheckboxItem>
                    <DropdownMenuCheckboxItem
                        v-for="column in item.members"
                        :key="column.key"
                        :model-value="isChecked(column.key)"
                        :aria-label="toggleAria(column)"
                        class="ps-6"
                        data-slot="table-column-toggle"
                        :data-column-key="column.key"
                        @update:model-value="onToggle(column.key)"
                        @select.prevent
                    >
                        {{ column.label ?? column.key }}
                    </DropdownMenuCheckboxItem>
                </DropdownMenuGroup>
                <template v-else>
                    <DropdownMenuCheckboxItem
                        v-for="column in item.members"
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
                </template>
            </template>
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
