<script setup lang="ts">
import { computed, defineComponent, inject, provide, toRef } from "vue";
import OrielFieldFrame from "@/components/fields/OrielFieldFrame.vue";
import OrielGridContext from "@/components/layout/OrielGridContext";
import { orielFormKey } from "@/composables/orielForm";
import { orielFusedKey } from "@/lib/fusedGroup";
import type { OrielNode } from "@/protocol";

/**
 * v5's FusedGroup: the member fields drawn as one bordered control under one label and one error.
 * The group owns the chrome through the shared field frame and aggregates its members' errors the
 * way v5 does, the first failing member in document order and its first message. The members are
 * ordinary field nodes that draw frameless inside it (`OrielFieldFrame` reads the fused context),
 * so each keeps a hidden label as its accessible name where v5 leaves it to the placeholder.
 */
defineOptions({ inheritAttrs: false, orielReceivesNode: true });

const props = defineProps<{
    /** The base `extraAttributes()`: the author's bag, bound last on the group element. */
    extraAttributes?: Record<string, unknown>;
    label?: string;
    hiddenLabel?: boolean;
    required?: boolean;
    inlineLabel?: boolean;
    columns?: number | Record<string, unknown>;
    extraFieldWrapperAttributes?: Record<string, unknown>;
    node: OrielNode;
}>();

const form = inject(orielFormKey, undefined);

const children = computed<OrielNode[]>(() => props.node.children ?? []);

const failing = computed<string[]>(() => {
    for (const child of children.value) {
        const name = child.props?.name;
        const errors = typeof name === "string" ? (form?.errorsFor(name) ?? []) : [];

        if (errors.length > 0) {
            return errors.slice(0, 1);
        }
    }

    return [];
});

// Complete literals, so Tailwind sees them and `check:classes` can grep them from the bundle.
const GROUP =
    "oriel-fused-group overflow-hidden rounded-lg border border-input shadow-xs focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 aria-invalid:border-destructive aria-invalid:focus-within:ring-destructive/20";

/** Provides the fused context from inside the frame's control slot, where the error id exists. */
const FusedScope = defineComponent({
    name: "OrielFusedScope",
    props: { describedBy: { type: String, default: undefined }, shownMessage: { type: String, default: undefined } },
    setup(scope, { slots }) {
        provide(orielFusedKey, {
            describedBy: toRef(() => scope.describedBy) as never,
            shownMessage: toRef(() => scope.shownMessage) as never,
        });

        return () => slots.default?.();
    },
});
</script>

<template>
    <OrielFieldFrame
        :label="label"
        :hidden-label="hiddenLabel"
        :inline-label="inlineLabel"
        :required="required"
        :label-for="false"
        :extra-field-wrapper-attributes="extraFieldWrapperAttributes"
        :error="failing[0]"
        :errors="failing"
        :slots="node.slots"
    >
        <template #control="{ describedBy: errorId, labelledBy }">
            <FusedScope :described-by="errorId" :shown-message="failing[0]">
                <div
                    role="group"
                    data-slot="fused-group"
                    :class="GROUP"
                    :aria-labelledby="labelledBy"
                    :aria-describedby="errorId"
                    :aria-invalid="failing.length > 0 ? true : undefined"
                    v-bind="extraAttributes"
                >
                    <OrielGridContext :nodes="children" :columns="columns" :default-columns="1" fused />
                </div>
            </FusedScope>
        </template>
    </OrielFieldFrame>
</template>
