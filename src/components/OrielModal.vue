<script lang="ts">
// One open modal on the host stack (ADR-0018 D4). It is an internal child of
// OrielModalHost, never registered or exported. inheritAttrs is off so nothing
// leaks onto the dialog.
export default { inheritAttrs: false };
</script>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, provide, ref, watch } from "vue";
import { LoaderCircle, X } from "@lucide/vue";
import { toast } from "vue-sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { OrielActionModal } from "@/composables/orielAction";
import { messageFor, orielErrorMessages } from "@/composables/orielErrors";
import { orielModalKey } from "@/composables/orielModals";
import type { SelectionPayload } from "@/composables/orielSelection";
import { getJson } from "@/lib/nonVisit";
import type { OrielNode } from "@/protocol";
import OrielForm from "./OrielForm.vue";
import OrielNodeRenderer from "./OrielNodeRenderer";

type FieldValue = string | number | boolean;

const props = defineProps<{
    node: OrielNode;
    prefillUrl?: string;
    // A bulk form modal (ADR-0026): the selection payload getter merged into the
    // submit body, and the live count for the :count token in the description.
    selection?: () => SelectionPayload;
    count?: number;
    chrome: { close: string; loading: string; fetchError: string; fetchRetry: string };
    // Set on the stack entry by a server close effect (ADR-0018 unified close amendment); when it
    // flips true this modal runs the same animated close as a user dismissal.
    closing?: boolean;
}>();

const emit = defineEmits<{ close: [] }>();

const modal = computed(() => (props.node.props?.modal ?? {}) as OrielActionModal);
// The chrome heading defaults to the action's button label, mirroring Filament.
const heading = computed(() => modal.value.heading ?? (props.node.props?.label as string | undefined) ?? "");
// The :count token is interpolated client side against the live selection for a
// bulk form modal (ADR-0026 D1); a non-bulk modal carries no count and the text
// passes through unchanged.
const description = computed(() => {
    const text = modal.value.description;

    if (text === undefined || props.count === undefined) {
        return text;
    }

    return text.replaceAll(":count", String(props.count));
});
const fields = computed<OrielNode[]>(() => props.node.children ?? []);
const submitUrl = computed(() => {
    const action = props.node.props?.action as string | undefined;

    // A bulk form (ADR-0026) rides the current query string so the server can
    // re-resolve the matching set for mode=all, mirroring fireOrielBulkAction.
    if (action === undefined || props.selection === undefined || typeof window === "undefined") {
        return action;
    }

    return action + window.location.search;
});
const method = computed(() => (props.node.props?.method as string | undefined) ?? "post");
const submitLabel = computed(() => modal.value.submitLabel);
// A form modal closes on a successful submit by default; keepOpen holds it open
// for a create-another flow (ADR-0018 amendment A1/A3).
const keepOpen = computed(() => modal.value.keepOpen === true);

// The Filament width tokens map to the dialog's max-width; tailwind-merge lets
// this override the vendored default. Absent width falls back to a roomy modal.
const WIDTHS: Record<string, string> = {
    xs: "sm:max-w-xs",
    sm: "sm:max-w-sm",
    md: "sm:max-w-md",
    lg: "sm:max-w-lg",
    xl: "sm:max-w-xl",
    "2xl": "sm:max-w-2xl",
    "3xl": "sm:max-w-3xl",
    "4xl": "sm:max-w-4xl",
    "5xl": "sm:max-w-5xl",
    "6xl": "sm:max-w-6xl",
    "7xl": "sm:max-w-7xl",
    screen: "sm:max-w-[calc(100vw-2rem)]",
};
const widthClass = computed(() => (modal.value.width ? WIDTHS[modal.value.width] : undefined) ?? "sm:max-w-lg");

// The synthesized form node the fields hang off, so OrielForm walks them for
// their registry defaults exactly as it does for a page form.
const formNode = computed<OrielNode>(() => ({ type: "form", children: fields.value }));

type Status = "loading" | "ready" | "error";
const status = ref<Status>(props.prefillUrl ? "loading" : "ready");
const prefill = ref<Record<string, FieldValue>>({});
const errors = orielErrorMessages();

// The read-only prefill fetch (ADR-0018 D3): one of the project's three
// non-visit calls. Only field values are fetched; the structure is already the
// inline schema, and every mutation stays an Inertia visit through OrielForm.
//
// Every failure used to land in one silent catch that showed "This form could
// not be loaded", so an expired session read as a broken endpoint and the reader
// retried forever (ADR-0035 Part B). The fetch-error state is still the right
// thing to show, because the form genuinely has no values, but an expired
// session or a throttle now ALSO says which it was.
function load(): void {
    if (props.prefillUrl === undefined) {
        status.value = "ready";

        return;
    }

    status.value = "loading";

    void getJson(props.prefillUrl).then((result) => {
        if (result.ok) {
            prefill.value = typeof result.data === "object" && result.data !== null ? (result.data as Record<string, FieldValue>) : {};
            status.value = "ready";

            return;
        }

        status.value = "error";

        const message = messageFor(result.failure, errors);

        if (message !== undefined) {
            toast.error(message);
        }
    });
}

const formArea = ref<HTMLElement | null>(null);

function focusFirstField(): void {
    nextTick(() => {
        formArea.value?.querySelector<HTMLElement>("input, textarea, select, [role=\"combobox\"]")?.focus();
    });
}

// Focus the first field once the form renders, the natural place to start an
// edit. immediate covers a modal that opens already in the ready state (a
// chained modal with no prefill), which a change-only watch never focused; a
// prefetching modal focuses on the loading to ready transition instead.
watch(
    status,
    (next) => {
        if (next === "ready") {
            focusFirstField();
        }
    },
    { immediate: true },
);

const open = ref(true);
// Mirrors the enclosed form's in-flight state, written by OrielForm through the
// provided context; read here to block a dismiss mid-submit (ADR-0018 A5).
const processing = ref(false);

// A successful submit closes this modal from its own context (ADR-0018 amendment
// A1), scoped to this instance so the close is deterministic even when the same
// response flashes an openModal for the next step. Escape, an outside click, the
// close button, and a server close effect all drive this one path; none fires an
// effect, since a discarded modal has no server consequence.
//
// The close is animated (ADR-0018 unified close amendment): open goes false to play the vendored
// DialogContent exit transition, and only once it has run does the modal emit
// close for the host to remove it from the stack. A guard keeps a repeat close
// (a click plus a flashed close-modal for the same modal) idempotent, and the
// pending timer is cleared if the modal unmounts for another reason first.
const CLOSE_TRANSITION_MS = 150;

let closeTimer: ReturnType<typeof setTimeout> | undefined;
let closeScheduled = false;

function requestClose(): void {
    if (closeScheduled) {
        return;
    }

    closeScheduled = true;
    open.value = false;
    closeTimer = setTimeout(() => emit("close"), CLOSE_TRANSITION_MS);
}

onBeforeUnmount(() => clearTimeout(closeTimer));

function onOpenChange(next: boolean): void {
    // A close attempt while a submit is on the wire is ignored: dismissing then
    // would drop a modal whose validation may still fail and need to show its
    // errors (ADR-0018 amendment A5). This is the backstop for the close button;
    // Escape and outside clicks are prevented at their reka events below.
    if (!next && !processing.value) {
        requestClose();
    }
}

// reka's escape and interact-outside events are preventable; blocking them while
// processing keeps the dialog open through an in-flight submit.
function guardDismiss(event: Event): void {
    if (processing.value) {
        event.preventDefault();
    }
}

provide(orielModalKey, { keepOpen: keepOpen.value, processing, close: requestClose });

// A server close effect marks this stack entry closing; run the same animated
// close as a user dismissal rather than an instant unmount (ADR-0018 unified close amendment).
watch(
    () => props.closing,
    (closing) => {
        if (closing === true) {
            requestClose();
        }
    },
);

onMounted(load);
</script>

<template>
    <Dialog :open="open" @update:open="onOpenChange">
        <DialogContent :show-close-button="false" :class="[widthClass, 'shadow-lg']" @escape-key-down="guardDismiss" @interact-outside="guardDismiss">
            <DialogHeader>
                <DialogTitle>{{ heading }}</DialogTitle>
                <DialogDescription v-if="description">{{ description }}</DialogDescription>
                <DialogDescription v-else class="sr-only">{{ heading }}</DialogDescription>
            </DialogHeader>

            <div v-if="status === 'loading'" class="text-muted-foreground flex items-center justify-center gap-2 py-8 text-sm">
                <LoaderCircle class="size-4 animate-spin" />
                {{ chrome.loading }}
            </div>

            <div v-else-if="status === 'error'" class="flex flex-col items-start gap-3 py-6">
                <p class="text-destructive text-sm">{{ chrome.fetchError }}</p>
                <Button variant="outline" size="sm" @click="load">{{ chrome.fetchRetry }}</Button>
            </div>

            <div v-else ref="formArea">
                <OrielForm :node="formNode" :action="submitUrl" :method="method" :prefill="prefill" :selection="selection" :submit-label="submitLabel" :reset-on-success="keepOpen">
                    <OrielNodeRenderer v-for="(field, index) in fields" :key="field.key ?? index" :node="field" />
                </OrielForm>
            </div>

            <DialogClose as-child>
                <Button variant="ghost" size="icon-sm" class="absolute top-2 right-2" :aria-label="chrome.close">
                    <X class="size-4" />
                </Button>
            </DialogClose>
        </DialogContent>
    </Dialog>
</template>
