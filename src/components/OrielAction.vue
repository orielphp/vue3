<script lang="ts">
// An action opts into its raw node so it can reach a modal form's field children; inheritAttrs is
// off so unknown wire attrs never leak onto the button.
export default {
    orielReceivesNode: true,
    inheritAttrs: false,
};
</script>

<script setup lang="ts">
import type { HTMLAttributes } from "vue";
import { computed, inject, onMounted, ref, watch } from "vue";
import { LoaderCircle } from "@lucide/vue";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { argumentsPayload, type OrielActionProps, useOrielAction } from "@/composables/orielAction";
import { orielFormSaveKey, orielFormSubmitKey } from "@/composables/orielForm";
import { useOrielHotkeys } from "@/composables/orielHotkeys";
import { opensModal, resolvePrefillUrl, useOrielModals } from "@/composables/orielModals";
import { useFocusReturn } from "@/composables/orielFocusReturn";
import { useOrielMount } from "@/composables/orielMount";
import { orielParentKey } from "@/composables/orielParents";
import type { OrielNode } from "@/protocol";
import { triggerSizeClass } from "@/lib/actionTrigger";
import { outlinedSurface, surfaceColor, textColorInheritingPrimary } from "@/lib/colorVariant";
import { resolveIcon } from "@/lib/iconRegistry";
import { confirmationSlots, type RowActionNode } from "@/lib/rowActions";
import OrielActionTooltip from "@/components/actions/OrielActionTooltip.vue";
import OrielConfirmDialog from "./OrielConfirmDialog.vue";

// `class` overrides the trigger button so a host can make the action compact (row actions) through
// cn(). It never reaches the dialog buttons.
const props = defineProps<{
    node: OrielNode;
    class?: HTMLAttributes["class"];
    /** Opens its confirmation on mount, as the address that names it does (core ADR-0168). */
    opened?: boolean;
}>();

// The `content` slot replaces the button's visible content: a cell action shows the cell's
// value, as v5 wraps the cell's rendered output in the button, and a visually hidden label leads
// the accessible name, since a date or count is often no usable name for a control. The name is
// then the label and the drawn content, so it always holds the visible text (WCAG 2.5.3). The slot is
// named, not default: the renderer builds an action's default slot from its wire children,
// which for a form modal are its schema fields, so a default trigger slot would render the
// modal's form inside the button.
const slots = defineSlots<{ content?: () => unknown }>();
const hasCustomContent = computed(() => slots.content !== undefined);

// Emitted when this action actually dispatches, after any confirmation, not when its trigger is
// clicked. A toast listens to dismiss itself.
const emit = defineEmits<{ dispatched: []; confirmationClosed: [] }>();

const actionProps = computed(() => (props.node.props ?? {}) as OrielActionProps);
const label = computed(() => actionProps.value.label);
const disabled = computed(() => Boolean(actionProps.value.disabled));
// `confirm` is a bare marker; the chrome lives in `modal`.
const confirm = computed(() => actionProps.value.confirm === true);
const modal = computed(() => actionProps.value.modal);
// Controlled, so the trigger's own toggle, the key binding and a mount pass's answer all open it
// through requestConfirmation(), and none of them can skip the check.
const confirmOpen = ref(false);
// What the confirmation draws, off its mount pass's answer once it names its row.
const confirmAnswer = ref<OrielNode | undefined>(undefined);
const confirmSlots = computed(() => confirmationSlots(props.node as RowActionNode, confirmAnswer.value as RowActionNode | undefined));

const { processing, fire } = useOrielAction(() => actionProps.value);
const { open } = useOrielModals();
const mount = useOrielMount();
// The modal this action is drawn inside, which a modal it opens points back at.
const parent = inject(orielParentKey, undefined);

// An action carrying `savesForm` commits its enclosing form through that form's save endpoint
// rather than navigating or posting a url of its own. Injected optionally for the type's sake: core
// refuses one with no form around it and one drawn in a modal, which renders outside the form
// around its opener.
const formSave = inject(orielFormSaveKey, undefined);
const savesForm = computed(() => actionProps.value.savesForm === true && formSave !== undefined);
// A second submit of the modal form it sits in, as in v5; core draws one only in its modal's
// footer, which is inside that form.
const formSubmit = inject(orielFormSubmitKey, undefined);
const submitsModal = computed(() => actionProps.value.submitsModal === true && formSubmit !== undefined);
// One spinner for every path. A save's and a submit's in-flight state belong to the form, since
// two buttons committing the same form are one request.
const busy = computed(() => {
    if (submitsModal.value) {
        return formSubmit?.busy.value ?? false;
    }

    return savesForm.value ? (formSave?.saving.value ?? false) : processing.value;
});

// The rendered treatment. `variant` is usually absent, so the default is the solid button; a toast
// stamps `link` server side, as v5 applies its LINK default. The colour class still applies, so a
// danger link is a danger link.
const surface = computed(() => {
    const resolved = surfaceColor(actionProps.value.color, "action");
    const withVariant = actionProps.value.variant === "link" ? { ...resolved, variant: "link" as const } : resolved;

    // outlined() is a treatment over the resolved surface, so a danger outlined action keeps its
    // red.
    return actionProps.value.outlined === true
        ? outlinedSurface(actionProps.value.color, withVariant)
        : withVariant;
});

const badge = computed(() => {
    const value = actionProps.value.badge;

    return value === undefined || value === null || value === "" ? null : String(value);
});

const badgeSurface = computed(() => surfaceColor(actionProps.value.badgeColor, "action badge"));

// An icon button is a coloured glyph on no fill, as v5's is; its confirmation keeps the colour's
// surface.
const triggerSurface = computed(() =>
    actionProps.value.variant === "iconButton" ? { variant: "ghost" as const, class: textColorInheritingPrimary(actionProps.value.color, "action") } : surface.value,
);

// The icon is decorative beside the label. An icon button draws it alone and keeps the label as
// its accessible name; a cell action's content replaces every glyph.
const iconOnly = computed(() => actionProps.value.variant === "iconButton" && !hasCustomContent.value);
const icon = computed(() => (hasCustomContent.value || actionProps.value.icon === undefined ? null : resolveIcon(actionProps.value.icon)));
const iconAfter = computed(() => actionProps.value.iconPosition === "after" && !iconOnly.value);

// v5 titles an icon button with its label when it has no tooltip; here the label becomes the
// tooltip, which a keyboard reaches as well as a pointer.
const tooltip = computed(() => actionProps.value.tooltip ?? (iconOnly.value ? label.value : undefined));

// A disabled action with a tooltip stays focusable and says so with aria-disabled alone, as v5
// does: a disabled button cannot show the tooltip explaining why. Its click does nothing.
const softDisabled = computed(() => disabled.value && tooltip.value !== undefined);

const buttonClass = computed(() =>
    cn(
        triggerSurface.value.class,
        props.class,
        triggerSizeClass(actionProps.value.size, iconOnly.value),
        softDisabled.value && "opacity-50",
        iconOnly.value && badge.value !== null && "relative",
    ),
);

// An icon button's badge sits on its corner, as v5's does, rather than widening the square.
const badgeClass = computed(() => cn(badgeSurface.value.class, iconOnly.value && "absolute -end-1.5 -top-1.5 h-4 min-w-4 px-1 text-[calc(var(--spacing)*2.5)]"));

// The confirmation's trigger, which focus returns to once the confirmed visit frees it.
const trigger = ref<{ $el?: HTMLElement } | null>(null);
const { returnFocus: returnConfirmFocus, afterDispatch } = useFocusReturn(() => trigger.value?.$el, busy);

function confirmed(): void {
    afterDispatch();
    // A halt keeps the confirmation, as v5 keeps the mounted action.
    act(() => {
        confirmOpen.value = true;
    });
}

// Raw, v-bound last on both Buttons so the author's key wins a name collision (`class` is the
// exception Vue always concatenates); see fields/OrielFieldFrame.vue.
const extraAttributes = computed(() => actionProps.value.extraAttributes);

// The shortcut fires the same onClick the button does, so a confirming action opens its dialog and
// a form modal its modal, with no second dispatch path.
useOrielHotkeys(
    () => actionProps.value.keyBindings,
    () => onClick(),
    () => disabled.value === true || busy.value,
    () => trigger.value?.$el,
);

// One dispatch path for the plain and the confirmed button, so the dispatched signal cannot be
// raised on one and missed on the other.
function dispatch(onHalted?: () => void): void {
    emit("dispatched");
    fire(onHalted);
}

function requestConfirmation(next: boolean): void {
    if (next && disabled.value) {
        return;
    }

    if (!next) {
        confirmOpen.value = false;

        return;
    }

    // One whose page judges its parent first opens only on that answer.
    if (props.node.props?.opensAfterMount === true) {
        mount(props.node, processing, (answer) => {
            confirmAnswer.value = answer;
            confirmOpen.value = true;
        });

        return;
    }

    confirmOpen.value = true;
}

onMounted(() => {
    if (props.opened === true && confirm.value) {
        requestConfirmation(true);
    }
});

watch(confirmOpen, (open, was) => {
    if (was && !open) {
        emit("confirmationClosed");
    }
});

// A form modal opens on click and fetches its prefill only when the action declares one, so a
// create modal opens with no request. Every other action fires its visit.
function onClick(): void {
    if (disabled.value) {
        return;
    }

    if (confirm.value) {
        requestConfirmation(true);

        return;
    }

    if (opensModal(props.node) && props.node.props?.opensAfterMount === true) {
        mount(props.node, processing, (answer) => open(props.node, undefined, undefined, undefined, parent, answer, trigger.value?.$el));

        return;
    }

    if (opensModal(props.node)) {
        open(props.node, resolvePrefillUrl(props.node), undefined, undefined, parent, undefined, trigger.value?.$el);

        return;
    }

    act();
}

// What the action does once nothing is left to open, shared by the click and the confirmation so a
// confirmed save commits as an unconfirmed one does.
function act(onHalted?: () => void): void {
    // Before dispatch(): a save is not a visit, so falling through would emit `dispatched` and
    // then do nothing.
    if (savesForm.value) {
        emit("dispatched");
        formSave?.save();

        return;
    }

    if (submitsModal.value) {
        emit("dispatched");
        formSubmit?.submit(argumentsPayload(actionProps.value.arguments), actionProps.value.keepsModalOpen === true);

        return;
    }

    dispatch(onHalted);
}
</script>

<template>
    <AlertDialog v-if="confirm" :open="confirmOpen" @update:open="requestConfirmation">
        <OrielActionTooltip :text="tooltip">
            <AlertDialogTrigger as-child>
                <Button
                    ref="trigger"
                    type="button"
                    :variant="triggerSurface.variant"
                    :class="buttonClass"
                    :disabled="(disabled && !softDisabled) || busy"
                    :aria-disabled="softDisabled ? 'true' : undefined"
                    v-bind="extraAttributes"
                >
                    <LoaderCircle v-if="busy" class="size-4 animate-spin" />
                    <component :is="icon" v-else-if="icon && !iconAfter" aria-hidden="true" data-slot="action-icon" />
                    <template v-if="hasCustomContent"><span class="sr-only">{{ `${label}, ` }}</span><slot name="content" /></template><span v-else-if="iconOnly" class="sr-only">{{ label }}</span><template v-else>{{ label }}</template>
                    <component :is="icon" v-if="icon && iconAfter && !busy" aria-hidden="true" data-slot="action-icon" />
                    <!--
                      The explicit space is load-bearing: Vue strips whitespace containing a newline
                      between elements, so the label and badge would run together into one
                      accessible name ("Send info notificationnew").
                    -->
                    <template v-if="badge">{{ ' ' }}<Badge :variant="badgeSurface.variant" :class="badgeClass" data-slot="action-badge">{{ badge }}</Badge></template>
                </Button>
            </AlertDialogTrigger>
        </OrielActionTooltip>
        <OrielConfirmDialog
            :heading="modal?.heading"
            :description="modal?.description"
            :icon="modal?.icon"
            :icon-color="modal?.iconColor ?? actionProps.color"
            :submit-label="modal?.submitLabel"
            :cancel-label="modal?.cancelLabel"
            :hide-cancel-action="modal?.cancelAction === false"
            :surface="surface"
            :slots="confirmSlots"
            :node="props.node"
            @confirm="confirmed"
            @close-auto-focus="returnConfirmFocus"
        />
    </AlertDialog>

    <!--
      type="button": a modal's footer sits inside its form, and an action is never that form's
      submit.
    -->
    <OrielActionTooltip v-else :text="tooltip">
        <Button
            ref="trigger"
            type="button"
            :variant="triggerSurface.variant"
            :class="buttonClass"
            :disabled="(disabled && !softDisabled) || busy"
            :aria-disabled="softDisabled ? 'true' : undefined"
            v-bind="extraAttributes"
            @click="onClick"
        >
            <LoaderCircle v-if="busy" class="size-4 animate-spin" />
            <component :is="icon" v-else-if="icon && !iconAfter" aria-hidden="true" data-slot="action-icon" />
            <!--
              The trigger slot belongs on both paths, so a cell action without requiresConfirmation
              also shows the cell's value rather than the action's label.
            -->
            <template v-if="hasCustomContent"><span class="sr-only">{{ `${label}, ` }}</span><slot name="content" /></template><span v-else-if="iconOnly" class="sr-only">{{ label }}</span><template v-else>{{ label }}</template>
            <component :is="icon" v-if="icon && iconAfter && !busy" aria-hidden="true" data-slot="action-icon" />
            <template v-if="badge">{{ ' ' }}<Badge :variant="badgeSurface.variant" :class="badgeClass" data-slot="action-badge">{{ badge }}</Badge></template>
        </Button>
    </OrielActionTooltip>
</template>
