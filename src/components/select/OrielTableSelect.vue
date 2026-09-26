<script setup lang="ts">
// A ModalTableSelect's collapsed field and its slide-over: v5's value text or badge, its "Select"
// link or pencil button, and a modal drawn from the select action's own chrome around the table
// the action carries. Internal to OrielSelect, never registered.
import { computed, provide, ref, watch } from "vue";
import { SquarePen, X } from "@lucide/vue";
import { usePage } from "@inertiajs/vue3";
import OrielBadge from "@/components/OrielBadge.vue";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { OrielActionModal } from "@/composables/orielAction";
import { type OrielTableSelectContext, orielTableSelectKey } from "@/composables/orielTableSelect";
import { modalWidthClass } from "@/lib/modalWidth";
import type { OrielNode } from "@/protocol";

const props = defineProps<{
    action: OrielNode;
    name?: string;
    value?: string | number;
    valueLabel?: string;
    placeholder?: string;
    badge?: boolean;
    badgeColor?: string;
    disabled?: boolean;
    labelledBy?: string;
    describedBy?: string;
}>();

const emit = defineEmits<{ pick: [value: string | null, label: string | undefined] }>();

const modal = computed(() => (props.action.props?.modal ?? {}) as OrielActionModal);
const triggerLabel = computed(() => (props.action.props?.label as string | undefined) ?? "");
const heading = computed(() => modal.value.heading ?? triggerLabel.value);
const slideOver = computed(() => modal.value.slideOver === true);
const widthClass = computed(() => modalWidthClass(modal.value.width, slideOver.value));
const content = computed<OrielNode[]>(() => props.action.slots?.["modal-content"] ?? []);
const hasValue = computed(() => props.value !== undefined);

// The host's shared chrome, as OrielModalHost reads it; read defensively outside an Inertia page.
const page = usePage() as { props?: { oriel?: { modals?: { close?: string } } } } | undefined;
const closeLabel = computed(() => page?.props?.oriel?.modals?.close ?? "Close");

const open = ref(false);

// The selection while the modal is open, committed only by the submit, so a cancel keeps the value.
const pending = ref<string | null>(null);
const pendingLabel = ref<string | undefined>(undefined);

// A redraw that is not the table's own visit (a save, another table, a follow-up) shows the table's
// default state again, so its remembered parameters go with it.
const visits: OrielTableSelectContext["visits"] = { params: [], inFlight: false };

watch(
    () => props.action,
    () => {
        if (!visits.inFlight) {
            visits.params = [];
        }
    },
);

provide(orielTableSelectKey, {
    visits,
    initialKeys: () => (props.value === undefined ? [] : [String(props.value)]),
    changed: (keys, labels) => {
        const key = keys[0] ?? null;

        pending.value = key;
        pendingLabel.value = key === null ? undefined : (labels.get(key) ?? (key === String(props.value) ? props.valueLabel : undefined));
    },
});

function show(): void {
    pending.value = props.value === undefined ? null : String(props.value);
    pendingLabel.value = props.valueLabel;
    open.value = true;
}

function confirm(): void {
    emit("pick", pending.value, pendingLabel.value);
    open.value = false;
}

function guardEscape(event: Event): void {
    if (modal.value.closeByEscaping === false) {
        event.preventDefault();
    }
}

function guardClickAway(event: Event): void {
    if (modal.value.closeByClickingAway === false) {
        event.preventDefault();
    }
}
</script>

<template>
    <div
        role="group"
        :aria-labelledby="labelledBy"
        :aria-describedby="describedBy"
        class="flex min-h-9 flex-wrap items-center gap-2 text-sm"
        :data-oriel-table-select="name ?? ''"
    >
        <span v-if="hasValue" data-oriel-table-select-value>
            <OrielBadge v-if="badge" :color="badgeColor ?? 'primary'">{{ valueLabel ?? value }}</OrielBadge>
            <template v-else>{{ valueLabel ?? value }}</template>
        </span>
        <span v-else-if="placeholder" class="text-muted-foreground" data-oriel-table-select-placeholder>{{ placeholder }}</span>

        <!-- v5's trigger: a link while empty, a pencil button once filled; none while disabled. -->
        <template v-if="!disabled">
            <Button v-if="!hasValue" type="button" variant="link" class="h-auto p-0" data-oriel-table-select-trigger @click="show">
                {{ triggerLabel }}
                <SquarePen class="size-4" aria-hidden="true" />
            </Button>
            <Button
                v-else
                type="button"
                variant="ghost"
                size="icon-sm"
                :aria-label="triggerLabel"
                :title="triggerLabel"
                data-oriel-table-select-trigger
                @click="show"
            >
                <SquarePen class="size-4" aria-hidden="true" />
            </Button>
        </template>
    </div>

    <component :is="slideOver ? Sheet : Dialog" :open="open" @update:open="(value: boolean) => (open = value)">
        <component
            :is="slideOver ? SheetContent : DialogContent"
            :show-close-button="false"
            :class="[widthClass, 'shadow-lg', slideOver ? 'overflow-y-auto p-6' : '']"
            data-oriel-table-select-modal
            @escape-key-down="guardEscape"
            @interact-outside="guardClickAway"
        >
            <component
                :is="slideOver ? SheetHeader : DialogHeader"
                :class="[slideOver ? 'p-0' : '', modal.stickyHeader ? 'bg-background sticky top-0 z-10' : '']"
            >
                <component :is="slideOver ? SheetTitle : DialogTitle">{{ heading }}</component>
                <component :is="slideOver ? SheetDescription : DialogDescription" v-if="modal.description">{{ modal.description }}</component>
                <component :is="slideOver ? SheetDescription : DialogDescription" v-else class="sr-only">{{ heading }}</component>
            </component>

            <div class="flex min-w-0 flex-col gap-4" data-slot="modal-content">
                <OrielNodeRenderer v-for="(contentNode, index) in content" :key="contentNode.key ?? index" :node="contentNode" />
            </div>

            <div
                :class="['flex flex-wrap items-center gap-2', modal.stickyFooter ? 'bg-background sticky bottom-0 z-10 py-3' : '']"
                data-oriel-table-select-footer
            >
                <Button type="button" data-oriel-table-select-submit @click="confirm">{{ modal.submitLabel ?? triggerLabel }}</Button>
                <Button type="button" variant="outline" data-oriel-table-select-cancel @click="open = false">{{ modal.cancelLabel }}</Button>
            </div>

            <component :is="slideOver ? SheetClose : DialogClose" v-if="modal.closeButton !== false" as-child>
                <Button variant="ghost" size="icon-sm" class="absolute top-2 right-2" :aria-label="closeLabel">
                    <X class="size-4" />
                </Button>
            </component>
        </component>
    </component>
</template>
