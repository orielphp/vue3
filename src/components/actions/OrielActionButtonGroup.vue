<script setup lang="ts">
import { computed, onMounted, onUpdated, ref } from "vue";
import OrielNodeRenderer from "@/components/OrielNodeRenderer";
import { ButtonGroup } from "@/components/ui/button-group";
import type { OrielNode } from "@/protocol";

/**
 * buttonGroup(): v5 draws the group's actions inline as `<div class="fi-btn-group">`, each in its
 * BUTTON view (ActionGroup::toEmbeddedHtml(), getActions()), so every child renders through the
 * registry as it would anywhere else, and a nested group is its own menu trigger in the run.
 *
 * The run is a WAI-ARIA toolbar: one tab stop, with the arrow keys, Home and End moving between
 * the buttons (a roving tabindex). A plain group has no keyboard model, so arrow keys there would
 * be undiscoverable. Internal: drawn by OrielActionGroup, never registered.
 */
const props = defineProps<{
    node: OrielNode;
    /** Each child's class, which a table row passes so the run draws at the row's compact size. */
    itemClass?: (child: OrielNode) => string;
}>();

const children = computed<OrielNode[]>(() => props.node.children ?? []);
const label = computed(() => props.node.props?.label as string | undefined);

const toolbar = ref<{ $el?: HTMLElement } | null>(null);
let active: HTMLButtonElement | null = null;

// The children's own Button elements: the tooltip and menu triggers render as-child, and dialogs
// and menus teleport out, so each child's button is a direct child of the run.
function buttons(): HTMLButtonElement[] {
    return [...(toolbar.value?.$el?.querySelectorAll<HTMLButtonElement>(":scope > button") ?? [])];
}

function rove(): void {
    const all = buttons();

    if (active === null || !all.includes(active) || active.disabled) {
        active = all.find((button) => !button.disabled) ?? null;
    }

    for (const button of all) {
        button.tabIndex = button === active ? 0 : -1;
    }
}

onMounted(rove);
onUpdated(rove);

function onFocusin(event: FocusEvent): void {
    if (event.target instanceof HTMLButtonElement && buttons().includes(event.target)) {
        active = event.target;
        rove();
    }
}

function onKeydown(event: KeyboardEvent): void {
    const enabled = buttons().filter((button) => !button.disabled);
    const index = enabled.indexOf(event.target as HTMLButtonElement);

    if (index === -1) {
        return;
    }

    const forward = getComputedStyle(toolbar.value!.$el!).direction === "rtl" ? -1 : 1;
    const next = {
        ArrowRight: (index + forward + enabled.length) % enabled.length,
        ArrowLeft: (index - forward + enabled.length) % enabled.length,
        Home: 0,
        End: enabled.length - 1,
    }[event.key];

    if (next === undefined) {
        return;
    }

    event.preventDefault();
    enabled[next]!.focus();
}
</script>

<template>
    <!--
      v5's fi-btn-group: one ring around the run, square inner corners, and a 1px divider before
      every inner button, all on logical sides as v5's are, so a right to left page rounds its
      visually outer ends. The vendored horizontal variant is physical (rounded-l/r), so the null
      orientation leaves it off. The children's own borders go transparent so an outlined child
      does not draw a second edge inside the ring.
    -->
    <ButtonGroup
        ref="toolbar"
        role="toolbar"
        :orientation="null"
        :aria-label="label"
        class="rounded-lg shadow-xs ring-1 ring-border *:border-transparent! [&>*:not(:first-child)]:rounded-s-none [&>*:not(:last-child)]:rounded-e-none [&>*:not(:first-child)]:border-s-0 [&>*:not(:first-child)]:shadow-[-1px_0_0_0_var(--border)] rtl:[&>*:not(:first-child)]:shadow-[1px_0_0_0_var(--border)]"
        @keydown="onKeydown"
        @focusin="onFocusin"
    >
        <OrielNodeRenderer v-for="(child, index) in children" :key="child.key ?? index" :node="child" :class="itemClass?.(child)" />
    </ButtonGroup>
</template>
