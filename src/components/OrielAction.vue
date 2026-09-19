<script lang="ts">
// An action resolves through the registry. It opts into its raw node so it can
// reach a modal form's field children (ADR-0018 D2); inheritAttrs is off so
// unknown wire attrs never leak onto the button.
export default {
    orielReceivesNode: true,
    inheritAttrs: false,
};
</script>

<script setup lang="ts">
import type { HTMLAttributes } from "vue";
import { computed, inject } from "vue";
import { LoaderCircle } from "@lucide/vue";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { type OrielActionProps, useOrielAction } from "@/composables/orielAction";
import { orielFormSaveKey } from "@/composables/orielForm";
import { useOrielHotkeys } from "@/composables/orielHotkeys";
import { resolvePrefillUrl, useOrielModals } from "@/composables/orielModals";
import type { OrielNode } from "@/protocol";
import { outlinedSurface, surfaceColor } from "@/lib/colorVariant";
import OrielConfirmDialog from "./OrielConfirmDialog.vue";

// `class` is an optional override on the trigger button so a host context can
// make the action compact (row actions) through the existing cn() merge,
// without a size wire API (ADR-0012 D4). It never reaches the dialog buttons.
const props = defineProps<{
    node: OrielNode;
    class?: HTMLAttributes["class"];
}>();

// An optional default slot replaces the button's visible content (ADR-0033 L2).
// A cell action shows the CELL's value, not the action's label, exactly as
// Filament v5 does: its renderInLayout wraps the cell's own rendered output in
// the button. The label is then the accessible name, because a cell's text (a
// date, a count) is frequently not a usable name for a control. Everything else
// about the action, its dispatch, its confirmation hoisting, and its modal, is
// the same code path a row action takes; this slot is the only difference.
// The slot is NAMED rather than default, and that is load bearing. The
// recursive renderer builds an action's DEFAULT slot from its wire children,
// which for a form modal are its inline schema fields; a default trigger slot
// therefore renders a modal's form inside its own button. Found exactly that
// way, on nodes/action-modal.json. A named slot cannot collide, because no core
// node emits a `content` slot region on an action.
const slots = defineSlots<{ content?: () => unknown }>();
const hasCustomContent = computed(() => slots.content !== undefined);

// Emitted the moment this action actually dispatches, after a confirmation has
// been answered rather than when its trigger was clicked (ADR-0035 N3b). A toast
// listens for it to dismiss itself; every other host ignores it.
const emit = defineEmits<{ dispatched: [] }>();

const actionProps = computed(() => (props.node.props ?? {}) as OrielActionProps);
const label = computed(() => actionProps.value.label);
const disabled = computed(() => Boolean(actionProps.value.disabled));
// `confirm` is now a bare marker; the chrome lives in `modal` (ADR-0018 D8).
const confirm = computed(() => actionProps.value.confirm === true);
const modal = computed(() => actionProps.value.modal);
// A form modal is an action with field children (its inline schema).
const hasForm = computed(() => (props.node.children?.length ?? 0) > 0);

// ADR-0040 M2: modal CONTENT opens a modal too, so an action with a body and no
// schema is a legal read-only modal. Without this the click would fall through
// to the visit below and the body would never be drawn.
const opensModal = computed(() => hasForm.value || (props.node.slots?.["modal-content"]?.length ?? 0) > 0);

const { processing, fire } = useOrielAction(actionProps.value);
const { open } = useOrielModals();

// ADR-0068 D4: an action carrying `savesForm` commits its enclosing form through
// that form's own save endpoint, rather than navigating or posting to a url of
// its own. Injected optionally, because an action outside a form (a table row
// action, a page header action) has no host to save and must keep working
// untouched; core's construction guard already refuses the wire combination that
// would put a savesForm action where no savable form encloses it.
const formSave = inject(orielFormSaveKey, undefined);
const savesForm = computed(() => actionProps.value.savesForm === true && formSave !== undefined);
// One spinner for both paths. A save's in-flight state belongs to the FORM, since
// two buttons saving the same form are one request, so it is read from there
// rather than from this action's own useOrielAction state.
const busy = computed(() => (savesForm.value ? (formSave?.saving.value ?? false) : processing.value));

// The rendered treatment (ADR-0035 N3c). `variant` is absent on every action
// that has ever shipped, so the default stays the solid button; a toast stamps
// `link` server-side, which is where v5 applies its own LINK default too. The
// colour's own class still applies on top, so a danger link is a danger link.
const surface = computed(() => {
    const resolved = surfaceColor(actionProps.value.color, "action");
    const withVariant = actionProps.value.variant === "link" ? { ...resolved, variant: "link" as const } : resolved;

    // ADR-0082: outlined() is a TREATMENT over the resolved surface rather than
    // a variant of its own, so a danger outlined action keeps its red.
    return actionProps.value.outlined === true
        ? outlinedSurface(actionProps.value.color, withVariant)
        : withVariant;
});

// ADR-0082: a count or short word inside the trigger, reusing the same badge
// vocabulary the global-search result action already carries (ADR-0078). A
// badge with no value is nothing rather than an empty pill.
const badge = computed(() => {
    const value = actionProps.value.badge;

    return value === undefined || value === null || value === "" ? null : String(value);
});

const badgeSurface = computed(() => surfaceColor(actionProps.value.badgeColor, "action badge"));

// ADR-0085. RAW per ADR-0083 D1, v-bound LAST on both Buttons below so the
// author's key wins a name collision (`class` is the one exception Vue always
// concatenates rather than lets either side win outright); see
// fields/OrielFieldFrame.vue for the full reasoning behind that rule.
const extraAttributes = computed(() => actionProps.value.extraAttributes);

// ADR-0082: keyBindings(). The shortcut fires the SAME onClick the button does,
// so a confirming action opens its dialog and a form modal opens its modal
// rather than the shortcut growing a second dispatch path that could drift.
useOrielHotkeys(
    () => actionProps.value.keyBindings,
    () => onClick(),
    () => disabled.value === true || busy.value,
);

// One dispatch path for both the plain and the confirmed button, so the
// dispatched signal cannot be raised on one and missed on the other.
function dispatch(): void {
    emit("dispatched");
    fire();
}

// A form modal opens on click; it fetches its prefill only when the action
// declares one (ADR-0018 amendment A2), so a create modal opens instantly with
// no request. Every other action fires its visit.
function onClick(): void {
    if (opensModal.value) {
        open(props.node, resolvePrefillUrl(props.node));

        return;
    }

    // Before dispatch(), because a save is not a visit: there is no url for
    // useOrielAction to fire, so falling through would emit `dispatched` and then
    // do nothing at all.
    if (savesForm.value) {
        emit("dispatched");
        formSave?.save();

        return;
    }

    dispatch();
}
</script>

<template>
    <AlertDialog v-if="confirm">
        <AlertDialogTrigger as-child>
            <Button
                :variant="surface.variant"
                :class="cn(surface.class, props.class)"
                :disabled="disabled || busy"
                :aria-label="hasCustomContent ? label : undefined"
                v-bind="extraAttributes"
            >
                <LoaderCircle v-if="busy" class="size-4 animate-spin" />
                <slot name="content">{{ label }}</slot>
                <!-- The explicit space is not decoration. Vue's compiler strips
                whitespace that contains a newline BETWEEN elements, so the
                label and the badge ran together into one accessible name
                ("Send info notificationnew"), which a screen reader announces
                as one word and which no visual check can see. Found by the
                browser suite, whose name-based click stopped resolving. -->
                <template v-if="badge">{{ ' ' }}<Badge :variant="badgeSurface.variant" :class="badgeSurface.class" data-slot="action-badge">{{ badge }}</Badge></template>
            </Button>
        </AlertDialogTrigger>
        <OrielConfirmDialog
            :heading="modal?.heading"
            :description="modal?.description"
            :submit-label="modal?.submitLabel"
            :cancel-label="modal?.cancelLabel"
            :hide-cancel-action="modal?.cancelAction === false"
            :surface="surface"
            @confirm="dispatch"
        />
    </AlertDialog>

    <Button
        v-else
        :variant="surface.variant"
        :class="cn(surface.class, props.class)"
        :disabled="disabled || busy"
        :aria-label="hasCustomContent ? label : undefined"
        v-bind="extraAttributes"
        @click="onClick"
    >
        <LoaderCircle v-if="busy" class="size-4 animate-spin" />
        <!-- The trigger slot belongs on BOTH paths. It was only on the
             confirming one, so an ADR-0033 cell action WITHOUT
             requiresConfirmation rendered the action's label where that record
             says the cell's own value should show. The playground's cell action
             happens to confirm, so the defect never surfaced there; an infolist
             entry action, which has no reason to confirm, hit it at once. -->
        <slot name="content">{{ label }}</slot>
        <template v-if="badge">{{ ' ' }}<Badge :variant="badgeSurface.variant" :class="badgeSurface.class" data-slot="action-badge">{{ badge }}</Badge></template>
    </Button>
</template>
