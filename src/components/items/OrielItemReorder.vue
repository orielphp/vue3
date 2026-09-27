<script setup lang="ts">
import { ArrowDown, ArrowUp, GripVertical } from "@lucide/vue";
import { computed, nextTick, ref } from "vue";
import { Button } from "@/components/ui/button";

/**
 * One item's reorder controls, shared by the repeater's three layouts and the builder: the grip
 * (the pointer's drag handle, and an arrow-key path so a drag is never the only way) and v5's
 * reorderableWithButtons() pair. Internal, never registered or exported.
 *
 * Focus stays on the control that moved the item. The instance is keyed with its item, so a ref
 * still points at the moved control after the list re-renders; a button that went disabled at the
 * end of the list hands focus to its partner instead of dropping it on the body.
 */
const props = defineProps<{
    kind: "repeater" | "builder";
    position: number;
    count: number;
    grip: boolean;
    buttons: boolean;
    disabled: boolean;
    reorderLabel: string;
    moveUpLabel: string;
    moveDownLabel: string;
}>();

const emit = defineEmits<{ move: [to: number] }>();

const root = ref<HTMLElement | null>(null);

const gripAttrs = computed(() => ({ [`data-oriel-${props.kind}-grip`]: "" }));
const moveAttr = computed(() => `data-oriel-${props.kind}-move`);

function control(selector: string): HTMLElement | null {
    return root.value?.querySelector<HTMLElement>(selector) ?? null;
}

async function moveTo(to: number, refocus: () => HTMLElement | null): Promise<void> {
    if (props.disabled || to < 0 || to >= props.count) {
        return;
    }

    emit("move", to);
    await nextTick();
    refocus()?.focus();
}

function onGripKeydown(event: KeyboardEvent): void {
    const delta = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;

    if (delta === 0) {
        return;
    }

    event.preventDefault();
    void moveTo(props.position + delta, () => control(`[data-oriel-${props.kind}-grip]`));
}

function moveBy(direction: "up" | "down"): void {
    const partner = direction === "up" ? "down" : "up";
    const enabled = (which: string) => {
        const element = control(`[${moveAttr.value}="${which}"]`);

        return element !== null && !(element as HTMLButtonElement).disabled ? element : null;
    };

    void moveTo(props.position + (direction === "up" ? -1 : 1), () => enabled(direction) ?? enabled(partner));
}
</script>

<template>
    <div ref="root" class="inline-flex shrink-0 items-center gap-0.5" data-slot="oriel-item-reorder">
        <button
            v-if="grip"
            type="button"
            class="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-ring inline-flex cursor-grab items-center rounded-md p-1 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:pointer-events-none disabled:opacity-50"
            v-bind="gripAttrs"
            :disabled="disabled"
            :aria-label="reorderLabel"
            @keydown="onGripKeydown"
        >
            <GripVertical class="size-4" aria-hidden="true" />
        </button>

        <template v-if="buttons">
            <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                v-bind="{ [moveAttr]: 'up' }"
                :disabled="disabled || position === 0"
                :aria-label="moveUpLabel"
                @click="moveBy('up')"
            >
                <ArrowUp class="size-4" aria-hidden="true" />
            </Button>
            <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                v-bind="{ [moveAttr]: 'down' }"
                :disabled="disabled || position === count - 1"
                :aria-label="moveDownLabel"
                @click="moveBy('down')"
            >
                <ArrowDown class="size-4" aria-hidden="true" />
            </Button>
        </template>
    </div>
</template>
