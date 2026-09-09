<script setup lang="ts">
import { router } from "@inertiajs/vue3";
import { Bookmark, Trash2 } from "@lucide/vue";
import { computed, ref } from "vue";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { TableTr } from "@/lib/tableTranslations";
import type { SavedViewItem, TableSavedViews } from "@/composables/orielTableState";

// The saved views picker (ADR-0069): the list, the apply, the save affordance
// and the per-view delete. Non-modal for the same axe reason the column manager
// is: the trigger stays in the tab order and the overlay does not aria-hidden
// the toolbar it sits in.
//
// EVERY PRIMITIVE HERE IS ALREADY VENDORED. The one thing that did not exist
// anywhere in the tree was a name-entry affordance, and it is a plain vendored
// Input inside a vendored Dialog rather than anything new.
const props = defineProps<{
    savedViews: TableSavedViews;
    canPersistColumns: boolean;
    columnState: () => { order: string[]; hidden: string[] };
    applyView: (key: string) => void;
    clearView: () => void;
    tr: TableTr;
}>();

const items = computed<SavedViewItem[]>(() => props.savedViews.items ?? []);
const active = computed(() => props.savedViews.active ?? "");
const activeItem = computed(() => items.value.find((item) => item.key === active.value));

const saving = ref(false);
const label = ref("");
const includeColumns = ref(false);
const processing = ref(false);

// The trigger reads the applied view's name once one is applied, because "Views"
// tells a reader nothing about what they are looking at and the name is the whole
// point of the feature.
const triggerLabel = computed(() => activeItem.value?.label ?? props.tr("savedViews", "Views"));

/**
 * The apply is a NAVIGATION, and the radio group is only the affordance for it.
 * Selecting the already-active view is a no-op rather than a redundant visit.
 */
function onSelect(key: string): void {
    if (key !== active.value) {
        props.applyView(key);
    }
}

/**
 * Saving posts to the app's own endpoint with the table's live query string
 * RIDING ALONG on the URL (ADR-0022), which is what lets the server capture the
 * state the reader is actually looking at through its own resolvers. The body
 * carries only what the server cannot know: the name, and the reader's column
 * state when the view is to keep it, since that lives in their localStorage and
 * has never been near the server.
 *
 * An ordinary Inertia visit rather than the non-visit seam, deliberately. Saving
 * a view is an infrequent, deliberate act whose whole point is that the page
 * comes back showing the new view in the list, so a full round trip means there
 * is no second copy of the list to reconcile and no new failure vocabulary.
 */
function save(): void {
    const endpoint = props.savedViews.save;

    if (endpoint === undefined || label.value.trim() === "") {
        return;
    }

    const payload: Record<string, string | { order: string[]; hidden: string[] }> = { label: label.value.trim() };

    if (includeColumns.value) {
        payload.columns = props.columnState();
    }

    router.visit(endpoint.url + window.location.search, {
        method: (endpoint.method ?? "post") as "post" | "put" | "patch",
        data: payload,
        preserveScroll: true,
        onStart: () => {
            processing.value = true;
        },
        onFinish: () => {
            processing.value = false;
        },
        onSuccess: () => {
            saving.value = false;
            label.value = "";
            includeColumns.value = false;
        },
    });
}

/**
 * The `{key}` placeholder is substituted client side, the same convention a
 * modal prefill URL uses (ADR-0021). Whether this reader may delete this view is
 * the SERVER's answer, not this component's: the control is offered and the
 * boundary refuses, which is why a shared view someone else owns shows a delete
 * that answers 403 rather than a hidden control that lies about why.
 */
function remove(key: string): void {
    const endpoint = props.savedViews.delete;

    if (endpoint === undefined) {
        return;
    }

    router.visit(endpoint.url.replaceAll("{key}", encodeURIComponent(key)), {
        method: (endpoint.method ?? "delete") as "delete" | "post",
        preserveScroll: true,
    });
}
</script>

<template>
    <DropdownMenu :modal="false">
        <DropdownMenuTrigger as-child>
            <Button
                variant="outline"
                data-slot="table-saved-views-trigger"
                :data-active-view="active || undefined"
                :title="props.tr('savedViews', 'Views')"
            >
                <Bookmark class="size-4" />
                <span class="max-w-40 truncate">{{ triggerLabel }}</span>
            </Button>
        </DropdownMenuTrigger>
        <!-- The vendored content sizes itself to the TRIGGER
        (`w-(--reka-dropdown-menu-trigger-width)`), and that is wrong here: a row
        carries a label, up to two badges and a delete control, so at the trigger's
        width the labels crushed to "Te…" and "U…". Found by the rule 3(b) visual
        pass, not by a test, because presence assertions pass happily on an
        unusable picker. Bounded on the other side too, so it cannot exceed a
        narrow viewport. -->
        <DropdownMenuContent
            align="end"
            data-slot="table-saved-views"
            class="w-auto min-w-64 max-w-[calc(100vw-2rem)]"
        >
            <!-- The label sits INSIDE the radio group, and that placement is the
            whole of a critical accessibility fix rather than a tidy-up. reka's
            MenuGroup renders `aria-labelledby` unconditionally, pointing at an id
            that only a MenuLabel inside the same group ever puts on an element;
            with the label as a sibling the idref dangled, so the group had no
            accessible name and axe raised a critical `aria-valid-attr-value`. It
            went unseen for the life of ADR-0069 because a dangling idref is
            reported as needs-review, which the gate could not read until now. -->
            <DropdownMenuRadioGroup :model-value="active">
                <DropdownMenuLabel>{{ props.tr('savedViews', 'Views') }}</DropdownMenuLabel>
                <div v-for="item in items" :key="item.key" class="flex items-center gap-1">
                    <DropdownMenuRadioItem
                        :value="item.key"
                        class="min-w-0 flex-1"
                        data-slot="table-saved-view"
                        :data-view-key="item.key"
                        @select.prevent="onSelect(item.key)"
                    >
                        <span class="truncate">{{ item.label }}</span>
                        <Badge v-if="item.default" variant="secondary" class="ms-2">
                            {{ props.tr('savedViewDefault', 'Default') }}
                        </Badge>
                        <Badge v-if="item.shared" variant="outline" class="ms-2">
                            {{ props.tr('savedViewShared', 'Shared') }}
                        </Badge>
                    </DropdownMenuRadioItem>
                    <!-- A DropdownMenuItem rather than a Button, and this is a
                    correctness fix rather than a style choice: `role="menu"`
                    permits only menu-item children, so a plain <button> inside
                    the content fails axe's aria-required-children at the CRITICAL
                    level. The open-state scan caught it, which is exactly why the
                    ADR-0009 gate scans open widgets and not only default renders. -->
                    <DropdownMenuItem
                        v-if="props.savedViews.delete !== undefined"
                        class="size-7 shrink-0 justify-center p-0"
                        data-slot="table-saved-view-delete"
                        :data-view-key="item.key"
                        :aria-label="props.tr('savedViewDelete', 'Delete :label').replaceAll(':label', item.label)"
                        @select.prevent="remove(item.key)"
                    >
                        <Trash2 class="size-3.5 shrink-0" />
                    </DropdownMenuItem>
                </div>
            </DropdownMenuRadioGroup>
            <template v-if="props.savedViews.save !== undefined || active !== ''">
                <DropdownMenuSeparator />
                <DropdownMenuItem
                    v-if="active !== ''"
                    data-slot="table-saved-views-clear"
                    @select="props.clearView()"
                >
                    {{ props.tr('savedViewsClear', 'Clear view') }}
                </DropdownMenuItem>
                <DropdownMenuItem
                    v-if="props.savedViews.save !== undefined"
                    data-slot="table-saved-views-save"
                    @select="saving = true"
                >
                    {{ props.tr('savedViewsSave', 'Save current view') }}
                </DropdownMenuItem>
            </template>
        </DropdownMenuContent>
    </DropdownMenu>

    <Dialog v-model:open="saving">
        <DialogContent data-slot="table-saved-view-dialog">
            <DialogHeader>
                <DialogTitle>{{ props.tr('savedViewsSaveHeading', 'Save this view') }}</DialogTitle>
                <DialogDescription>
                    {{ props.tr('savedViewsSaveLabel', 'Name') }}
                </DialogDescription>
            </DialogHeader>
            <div class="text-foreground grid gap-2">
                <Label for="oriel-saved-view-label">{{ props.tr('savedViewsSaveLabel', 'Name') }}</Label>
                <Input
                    id="oriel-saved-view-label"
                    v-model="label"
                    data-slot="table-saved-view-label"
                    autocomplete="off"
                    @keydown.enter.prevent="save()"
                />
                <div v-if="props.canPersistColumns" class="flex items-center gap-2">
                    <Checkbox
                        id="oriel-saved-view-columns"
                        v-model="includeColumns"
                        data-slot="table-saved-view-columns"
                    />
                    <Label for="oriel-saved-view-columns" class="text-muted-foreground font-normal">
                        {{ props.tr('savedViewsSaveColumns', 'Include my column layout') }}
                    </Label>
                </div>
            </div>
            <DialogFooter>
                <Button variant="outline" data-slot="table-saved-view-cancel" @click="saving = false">
                    {{ props.tr('savedViewsSaveCancel', 'Cancel') }}
                </Button>
                <Button
                    data-slot="table-saved-view-confirm"
                    :disabled="processing || label.trim() === ''"
                    @click="save()"
                >
                    {{ props.tr('savedViewsSaveConfirm', 'Save view') }}
                </Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>
</template>
