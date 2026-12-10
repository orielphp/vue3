<script setup lang="ts">
import { computed } from "vue";
import OrielBadge from "@/components/OrielBadge.vue";
import { colorOnFill, solidFillColor, textColor } from "@/lib/colorVariant";
import { sizeClass, weightClass } from "@/lib/displayTuners";
import { resolveIcon } from "@/lib/iconRegistry";

/**
 * The text cell's body: the badge or span, its tuner classes and the optional affix icon.
 * Internal, never registered or exported. OrielTableCell wraps this in up to two independent
 * things (a tooltip trigger, a copy button), and one component referenced from each branch keeps
 * the shared treatment from becoming four that drift.
 */
const props = defineProps<{
    text: string;
    /** The resolved text colour class, already mapped through textColor(). */
    textClass?: string;
    badge?: boolean;
    color?: string;
    weight?: string;
    size?: string;
    icon?: string;
    /** "after" puts the icon on the trailing side; anything else leads. */
    iconPosition?: string;
    iconColor?: string;
}>();

defineOptions({ inheritAttrs: false });

const iconComponent = computed(() => (props.icon === undefined ? null : resolveIcon(props.icon)));

// A badge's solid fill is not drawn on itself: an icon colour equal to it inherits the foreground.
const iconColourClass = computed(() =>
    textColor(props.badge ? colorOnFill(props.iconColor, solidFillColor(props.color)) : props.iconColor, "icon"),
);

const iconAfter = computed(() => props.iconPosition === "after");

/**
 * The affix icon is decorative, the opposite of the IconColumn rule where the icon is the content:
 * the text beside it is the accessible content, so naming the icon would announce the cell twice.
 */
const ICON_CLASS = "inline-block size-4 shrink-0";

const bodyClass = computed(() => {
    // A badge owns its foreground: the vendored cva pairs `bg-success` with
    // `text-success-foreground`, and the cell's `text-success` would be merged over it by
    // tailwind-merge, painting green text on a green pill. Neither a presence assertion nor axe
    // catches that, since axe reports an undeterminable background as incomplete. The weight and
    // size tuners still reach the badge, being orthogonal to its colour pairing.
    const classes = [props.badge ? undefined : props.textClass, weightClass(props.weight), sizeClass(props.size)];

    // The affix earns a flex row only when there is one: a bare text cell stays an inline span, so
    // it still wraps and truncates like text.
    if (iconComponent.value !== null) {
        classes.push("inline-flex items-center gap-1.5");
    }

    return classes.filter((entry) => entry !== undefined && entry !== "");
});
</script>

<template>
    <component
        :is="badge ? OrielBadge : 'span'"
        :color="badge ? color : undefined"
        :class="bodyClass"
        data-slot="table-cell-text"
    >
        <component :is="iconComponent" v-if="iconComponent && !iconAfter" :class="[ICON_CLASS, iconColourClass]" aria-hidden="true" />
        <span>{{ text }}</span>
        <component :is="iconComponent" v-if="iconComponent && iconAfter" :class="[ICON_CLASS, iconColourClass]" aria-hidden="true" />
    </component>
</template>
