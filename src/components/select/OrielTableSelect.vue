<script setup lang="ts">
// A ModalTableSelect's collapsed field and its slide-over: v5's value text or badges, its "Select"
// link or pencil button, and a modal drawn from the select action's own chrome around the table
// the action carries. Under multiple() the value is a list and the trigger always a link, as in
// v5. Internal to OrielSelect, never registered.
import { computed, nextTick, provide, ref, watch } from "vue";
import { SquarePen, X } from "@lucide/vue";
import { usePage } from "@inertiajs/vue3";
import { toast } from "vue-sonner";
import OrielBadge from "@/components/OrielBadge.vue";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useInlineSides } from "@/composables/orielDirection";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { OrielActionModal } from "@/composables/orielAction";
import { messageFor, orielErrorMessages } from "@/composables/orielErrors";
import { type OrielTableSelectContext, orielTableSelectKey } from "@/composables/orielTableSelect";
import { graftLiveTables } from "@/lib/modalTables";
import { DIALOG_SCROLL, modalWidthClass } from "@/lib/modalWidth";
import { sendJson } from "@/lib/nonVisit";
import { orielShared } from "@/lib/orielShared";
import type { OrielNode } from "@/protocol";

const { end } = useInlineSides();

const props = defineProps<{
    action: OrielNode;
    name?: string;
    values: Array<string | number | bigint>;
    labelFor: (value: string | number | bigint) => string;
    multiple?: boolean;
    placeholder?: string;
    badge?: boolean;
    badgeColor?: string;
    disabled?: boolean;
    labelledBy?: string;
    describedBy?: string;
    /** Where the table is posted for, in place of one the action carries. */
    tablePost?: string;
    /** What that request says: the field's path and the form state, read as it is sent. */
    tableBody?: () => Record<string, unknown>;
}>();

const emit = defineEmits<{ pick: [keys: string[], labels: Map<string, string>] }>();

const modal = computed(() => (props.action.props?.modal ?? {}) as OrielActionModal);
const triggerLabel = computed(() => (props.action.props?.label as string | undefined) ?? "");
const heading = computed(() => modal.value.heading ?? triggerLabel.value);
const slideOver = computed(() => modal.value.slideOver === true);
const widthClass = computed(() => modalWidthClass(modal.value.width, slideOver.value));
const hasValue = computed(() => props.values.length > 0);
const valueLabels = computed(() => props.values.map((value) => props.labelFor(value)));

// The host's shared chrome, as OrielModalHost reads it; read defensively outside an Inertia page.
const page = usePage() as { props?: Record<string, unknown> } | undefined;

// A row's node holds the table it was drawn from, the template's for a row added in the browser,
// so the page's table of the same id, which the follow-up fills, is what draws.
const content = computed<OrielNode[]>(() => {
    if (props.tablePost !== undefined) {
        return answered.value === undefined ? [] : [answered.value];
    }

    const live = [(page?.props?.envelope as { schema?: OrielNode } | undefined)?.schema, ...Object.values((page?.props?.regions ?? {}) as Record<string, OrielNode[]>)];

    return (props.action.slots?.["modal-content"] ?? []).map((node) => graftLiveTables(node, live));
});
const answered = ref<OrielNode>();
const errors = orielErrorMessages();
let request = 0;

async function load(): Promise<void> {
    if (props.tablePost === undefined) {
        return;
    }

    const url = new URL(props.tablePost, window.location.origin);

    for (const [key, value] of visits.params) {
        url.searchParams.append(key, value);
    }

    const id = ++request;
    const result = await sendJson("post", url.pathname + url.search, props.tableBody?.());

    if (id !== request) {
        return;
    }

    if (result.ok) {
        answered.value = (result.data as { table: OrielNode }).table;

        return;
    }

    const message = messageFor(result.failure, errors);

    if (message !== undefined) {
        toast.error(message);
    }
}

const closeLabel = computed(() => orielShared(page)?.modals?.close ?? "Close");

const open = ref(false);

// The selection while the modal is open, committed only by the submit, so a cancel keeps the value.
const pending = ref<string[]>([]);
const pendingLabels = ref(new Map<string, string>());

// A redraw that is not the table's own visit (a save, another table, a follow-up) shows the table's
// default state again, so its remembered parameters go with it. A posted table is no part of the
// redraw, and keeps its own for as long as the field lives.
const visits: OrielTableSelectContext["visits"] = { params: [], inFlight: false };

watch(
    () => props.action,
    () => {
        if (!visits.inFlight && props.tablePost === undefined) {
            visits.params = [];
        }
    },
);

provide(orielTableSelectKey, {
    visits,
    ...(props.tablePost !== undefined ? { load } : {}),
    initialKeys: () => props.values.map(String),
    // A row on another page keeps the label it was picked with; one never seen keeps the field's.
    changed: (keys, labels) => {
        pending.value = keys;
        pendingLabels.value = new Map([...pendingLabels.value, ...labels]);
    },
});

function show(): void {
    pending.value = props.values.map(String);
    pendingLabels.value = new Map(props.values.map((value) => [String(value), props.labelFor(value)]));
    // Asked again each time: the row's state may have changed since the last answer, which may
    // belong to a scope it no longer has.
    answered.value = undefined;
    open.value = true;
    void load();
}

function confirm(): void {
    emit("pick", pending.value, pendingLabels.value);
    open.value = false;
}

// A pick swaps the link for the pencil button, so the element reka would return focus to is gone:
// focus the trigger drawn now, whichever it is.
const root = ref<HTMLElement | null>(null);

function returnFocus(event: Event): void {
    event.preventDefault();
    void nextTick(() => root.value?.querySelector<HTMLElement>("[data-oriel-table-select-trigger]")?.focus());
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
        ref="root"
        role="group"
        :aria-labelledby="labelledBy"
        :aria-describedby="describedBy"
        class="flex min-h-9 flex-wrap items-center gap-2 text-sm"
        :data-oriel-table-select="name ?? ''"
    >
        <span v-if="hasValue && multiple && badge" class="flex flex-wrap items-center gap-2" data-oriel-table-select-value>
            <OrielBadge v-for="(valueLabel, index) in valueLabels" :key="String(values[index])" :color="badgeColor ?? 'primary'">{{ valueLabel }}</OrielBadge>
        </span>
        <span v-else-if="hasValue" data-oriel-table-select-value>
            <OrielBadge v-if="badge" :color="badgeColor ?? 'primary'">{{ valueLabels[0] }}</OrielBadge>
            <template v-else>{{ valueLabels.join(", ") }}</template>
        </span>
        <span v-else-if="placeholder" class="text-muted-foreground" data-oriel-table-select-placeholder>{{ placeholder }}</span>

        <!--
          v5's trigger: a link while empty or multiple, a pencil button once filled; none while
          disabled.
        -->
        <template v-if="!disabled">
            <Button v-if="!hasValue || multiple" type="button" variant="link" class="h-auto p-0" data-oriel-table-select-trigger @click="show">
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
            v-bind="slideOver ? { side: end } : {}"
            :class="[widthClass, 'shadow-lg', slideOver ? 'overflow-y-auto p-6' : DIALOG_SCROLL]"
            data-oriel-table-select-modal
            @escape-key-down="guardEscape"
            @close-auto-focus="returnFocus"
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
                <Skeleton v-if="tablePost !== undefined && answered === undefined" class="h-48 w-full" aria-busy="true" data-oriel-table-select-loading />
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
                <Button variant="ghost" size="icon-sm" class="absolute top-2 end-2" :aria-label="closeLabel">
                    <X class="size-4" />
                </Button>
            </component>
        </component>
    </component>
</template>
