<script setup lang="ts">
import { computed } from "vue";
import OrielBadge from "@/components/OrielBadge.vue";
import { sizeClass, weightClass } from "@/lib/displayTuners";
import { resolveIcon } from "@/lib/iconRegistry";

/**
 * The text cell's own body (ADR-0049): the badge-or-span, its tuner classes,
 * and the optional affix icon. Never registered, never exported (ADR-0016
 * internal decomposition), the same status as the table's other children here.
 *
 * It exists because OrielTableCell now wraps this body in up to two things (a
 * tooltip trigger, a copy button) whose presence is independent. Repeating the
 * badge/span/icon markup once per combination is how a shared treatment quietly
 * becomes four treatments that drift; one component referenced from each branch
 * cannot.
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
    /** The resolved icon colour class, already mapped through textColor(). */
    iconClass?: string;
}>();

defineOptions({ inheritAttrs: false });

const iconComponent = computed(() => (props.icon === undefined ? null : resolveIcon(props.icon)));

const iconAfter = computed(() => props.iconPosition === "after");

/**
 * The affix icon is DECORATIVE, the exact opposite of the IconColumn rule
 * (ADR-0024 D5), where the icon IS the content and carries an sr-only name.
 * Here the text sits beside it and is the accessible content, so naming the
 * icon too would make a screen reader announce the cell twice.
 */
const ICON_CLASS = "inline-block size-4 shrink-0";

const bodyClass = computed(() => {
    // A BADGE owns its own foreground: the vendored cva pairs `bg-success` with
    // `text-success-foreground`, and the cell's own `text-success` would be merged
    // OVER it by tailwind-merge, painting green text on a green pill. That is not
    // hypothetical: it shipped for the length of one visual review, and neither a
    // presence assertion nor axe caught it, because the text was genuinely in the
    // DOM and axe reports an undeterminable background as incomplete rather than
    // as a violation. The weight and size tuners still reach the badge, because
    // those are orthogonal to its colour pairing.
    const classes = [props.badge ? undefined : props.textClass, weightClass(props.weight), sizeClass(props.size)];

    // The affix only earns a flex row when there is an affix: a bare text cell
    // stays an inline span, so it still wraps and truncates like text.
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
        <component :is="iconComponent" v-if="iconComponent && !iconAfter" :class="[ICON_CLASS, iconClass]" aria-hidden="true" />
        <span>{{ text }}</span>
        <component :is="iconComponent" v-if="iconComponent && iconAfter" :class="[ICON_CLASS, iconClass]" aria-hidden="true" />
    </component>
</template>
