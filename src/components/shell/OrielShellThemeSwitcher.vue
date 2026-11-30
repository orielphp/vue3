<script setup lang="ts">
import { Monitor, Moon, Sun } from "@lucide/vue";
import { computed, ref } from "vue";
import { Button } from "@/components/ui/button";
import type { OrielShellLabels } from "@/components/OrielShell.vue";

/**
 * The theme button (ADR-0169 amendment 2026-11-30): one button cycling light, dark and system,
 * where v5 draws three radios. Its icon is the current mode; its name says the current mode and
 * what a press does.
 */
const props = defineProps<{
    appearance: "light" | "dark" | "system";
    labels: OrielShellLabels;
}>();

const emit = defineEmits<{ select: [appearance: "light" | "dark" | "system"] }>();

const modes = {
    light: { icon: Sun, next: "dark", name: "lightMode" },
    dark: { icon: Moon, next: "system", name: "darkMode" },
    system: { icon: Monitor, next: "light", name: "systemMode" },
} as const;

const mode = computed(() => modes[props.appearance]);
const current = computed(() => `${props.labels.theme}: ${props.labels[mode.value.name]}`);

// VoiceOver does not re-read a focused button whose name changed, so a press is announced here.
const pressed = ref(false);

function cycle(): void {
    pressed.value = true;
    emit("select", mode.value.next);
}
</script>

<template>
    <Button
        variant="ghost"
        size="icon"
        class="size-9"
        :aria-label="`${current}, ${labels[mode.next]}`"
        :data-appearance="appearance"
        data-slot="shell-theme-switcher"
        @click="cycle"
    >
        <component :is="mode.icon" aria-hidden="true" />
    </Button>
    <span role="status" class="sr-only" data-slot="shell-theme-status">{{ pressed ? current : "" }}</span>
</template>
