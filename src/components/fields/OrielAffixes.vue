<script setup lang="ts">
import { computed, useSlots } from "vue";
import type { OrielAffixProps } from "@/lib/fieldProps";
import { resolveIcon } from "@/lib/iconRegistry";
import { textColor } from "@/lib/colorVariant";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import type { OrielNode } from "@/protocol";

/**
 * The leading and trailing affixes for every surface the `HasAffixes` concern serves: the text
 * input, tags input, select, three date and time pickers, colour picker and infolist text entry.
 * Internal, never registered or exported.
 *
 * With no affixes it renders the slot bare, with no wrapper, so an untuned field keeps exactly its
 * own DOM.
 *
 * The composition is v5's non-inline one (`support/resources/css/components/input/wrapper.css`):
 * the border belongs to the wrapper, the affixes sit inside it, each side divided from the input
 * by a rule, and the control itself draws no border of its own. The vendored Input (text, date,
 * time, date time and colour fields) is found by its slot; the select's trigger and the select's
 * and tags input's combobox anchors mark themselves `data-affix-control`, `fixed` for the trigger
 * of a set height, `grow` for an anchor that wraps its chips. v5's `inlinePrefix()` toggles
 * between its two CSS compositions; Oriel draws one, so the inline setters are refused.
 *
 * The icons are decorative and `aria-hidden`: the control is named by its label, and an announced
 * affix would give one field two names; v5's affix icons are decorative too. Affix text is not
 * hidden: a currency symbol or a unit is content a reader needs.
 *
 * The field's `prefix-actions` and `suffix-actions` slots draw outermost, as v5's input wrapper
 * places `prefixActions` and `suffixActions` (core ADR-0060 amendment of 2026-11-29).
 */
// `inline` is an entry's composition: the affixes follow the value as v5's formatted state reads
// ("1.0 days") instead of holding the box's edges around a stretched control.
// `extraAttributes` is the field's base bag, v5's input wrapper. With no affixes the wrapper is not
// drawn, so a set bag draws a plain box for it to land on; an unset bag draws nothing.
const props = defineProps<OrielAffixProps & { inline?: boolean; slots?: Record<string, OrielNode[]>; extraAttributes?: Record<string, unknown> }>();
const bagged = computed(() => props.extraAttributes !== undefined && Object.keys(props.extraAttributes).length > 0);

const prefixActions = computed(() => props.slots?.["prefix-actions"] ?? []);
const suffixActions = computed(() => props.slots?.["suffix-actions"] ?? []);

const leadingIcon = computed(() => (props.prefixIcon === undefined ? null : resolveIcon(props.prefixIcon)));
const trailingIcon = computed(() => (props.suffixIcon === undefined ? null : resolveIcon(props.suffixIcon)));

const hasPrefix = computed(() => props.prefix !== undefined || leadingIcon.value !== null || prefixActions.value.length > 0);
// `control` is a field's own trailing button (the password reveal), drawn where v5 draws its suffix actions.
const ownSlots = useSlots();
const hasSuffix = computed(() => props.suffix !== undefined || trailingIcon.value !== null || suffixActions.value.length > 0 || ownSlots.control !== undefined);
const affixed = computed(() => hasPrefix.value || hasSuffix.value);

// Complete literals, so Tailwind sees them and `check:classes` can grep them from the bundle. Each
// box class is gated on the vendored Input being inside, which is the one control it strips.
// h-8 with the border inside it, the plain Input's own height, so an affixed field lines up with a
// plain one; the control fills what the border leaves.
const BOX =
    "group/affixes flex w-full has-[[data-slot=input]]:h-8 has-[[data-slot=input]]:items-stretch has-[[data-slot=input]]:gap-0 has-[[data-slot=input]]:rounded-lg has-[[data-slot=input]]:border has-[[data-slot=input]]:border-input has-[[data-slot=input]]:bg-transparent dark:has-[[data-slot=input]]:bg-input/30 has-[[data-slot=input]]:transition-colors has-[[data-slot=input]:focus-visible]:border-ring has-[[data-slot=input]:focus-visible]:ring-3 has-[[data-slot=input]:focus-visible]:ring-ring/50 has-[[data-slot=input][aria-invalid=true]]:border-destructive has-[[data-slot=input][aria-invalid=true]]:ring-3 has-[[data-slot=input][aria-invalid=true]]:ring-destructive/20"
    // A marked control: focus and the invalid state sit on the trigger itself, or on the input inside an anchor.
    + " has-[[data-affix-control]]:items-stretch has-[[data-affix-control]]:gap-0 has-[[data-affix-control]]:rounded-lg has-[[data-affix-control]]:border has-[[data-affix-control]]:border-input has-[[data-affix-control]]:bg-transparent dark:has-[[data-affix-control]]:bg-input/30 has-[[data-affix-control]]:transition-colors has-[[data-affix-control]:focus-visible]:border-ring has-[[data-affix-control]:focus-visible]:ring-3 has-[[data-affix-control]:focus-visible]:ring-ring/50 has-[[data-affix-control]_:focus-visible]:border-ring has-[[data-affix-control]_:focus-visible]:ring-3 has-[[data-affix-control]_:focus-visible]:ring-ring/50 has-[[data-affix-control][aria-invalid=true]]:border-destructive has-[[data-affix-control][aria-invalid=true]]:ring-3 has-[[data-affix-control][aria-invalid=true]]:ring-destructive/20 has-[[data-affix-control]_[aria-invalid=true]]:border-destructive has-[[data-affix-control]_[aria-invalid=true]]:ring-3 has-[[data-affix-control]_[aria-invalid=true]]:ring-destructive/20";
const PREFIX_REGION = "flex shrink-0 items-center gap-2 group-has-[[data-slot=input]]/affixes:gap-3 group-has-[[data-slot=input]]/affixes:border-e group-has-[[data-slot=input]]/affixes:border-input group-has-[[data-slot=input]]/affixes:px-3 group-has-[[data-affix-control]]/affixes:gap-3 group-has-[[data-affix-control]]/affixes:border-e group-has-[[data-affix-control]]/affixes:border-input group-has-[[data-affix-control]]/affixes:px-3";
const SUFFIX_REGION = "flex shrink-0 items-center gap-2 group-has-[[data-slot=input]]/affixes:gap-3 group-has-[[data-slot=input]]/affixes:border-s group-has-[[data-slot=input]]/affixes:border-input group-has-[[data-slot=input]]/affixes:px-3 group-has-[[data-affix-control]]/affixes:gap-3 group-has-[[data-affix-control]]/affixes:border-s group-has-[[data-affix-control]]/affixes:border-input group-has-[[data-affix-control]]/affixes:px-3";
// A colour swatch inside the box loses its own border too, as v5 draws the preview inside the wrapper.
// A fixed trigger is held at its plain h-8 less the box's 1px border on each side; a growing anchor
// keeps its py-1.5, as the box's border takes the place of the border it loses.
const CONTENT =
    "flex-1 [&_[data-slot=input]]:h-full! [&_[data-slot=input]]:rounded-none! [&_[data-slot=input]]:border-0! [&_[data-slot=input]]:bg-transparent! [&_[data-slot=input]]:shadow-none! [&_[data-slot=input]]:ring-0! [&_[data-slot=color-swatch]]:h-full! [&_[data-slot=color-swatch]]:border-0!"
    + " [&_[data-affix-control]]:rounded-none! [&_[data-affix-control]]:border-0! [&_[data-affix-control]]:bg-transparent! [&_[data-affix-control]]:shadow-none! [&_[data-affix-control]]:ring-0! [&_[data-affix-control=fixed]]:h-[calc(var(--spacing)*8-2px)]!";

// `gray` is the omitted default, so an unset colour resolves to the affix text's muted foreground
// rather than inherited colour.
const leadingColor = computed(() => textColor(props.prefixIconColor ?? "gray", "affix icon"));
const trailingColor = computed(() => textColor(props.suffixIconColor ?? "gray", "affix icon"));
</script>

<template>
    <slot v-if="!affixed && !bagged" />

    <div v-else v-bind="affixed ? { ...extraAttributes, 'data-slot': 'affixes' } : extraAttributes" class="items-center gap-2" :class="affixed ? (inline ? 'inline-flex max-w-full' : BOX) : 'w-full min-w-0'">
        <div v-if="hasPrefix" data-slot="affix-prefix-region" :class="inline ? 'contents' : PREFIX_REGION">
            <div v-if="prefixActions.length > 0" data-slot="affix-prefix-actions" class="flex shrink-0 items-center gap-1">
                <OrielNodeRenderer v-for="(action, index) in prefixActions" :key="action.key ?? index" :node="action" />
            </div>

            <span v-if="prefix !== undefined" data-slot="affix-prefix" class="text-muted-foreground shrink-0 text-sm">
                {{ prefix }}
            </span>

            <component
                :is="leadingIcon"
                v-if="leadingIcon"
                data-slot="affix-prefix-icon"
                aria-hidden="true"
                class="size-4 shrink-0"
                :class="leadingColor"
            />
        </div>

        <div v-if="affixed" class="min-w-0" :class="{ [CONTENT]: !inline }"><slot /></div>
        <slot v-else />

        <div v-if="hasSuffix" data-slot="affix-suffix-region" :class="inline ? 'contents' : SUFFIX_REGION">
            <component
                :is="trailingIcon"
                v-if="trailingIcon"
                data-slot="affix-suffix-icon"
                aria-hidden="true"
                class="size-4 shrink-0"
                :class="trailingColor"
            />

            <span v-if="suffix !== undefined" data-slot="affix-suffix" class="text-muted-foreground shrink-0 text-sm">
                {{ suffix }}
            </span>

            <div v-if="suffixActions.length > 0 || $slots.control" data-slot="affix-suffix-actions" class="flex shrink-0 items-center gap-1">
                <slot name="control" />
                <OrielNodeRenderer v-for="(action, index) in suffixActions" :key="action.key ?? index" :node="action" />
            </div>
        </div>
    </div>
</template>
