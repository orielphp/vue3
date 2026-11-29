<script setup lang="ts">
import { computed } from "vue";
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
 * The composition is v5's non-inline one: an affix beside the control rather than inside its
 * border. v5's `inlinePrefix()` toggles between its two CSS compositions; Oriel draws one, so the
 * inline setters are refused. The inline rendering would need shadcn-vue's `input-group` threaded
 * through all the surfaces.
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
const props = defineProps<OrielAffixProps & { inline?: boolean; slots?: Record<string, OrielNode[]> }>();

const prefixActions = computed(() => props.slots?.["prefix-actions"] ?? []);
const suffixActions = computed(() => props.slots?.["suffix-actions"] ?? []);

const leadingIcon = computed(() => (props.prefixIcon === undefined ? null : resolveIcon(props.prefixIcon)));
const trailingIcon = computed(() => (props.suffixIcon === undefined ? null : resolveIcon(props.suffixIcon)));

const affixed = computed(
    () =>
        props.prefix !== undefined ||
        props.suffix !== undefined ||
        leadingIcon.value !== null ||
        trailingIcon.value !== null ||
        prefixActions.value.length > 0 ||
        suffixActions.value.length > 0,
);

// `gray` is the omitted default, so an unset colour resolves to the affix text's muted foreground
// rather than inherited colour.
const leadingColor = computed(() => textColor(props.prefixIconColor ?? "gray", "affix icon"));
const trailingColor = computed(() => textColor(props.suffixIconColor ?? "gray", "affix icon"));
</script>

<template>
    <slot v-if="!affixed" />

    <div v-else data-slot="affixes" class="items-center gap-2" :class="inline ? 'inline-flex max-w-full' : 'flex w-full'">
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

        <div class="min-w-0" :class="{ 'flex-1': !inline }"><slot /></div>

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

        <div v-if="suffixActions.length > 0" data-slot="affix-suffix-actions" class="flex shrink-0 items-center gap-1">
            <OrielNodeRenderer v-for="(action, index) in suffixActions" :key="action.key ?? index" :node="action" />
        </div>
    </div>
</template>
