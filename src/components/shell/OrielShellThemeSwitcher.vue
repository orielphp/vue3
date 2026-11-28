<script setup lang="ts">
import { Monitor, Moon, Sun } from "@lucide/vue";
import { useId } from "vue";

/**
 * v5's theme switcher (`filament-panels::theme-switcher`): three icon radios, light, dark and
 * system. Native radios under a named radiogroup, so the arrow keys move and select as the radio
 * group pattern asks, and each option is named by its own label.
 */
const props = defineProps<{
    appearance: "light" | "dark" | "system";
    labels: { theme: string; light: string; dark: string; system: string };
}>();

const emit = defineEmits<{ select: [appearance: "light" | "dark" | "system"] }>();

const name = useId();
const options = [
    { value: "light", icon: Sun },
    { value: "dark", icon: Moon },
    { value: "system", icon: Monitor },
] as const;
</script>

<template>
    <div role="radiogroup" :aria-label="props.labels.theme" class="flex items-center gap-1" data-slot="shell-theme-switcher">
        <label
            v-for="option in options"
            :key="option.value"
            class="text-muted-foreground hover:bg-muted hover:text-foreground has-[:checked]:bg-muted has-[:checked]:text-foreground has-[:focus-visible]:ring-ring/50 relative flex size-9 cursor-pointer items-center justify-center rounded-md has-[:focus-visible]:ring-[3px]"
            :data-appearance="option.value"
        >
            <input
                class="sr-only"
                type="radio"
                :name="name"
                :value="option.value"
                :checked="props.appearance === option.value"
                :aria-label="props.labels[option.value]"
                @change="emit('select', option.value)"
            >
            <component :is="option.icon" class="size-4" aria-hidden="true" />
        </label>
    </div>
</template>
