<script lang="ts">
// One open modal on the host stack (ADR-0018 D4). It is an internal child of
// OrielModalHost, never registered or exported. inheritAttrs is off so nothing
// leaks onto the dialog.
export default { inheritAttrs: false };
</script>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { useHttp } from "@inertiajs/vue3";
import { LoaderCircle, X } from "@lucide/vue";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { OrielActionModal } from "../composables/orielAction";
import type { OrielNode } from "../protocol";
import OrielForm from "./OrielForm.vue";
import OrielNodeRenderer from "./OrielNodeRenderer";

type FieldValue = string | number | boolean;

const props = defineProps<{
    node: OrielNode;
    prefillUrl?: string;
    chrome: { close: string; loading: string; fetchError: string; fetchRetry: string };
}>();

const emit = defineEmits<{ close: [] }>();

const modal = computed(() => (props.node.props?.modal ?? {}) as OrielActionModal);
// The chrome heading defaults to the action's button label, mirroring Filament.
const heading = computed(() => modal.value.heading ?? (props.node.props?.label as string | undefined) ?? "");
const description = computed(() => modal.value.description);
const fields = computed<OrielNode[]>(() => props.node.children ?? []);
const submitUrl = computed(() => props.node.props?.action as string | undefined);
const method = computed(() => (props.node.props?.method as string | undefined) ?? "post");
const submitLabel = computed(() => modal.value.submitLabel);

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

// The read-only prefill fetch (ADR-0018 D3): the project's one sanctioned
// non-visit call. Only field values are fetched; the structure is already the
// inline schema, and every mutation stays an Inertia visit through OrielForm.
function load(): void {
    if (props.prefillUrl === undefined) {
        status.value = "ready";

        return;
    }

    status.value = "loading";

    useHttp({})
        .get(props.prefillUrl)
        .then((data: unknown) => {
            prefill.value = typeof data === "object" && data !== null ? (data as Record<string, FieldValue>) : {};
            status.value = "ready";
        })
        .catch(() => {
            status.value = "error";
        });
}

const formArea = ref<HTMLElement | null>(null);

// While the form is still fetching its prefill, the close button is the only
// focusable, so reka lands focus there. Move focus to the first field once the
// form renders, the natural place to start an edit.
watch(status, (next) => {
    if (next === "ready") {
        nextTick(() => {
            formArea.value?.querySelector<HTMLElement>("input, textarea, select, [role=\"combobox\"]")?.focus();
        });
    }
});

const open = ref(true);

// Escape, an outside click, and the close button all drive reka's open to
// false; closing this way fires no effect, since a discarded fetch has no
// server consequence (ADR-0018 D4). A successful submit closes through a
// server closeModal effect instead, handled by the host.
function onOpenChange(next: boolean): void {
    if (!next) {
        open.value = false;
        emit("close");
    }
}

onMounted(load);
</script>

<template>
    <Dialog :open="open" @update:open="onOpenChange">
        <DialogContent :show-close-button="false" :class="[widthClass, 'shadow-lg']">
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
                <OrielForm :node="formNode" :action="submitUrl" :method="method" :prefill="prefill" :submit-label="submitLabel">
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
