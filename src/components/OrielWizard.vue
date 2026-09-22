<script setup lang="ts">
import { Check, TriangleAlert } from "@lucide/vue";
import { computed, inject, ref, useId, watch } from "vue";
import { Button } from "@/components/ui/button";
import OrielGridContext from "@/components/layout/OrielGridContext";
import type { ConcealableRegion } from "@/composables/orielConcealedErrors";
import { collectFieldNames, useConcealedErrors } from "@/composables/orielConcealedErrors";
import { orielFormKey, orielWizardHostKey } from "@/composables/orielForm";
import { orielModalKey } from "@/composables/orielModals";
import { surfaceColor } from "@/lib/colorVariant";
import { resolveIcon } from "@/lib/iconRegistry";
import type { OrielNode } from "@/protocol";
import { defaultRegistry, registryKey } from "@/registry";

// Like Tabs, the wizard walks its own wire subtree twice: once for each step's
// props, and once to collect the field names underneath a step, which is both
// what the concealed-error match needs and what the step gate sends.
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
    // The wizard's own word for the last step's submit, which SHADOWS the
    // enclosing form's or modal's when set (ADR-0087), and its own word for a
    // first-step cancel, which only a modal has anywhere to draw.
    submitLabel?: string;
    cancelLabel?: string;
    // Suppresses the step strip entirely (ADR-0090). The panel's accessible
    // name moves to its own label when it does, because the button that
    // otherwise names it leaves with the strip.
    hiddenHeader?: boolean;
    translations?: Record<string, string>;
    node: OrielNode;
}>();

const injectedRegistry = inject(registryKey, undefined);
const registry = () => injectedRegistry?.value ?? defaultRegistry();

// The enclosing form, when there is one. Absent means a read-only stepper
// (ADR-0041 W3): nothing to validate, so every step advances freely.
const form = inject(orielFormKey, undefined);
const host = inject(orielWizardHostKey, undefined);
// Present only inside an action modal, which is the one context with a dismiss
// for a cancel control to mean. A page form injects nothing here.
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
    })),
);

/**
 * The URL is read only for a step the wire actually declares, so a stale or
 * hand-edited parameter falls back to startOnStep rather than opening nothing.
 * Lifted from Tabs unchanged (ADR-0032 T3).
 */
function stepFromUrl(): string | undefined {
    if (props.stepQueryStringKey === undefined || typeof window === "undefined") {
        return undefined;
    }

    const value = new URL(window.location.href).searchParams.get(props.stepQueryStringKey);

    return value !== null && steps.value.some((step) => step.id === value) ? value : undefined;
}

function initialStep(): string {
    // startOnStep is Filament's 1-indexed position, defaulting to the first step.
    const position = (props.startOnStep ?? 1) - 1;

    return stepFromUrl() ?? steps.value[position]?.id ?? steps.value[0]?.id ?? "";
}

const active = ref(initialStep());
const activeIndex = computed(() => Math.max(0, steps.value.findIndex((step) => step.id === active.value)));

// How far the reader has got. A step at or before this is reachable by clicking
// its marker, which is v5's isStepAccessible rule (backwards always, forwards
// only when skippable) expressed as the furthest point reached rather than
// recomputed from the current index, so stepping back does not lock the way
// forward again.
const furthest = ref(activeIndex.value);

watch(activeIndex, (index) => {
    if (index > furthest.value) {
        furthest.value = index;
    }
});

// Persistence is a replaceState, not a visit: which step you are on is
// navigational state the URL should reproduce, but moving between steps is not a
// navigation and must not push a history entry per click (ADR-0032 T3).
watch(active, (value) => {
    if (props.stepQueryStringKey === undefined || typeof window === "undefined") {
        return;
    }

    const url = new URL(window.location.href);
    url.searchParams.set(props.stepQueryStringKey, value);
    window.history.replaceState(null, "", url.toString());
});

// The form hands ownership over only when this wizard is its whole body (S1).
const ownsSubmit = computed(() => host?.ownsSubmit.value === true);

const isFirst = computed(() => activeIndex.value === 0);
const isLast = computed(() => activeIndex.value >= steps.value.length - 1);

// The gate exists only where there is something to validate: no enclosing form,
// or skippable(true), and every step advances freely. v5 spells the second one
// the same way, wrapping its whole validation block in `if (! isSkippable())`.
const gated = computed(() => form !== undefined && props.skippable !== true);

const validating = ref(false);
const unavailable = ref(false);

/**
 * The validate-only patterns for one step (ADR-0041 W2). Each field contributes
 * BOTH its name and its `name.*` wildcard, because the server matches a pattern
 * against each RULE KEY with an anchored regex: `invites` matches the rule key
 * `invites` and never `invites.*`, and `invites.*` matches `invites.0` and never
 * `invites`. Sending only the names would let a compound field's child rule slip
 * past the gate and fail at the final submit instead, which is the one failure
 * the reveal contract then has to clean up after.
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
 * The gate. Three outcomes, deliberately distinct (ADR-0041 S1): a 204 advances,
 * a 422 stays put with the errors the client has already merged under this
 * step's patterns, and anything else (a 419, a 429, a dropped connection) is a
 * transport failure that must NOT read as "this step is invalid". The last case
 * is why the reader is told rather than simply left on a button that did nothing.
 */
function next(): void {
    if (!gated.value || form === undefined) {
        advance();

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

// The ADR-0032 T2 composable, reused rather than forked. What the wizard extends
// is only what "reveal" means: a step cannot be marked and left for the reader to
// find, because a forced-order widget shows one step at a time, so revealing
// NAVIGATES and the reader's position moves with it. Revealing forward is
// unreachable by construction, since the submit only exists on the last step and
// every earlier step was gated to get there.
const { hasErrors } = useConcealedErrors(regions, registry, (id) => {
    goTo(id);
});

// Oriel's own chrome, imported directly rather than resolved through the
// author-facing curated registry, exactly as the tab error marker and the
// section chevron are: a host's registerIcons() must not be able to change what
// marks a failing step or what marks a completed one.
const errorText = computed(() => props.translations?.hasErrors ?? "Contains errors");
const nextLabel = computed(() => props.nextAction?.label ?? props.translations?.next ?? "Next");
const previousLabel = computed(() => props.previousAction?.label ?? props.translations?.previous ?? "Back");
const nextSurface = computed(() => surfaceColor(props.nextAction?.color, "wizard control"));
// The wizard's word wins over the enclosure's. Falling back rather than
// replacing is what keeps every wizard that never set one drawing the form's
// or the modal's word exactly as before.
const submitLabel = computed(() => props.submitLabel ?? host?.submitLabel.value);
// Drawn wherever there is something to dismiss, which is a modal and nowhere
// else. ADR-0090 flipped this from opt in: v5's modal wizard always carries a
// cancel, and requiring an Oriel author to name the word to get the control was
// a divergence with nothing behind it but the order the two shipped in. Outside
// a modal there is no control to draw, so the word stays inert there.
const showCancel = computed(() => modal !== null);
// The wizard's own word shadows the default, the same fallback shape the submit
// uses one line up. The default rides `translations` because the control is now
// drawn whether or not anyone named it.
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
            An ordered list of buttons carrying aria-current="step", which is what
            v5 renders and what the step-indicator pattern actually calls for. It
            is deliberately NOT a tablist: APG tabs are freely navigable, and a
            gated wizard's forward markers are disabled, so roving arrow-key focus
            would advertise navigation the widget refuses.

            The DIVERGENCE from v5, recorded (ADR-0041 W1): v5 puts
            role="tabpanel" on each step's panel while nothing carries role="tab"
            and no tablist exists, which is an orphan tabpanel rather than a
            pattern. The panel here is a plain group named by its own step button.
        -->
        <!--
            One column stacked, or ONE row of equal tracks from `sm` up. Never a
            wrap, and that is the whole point (rule 3c). Each step's top border is
            its share of a segmented progress bar, so a partially filled last row
            leaves the bar ragged: a wrapping flex row put three steps in an `lg`
            modal as two-then-one, with the second row's border covering half the
            width, and an auto-fit grid only moved the same defect to 390 where two
            fit per row. `grid-flow-col` with `auto-cols-fr` cannot produce a
            partial row at all, because there is only ever one row.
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
                            hiddenLabel hides the WORD, never the name (ADR-0094).
                            v5 does the same at `Wizard.php:484`: the text stays in
                            the button and only its span goes sr-only, so the button
                            keeps its accessible name and the panel's
                            aria-labelledby still resolves to something readable.
                        -->
                        <span :class="step.hiddenLabel ? 'sr-only' : 'min-w-0 truncate text-sm font-medium'">{{ step.label }}</span>
                        <TriangleAlert v-if="hasErrors(step.id)" class="size-4 shrink-0 text-destructive" aria-hidden="true" data-oriel-wizard-step-error />
                    </span>
                    <span v-if="step.description" class="text-xs text-muted-foreground">{{ step.description }}</span>
                    <!--
                        The marker's meaning reaches assistive technology as text
                        rather than as colour or an icon (WCAG 1.4.1), the same
                        treatment the failing tab gets. The position is announced
                        too, because the visual ordinal is aria-hidden.
                    -->
                    <span class="sr-only">{{ progressLabel(index) }}</span>
                    <span v-if="hasErrors(step.id)" :id="describedById(step.id)" class="sr-only">{{ errorText }}</span>
                </button>
            </li>
        </ol>

        <!--
            Every step is RENDERED and concealed rather than mounted per step
            (ADR-0041 W2), which is the ADR-0032 T1 decision for the same reason:
            unmounting would drop each field adapter's local state on every move
            and would leave a revealed erroring step with no rendered error at
            all. display:none also takes a concealed step's fields out of the tab
            order, so the reader cannot land inside a step they cannot see.

            THE NAME SOURCE SWAPS WITH THE STRIP (ADR-0090). The panel is named
            by its own step button, which lives inside the <ol> above, so under
            hiddenHeader the idref would point at nothing and the panel would
            lose its name — the aria-valid-attr-value/noId class the axe gate
            catches. v5 answers it the same way, at Wizard/Step.php:166,177-178:
            gate the reference, fall back to the step's own label. One fewer
            branch here than upstream, because Step::make() already refuses an
            empty label so there is always a word.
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
            <OrielGridContext :nodes="step.nodes" :columns="step.columns" :default-columns="2" />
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
                :disabled="validating"
                data-slot="wizard-next"
                @click="next"
            >
                {{ nextLabel }}
            </Button>
            <!--
                The submit is the enclosing form's, drawn here only on the last
                step and only when this wizard is that form's whole body. A wizard
                sitting beside other content injects no host and leaves the form's
                own submit where it was.
            -->
            <Button v-if="isLast && ownsSubmit" type="submit" :disabled="host?.processing.value" data-slot="wizard-submit" @click="host?.submit">
                {{ submitLabel }}
            </Button>
            <!--
                v5 puts the cancel on the first step and nowhere else
                (Wizard.php:523-526, x-show="isFirstStep()"), because past the
                first step Back is the way out. It dismisses the modal rather
                than submitting, so it is type="button": a bare <button> inside
                a form defaults to type="submit" and would post the half-filled
                wizard on click.

                Drawn in every modal now, not only where an author named the
                word (ADR-0090, BREAKING). The word is the wizard's own when it
                set one and the node's own chrome otherwise.
            -->
            <Button v-if="isFirst && showCancel" type="button" variant="outline" data-slot="wizard-cancel" @click="modal?.close()">
                {{ cancelLabel }}
            </Button>
            <!--
                The third outcome, said out loud. A 419, a 429, or a dropped
                connection is not a validation failure, and a button that silently
                did nothing is the failure mode this whole gate exists to avoid.
            -->
            <p v-if="unavailable" role="status" class="text-sm text-destructive" data-slot="wizard-unavailable">
                {{ translations?.unavailable ?? "That could not be checked just now. Try again." }}
            </p>
        </div>
    </div>
</template>
