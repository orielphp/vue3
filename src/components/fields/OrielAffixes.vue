<script setup lang="ts">
import { computed } from "vue";
import { resolveIcon } from "@/lib/iconRegistry";
import { textColor } from "@/lib/colorVariant";

/**
 * The leading and trailing affixes shared by every surface the ADR-0060
 * `HasAffixes` concern serves: the text input, the tags input, the select, the
 * three date and time pickers, the colour picker, and the infolist text entry.
 *
 * ONE COMPONENT RATHER THAN EIGHT COPIES, which is the renderer half of the D2
 * placement. An INTERNAL child per ADR-0016 — never registered, never exported —
 * so it adds no public surface.
 *
 * WITH NO AFFIXES IT RENDERS THE SLOT BARE, with no wrapper element at all. That
 * is deliberate rather than an optimisation: every untuned field keeps exactly
 * the DOM it had before this shipped, so no existing geometry assertion, axe
 * scan or snapshot moves.
 *
 * THE COMPOSITION IS v5's NON-INLINE ONE, an affix sitting beside the control
 * rather than inside its border. v5 offers both through `inlinePrefix()`, whose
 * two states are its own CSS; Oriel draws one, and the inline setters are
 * refused rather than shipped as a flag with one live state. Reaching v5's
 * inline rendering would mean vendoring shadcn-vue's `input-group` and threading
 * it through all eight surfaces, which is its own decision rather than a rider
 * on this one.
 *
 * THE ICONS ARE DECORATIVE. Each carries `aria-hidden`, because the control is
 * already named by its label and an announced affix would give one field two
 * names. v5's affix icons are decorative too — `generate_icon_html()` bakes
 * `aria-hidden` into the SVG it emits — so this matches rather than diverges.
 * Affix TEXT is not hidden: a currency symbol or a unit is content a reader
 * needs, and it is the one part of an affix that carries meaning.
 */
const props = defineProps<{
    prefix?: string;
    suffix?: string;
    prefixIcon?: string;
    suffixIcon?: string;
    prefixIconColor?: string;
    suffixIconColor?: string;
}>();

const leadingIcon = computed(() => (props.prefixIcon === undefined ? null : resolveIcon(props.prefixIcon)));
const trailingIcon = computed(() => (props.suffixIcon === undefined ? null : resolveIcon(props.suffixIcon)));

const affixed = computed(
    () =>
        props.prefix !== undefined ||
        props.suffix !== undefined ||
        leadingIcon.value !== null ||
        trailingIcon.value !== null,
);

// `gray` is the omitted default on the wire, so an unset colour resolves to the
// same muted foreground the affix text uses rather than to inherited colour.
const leadingColor = computed(() => textColor(props.prefixIconColor ?? "gray", "affix icon"));
const trailingColor = computed(() => textColor(props.suffixIconColor ?? "gray", "affix icon"));
</script>

<template>
    <slot v-if="!affixed" />

    <div v-else data-slot="affixes" class="flex w-full items-center gap-2">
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

        <div class="min-w-0 flex-1"><slot /></div>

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
    </div>
</template>
