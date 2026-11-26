<script setup lang="ts">
import { computed } from "vue";
import { modalIconClass } from "@/lib/colorVariant";
import { resolveIcon } from "@/lib/iconRegistry";

/** modalIcon() in a modal's header, decorative beside the heading that names the modal (ADR-0160). */
const props = defineProps<{ icon: string; color?: string }>();

const glyph = computed(() => resolveIcon(props.icon));
</script>

<template>
    <div v-if="glyph" data-slot="modal-icon" aria-hidden="true" class="inline-flex size-10 shrink-0 items-center justify-center rounded-full" :class="modalIconClass(color)">
        <component :is="glyph" class="size-5" />
    </div>
</template>
