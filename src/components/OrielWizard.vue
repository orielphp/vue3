<script setup lang="ts">
import { Check, TriangleAlert } from "@lucide/vue";
import { computed, inject, ref, useId, watch } from "vue";
import { Button } from "@/components/ui/button";
import OrielGridContext from "@/components/layout/OrielGridContext";
import OrielWithheldContent from "@/components/region/OrielWithheldContent.vue";
import type { ConcealableRegion } from "@/composables/orielConcealedErrors";
import { collectFieldNames, useConcealedErrors } from "@/composables/orielConcealedErrors";
import { orielFormKey, orielWizardHostKey } from "@/composables/orielForm";
import { orielModalKey } from "@/composables/orielModals";
import { surfaceColor } from "@/lib/colorVariant";
import { resolveIcon } from "@/lib/iconRegistry";
import type { OrielNode } from "@/protocol";
import { defaultRegistry, registryKey } from "@/registry";

// Like Tabs, the wizard walks its own subtree twice: once for each step's props, and once to
// collect each step's field names, which the concealed-error match and the step gate both need.
defineOptions({ inheritAttrs: false, orielReceivesNode: true });

interface FooterControl {
    label?: string;
    color?: string;
}

const props = defineProps<{
    label?: string;
    startOnStep?: number;
    skippable?: boolean;
    stepQueryStringKey?: string;
    nextAction?: FooterControl;
    previousAction?: FooterControl;
    // The wizard's own word for the last step's submit, overriding the enclosing form's or modal's
    // when set, and its own word for a first-step cancel, which only a modal has anywhere to draw.
    submitLabel?: string;
    cancelLabel?: string;
    // Suppresses the step strip. The panel's accessible name then moves to its own label, since
    // the button that otherwise names it leaves with the strip.
    hiddenHeader?: boolean;
    translations?: Record<string, string>;
    node: OrielNode;
}>();

const injectedRegistry = inject(registryKey, undefined);
const registry = () => injectedRegistry?.value ?? defaultRegistry();

// The enclosing form, when there is one. Absent means a read-only stepper: nothing to validate, so
// every step advances freely.
const form = inject(orielFormKey, undefined);
const host = inject(orielWizardHostKey, undefined);
// Present only inside an action modal, the one context where a cancel means dismiss.
const modal = inject(orielModalKey, null);

const instance = useId();

const steps = computed(() =>
    (props.node.children ?? []).map((child, index) => ({
        id: child.key ?? `step-${index + 1}`,
        label: typeof child.props?.label === "string" ? child.props.label : "",
        hiddenLabel: child.props?.hiddenLabel === true,
        description: typeof child.props?.description === "string" ? child.props.description : undefined,
        icon: typeof child.props?.icon === "string" ? resolveIcon(child.props.icon) : null,
        completedIcon: typeof child.props?.completedIcon === "string" ? resolveIcon(child.props.completedIcon) : null,
        columns: child.props?.columns as number | Record<string, unknown> | undefined,
        nodes: child.children ?? [],
        // The step's fields follow on view; a step that is not the current one is hidden and never
        // intersects, so it loads when the reader arrives at it.
        withheld: child.props?.withheld !== undefined,
        node: child,
    })),
);

/**
 * The URL is read only for a step the wire declares, so a stale or hand-edited parameter falls
 * back to startOnStep, as in Tabs.
 */
function stepFromUrl(): string | undefined {
    if (props.stepQueryStringKey === undefined || typeof window === "undefined") {
        return undefined;
    }

    const value = new URL(window.location.href).searchParams.get(props.stepQueryStringKey);

    return value !== null && steps.value.some((step) => step.id === value) ? value : undefined;
}

function initialStep(): string {
    // startOnStep is v5's 1-indexed position, defaulting to the first step.
    const position = (props.startOnStep ?? 1) - 1;

    return stepFromUrl() ?? steps.value[position]?.id ?? steps.value[0]?.id ?? "";
}

const active = ref(initialStep());
const activeIndex = computed(() => Math.max(0, steps.value.findIndex((step) => step.id === active.value)));

// How far the reader has got. A step at or before this is reachable by its marker, v5's
// isStepAccessible rule (backwards always, forwards only when skippable) kept as the furthest
// point reached, so stepping back does not lock the way forward.
const furthest = ref(activeIndex.value);

watch(activeIndex, (index) => {
    if (index > furthest.value) {
        furthest.value = index;
    }
});

// Persisted with replaceState, not a visit: the URL should reproduce the step, but moving between
// steps must not push a history entry per click.
watch(active, (value) => {
    if (props.stepQueryStringKey === undefined || typeof window === "undefined") {
        return;
    }

    const url = new URL(window.location.href);
    url.searchParams.set(props.stepQueryStringKey, value);
    window.history.replaceState(null, "", url.toString());
});

// The form hands over ownership only when this wizard is its whole body.
const ownsSubmit = computed(() => host?.ownsSubmit.value === true);

const isFirst = computed(() => activeIndex.value === 0);
const isLast = computed(() => activeIndex.value >= steps.value.length - 1);

// The gate exists only where there is something to validate: with no enclosing form, or
// skippable(true), every step advances freely, as v5 wraps its validation in `if (!
// isSkippable())`.
const gated = computed(() => form !== undefined && props.skippable !== true);

const validating = ref(false);
const unavailable = ref(false);

// The gate validates the fields the reader holds, so a step whose fields have not arrived would
// pass it empty: Next waits for the step it leaves.
const awaitingStep = computed(() => gated.value && steps.value[activeIndex.value]?.withheld === true);

/**
 * The validate-only patterns for one step. Each field contributes both its name and `name.*`,
 * because the server matches each pattern against each rule key with an anchored regex: `invites`
 * matches rule key `invites` but never `invites.*`, and `invites.*` matches `invites.0` but never
 * `invites`. Names alone would let a compound field's child rule slip past the gate and fail only
 * at the final submit.
 */
function patternsFor(index: number): string[] {
    const names = collectFieldNames(steps.value[index]?.nodes ?? [], registry());

    return [...new Set(names.flatMap((name) => [name, `${name}.*`]))];
}

function goTo(id: string): void {
    active.value = id;
}

function isAccessible(index: number): boolean {
    return props.skippable === true || index <= furthest.value;
}

function advance(): void {
    const next = steps.value[activeIndex.value + 1];

    if (next !== undefined) {
        active.value = next.id;
    }
}

function previous(): void {
    const back = steps.value[activeIndex.value - 1];

    if (back !== undefined) {
        active.value = back.id;
    }
}

/**
 * The gate has three outcomes: a 204 advances; a 422 stays put with the errors already merged
 * under this step's patterns; and anything else (a 419, a 429, a dropped connection) is a
 * transport failure that must not read as "this step is invalid", so the reader is told.
 */
function next(): void {
    if (!gated.value || form === undefined) {
        advance();

        return;
    }

    if (awaitingStep.value) {
        return;
    }

    unavailable.value = false;
    validating.value = true;

    form.validateOnly(patternsFor(activeIndex.value), {
        onValid: () => {
            validating.value = false;
            advance();
        },
        onInvalid: () => {
            validating.value = false;
        },
        onUnavailable: () => {
            validating.value = false;
            unavailable.value = true;
        },
    });
}

const regions = (): ConcealableRegion[] => steps.value.map((step) => ({ id: step.id, nodes: step.nodes }));

// The concealed-errors composable, reused. The wizard extends only what reveal means: a
// forced-order widget shows one step at a time, so revealing navigates. Revealing forward is
// unreachable, since the submit exists only on the last step and every earlier step was gated to
// get there.
const { hasErrors } = useConcealedErrors(regions, registry, (id) => {
    goTo(id);
});

// Oriel's own chrome, imported directly rather than through the author-facing registry, as the tab
// marker and section chevron are, so registerIcons() cannot change what marks a failing or
// completed step.
const errorText = computed(() => props.translations?.hasErrors ?? "Contains errors");
const nextLabel = computed(() => props.nextAction?.label ?? props.translations?.next ?? "Next");
const previousLabel = computed(() => props.previousAction?.label ?? props.translations?.previous ?? "Back");
const nextSurface = computed(() => surfaceColor(props.nextAction?.color, "wizard control"));
// The wizard's word wins over the enclosure's, falling back to the form's or modal's word when
// unset.
const submitLabel = computed(() => props.submitLabel ?? host?.submitLabel.value);
// Drawn wherever there is something to dismiss, which is a modal, as v5's modal wizard always
// carries a cancel. Outside a modal there is no control, so the word is inert.
const showCancel = computed(() => modal !== null);
// The wizard's word shadows the default, as for the submit; the default rides `translations`
// because the control is drawn whether or not anyone named it.
const cancelLabel = computed(() => props.cancelLabel ?? props.translations?.cancel ?? "Cancel");
const previousSurface = computed(() =>
    props.previousAction?.color === undefined ? { variant: "outline" as const, class: "" } : surfaceColor(props.previousAction.color, "wizard control"),
);

const progressLabel = (index: number): string =>
    (props.translations?.stepProgress ?? "Step :current of :total")
        .replace(":current", String(index + 1))
        .replace(":total", String(steps.value.length));

const buttonId = (id: string) => `${instance}-${id}-step`;
const panelId = (id: string) => `${instance}-${id}-panel`;
const describedById = (id: string) => `${instance}-${id}-errors`;
</script>

<template>
    <div class="flex flex-col gap-6" data-slot="wizard">
        <!--
          An ordered list of buttons with aria-current="step", which is what v5 renders and the
          step-indicator pattern calls for. Not a tablist: APG tabs are freely navigable, and a
          gated wizard's forward markers are disabled, so roving arrow-key focus would advertise
          navigation the widget refuses.

          A divergence from v5, which puts role="tabpanel" on each step's panel with no tab or
          tablist, an orphan tabpanel. The panel here is a plain group named by its own step
          button.
        -->
        <!--
          One stacked column, or one row of equal tracks from `sm` up, never a wrap: each step's
          top border is its share of a segmented progress bar, and a partial last row would leave
          the bar ragged. `grid-flow-col` with `auto-cols-fr` cannot produce a partial row,
          because there is only ever one row.
        -->
        <ol
            v-if="!hiddenHeader"
            :aria-label="label"
            role="list"
            class="grid grid-cols-1 items-stretch gap-x-2 gap-y-3 sm:auto-cols-fr sm:grid-flow-col"
            data-slot="wizard-steps"
        >
            <li v-for="(step, index) in steps" :key="step.id" class="flex min-w-0 flex-col">
                <button
                    :id="buttonId(step.id)"
                    type="button"
                    :aria-current="index === activeIndex ? 'step' : undefined"
                    :aria-controls="panelId(step.id)"
                    :aria-describedby="hasErrors(step.id) ? describedById(step.id) : undefined"
                    :disabled="!isAccessible(index)"
                    :data-oriel-wizard-step="step.id"
                    :data-state="index === activeIndex ? 'active' : index < activeIndex ? 'complete' : 'upcoming'"
                    class="group flex min-w-0 flex-col gap-1 border-t-2 pt-3 text-left transition-colors data-[state=active]:border-primary data-[state=complete]:border-primary/40 data-[state=upcoming]:border-border disabled:cursor-default"
                    @click="goTo(step.id)"
                >
                    <span class="flex items-center gap-2">
                        <span
                            class="flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-medium ring-1 ring-inset group-data-[state=active]:bg-primary group-data-[state=active]:text-primary-foreground group-data-[state=active]:ring-primary group-data-[state=upcoming]:text-muted-foreground group-data-[state=upcoming]:ring-border"
                            aria-hidden="true"
                        >
                            <component :is="step.completedIcon ?? Check" v-if="index < activeIndex" class="size-3.5" />
                            <component :is="step.icon" v-else-if="step.icon" class="size-3.5" />
                            <template v-else>{{ index + 1 }}</template>
                        </span>
                        <!--
                          hiddenLabel hides the word, never the name, as v5 does: the text stays
                          in the button with only its span sr-only, so the button keeps its
                          accessible name and the panel's aria-labelledby still resolves.
                        -->
                        <span :class="step.hiddenLabel ? 'sr-only' : 'min-w-0 truncate text-sm font-medium'">{{ step.label }}</span>
                        <TriangleAlert v-if="hasErrors(step.id)" class="size-4 shrink-0 text-destructive" aria-hidden="true" data-oriel-wizard-step-error />
                    </span>
                    <span v-if="step.description" class="text-xs text-muted-foreground">{{ step.description }}</span>
                    <!--
                      The marker's meaning reaches assistive technology as text rather than colour
                      or icon (WCAG 1.4.1), as for a failing tab. The position is announced too,
                      because the visual ordinal is aria-hidden.
                    -->
                    <span class="sr-only">{{ progressLabel(index) }}</span>
                    <span v-if="hasErrors(step.id)" :id="describedById(step.id)" class="sr-only">{{ errorText }}</span>
                </button>
            </li>
        </ol>

        <!--
          Every step is rendered and concealed rather than mounted per step, as Tabs does:
          unmounting would drop each field's local state on every move and leave a revealed
          erroring step with no rendered error. display:none also takes a concealed step's fields
          out of the tab order.

          The panel's name source swaps with the strip: the panel is named by its step button
          inside the <ol> above, so under hiddenHeader the idref would point at nothing and the
          panel lose its name. As in v5, the reference is gated and falls back to the step's own
          label, which Step::make() guarantees is non-empty.
        -->
        <div
            v-for="step in steps"
            v-show="step.id === active"
            :id="panelId(step.id)"
            :key="step.id"
            role="group"
            :aria-labelledby="hiddenHeader ? undefined : buttonId(step.id)"
            :aria-label="hiddenHeader ? step.label : undefined"
            :data-oriel-wizard-panel="step.id"
        >
            <OrielWithheldContent v-if="step.withheld" :node="step.node" />
            <OrielGridContext v-else :nodes="step.nodes" :columns="step.columns" :default-columns="1" />
        </div>

        <div class="flex flex-wrap items-center gap-2" data-slot="wizard-footer">
            <Button
                v-if="!isFirst"
                type="button"
                :variant="previousSurface.variant"
                :class="previousSurface.class"
                data-slot="wizard-previous"
                @click="previous"
            >
                {{ previousLabel }}
            </Button>
            <Button
                v-if="!isLast"
                type="button"
                :variant="nextSurface.variant"
                :class="nextSurface.class"
                :disabled="validating || awaitingStep"
                data-slot="wizard-next"
                @click="next"
            >
                {{ nextLabel }}
            </Button>
            <!--
              The submit is the enclosing form's, drawn here only on the last step and only when
              this wizard is that form's whole body. A wizard beside other content leaves the
              form's own submit where it was.
            -->
            <Button v-if="isLast && ownsSubmit" type="submit" :disabled="host?.processing.value" data-slot="wizard-submit" @click="host?.submit">
                {{ submitLabel }}
            </Button>
            <!--
              v5 puts the cancel on the first step only, since past it Back is the way out. It
              dismisses the modal rather than submitting, so it is type="button": a bare <button>
              in a form defaults to submit and would post the half-filled wizard. Drawn in every
              modal; the word is the wizard's own when set, else the node's chrome.
            -->
            <Button v-if="isFirst && showCancel" type="button" variant="outline" data-slot="wizard-cancel" @click="modal?.close()">
                {{ cancelLabel }}
            </Button>
            <!--
              The third outcome, said out loud: a 419, a 429 or a dropped connection is not a
              validation failure, and a button that silently did nothing is what this gate exists
              to avoid.
            -->
            <p v-if="unavailable" role="status" class="text-sm text-destructive" data-slot="wizard-unavailable">
                {{ translations?.unavailable ?? "That could not be checked just now. Try again." }}
            </p>
        </div>
    </div>
</template>
