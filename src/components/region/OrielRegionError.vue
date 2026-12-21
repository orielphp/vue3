<script setup lang="ts">
import { router } from "@inertiajs/vue3";
import { ref } from "vue";
import { ORIEL_MOUNT_HEADER, orielFollowUp, orielLoadedHeaders, useOrielDeferredRegistry } from "@/composables/orielDeferred";
import { Button } from "@/components/ui/button";

/**
 * A deferred region that failed, and the one affordance that can fix it.
 *
 * Both deferred modes reach it. Their props are rescued server side, so a throwing factory is
 * reported and its path named in `rescuedProps`, which `<Deferred>`'s rescue slot and the visible
 * mode's own check switch on.
 *
 * `role="alert"` rather than `status`: the skeleton's polite announcement has been superseded, and
 * a section that will not load is the one thing on the page nothing else reports.
 *
 * The retry is the partial the region would have been fetched by. `rescuedProps` is recomputed per
 * response and Inertia's `mergeRescuedProps` drops any entry the new partial requested, so a
 * successful retry clears this state.
 */
const props = defineProps<{
    /** The dotted partial-reload path this region resolves under. */
    path: string;
    message: string;
    retryLabel: string;
}>();

const retrying = ref(false);
const deferred = useOrielDeferredRegistry();

function retry(): void {
    if (retrying.value) {
        return;
    }

    retrying.value = true;

    router.reload(orielFollowUp({
        only: [props.path],
        headers: { ...orielLoadedHeaders(deferred).headers, [ORIEL_MOUNT_HEADER]: "1" },
        onFinish: () => {
            retrying.value = false;
        },
    }));
}
</script>

<template>
    <div
        role="alert"
        data-slot="region-error"
        class="flex flex-col items-start gap-3 rounded-md border border-border bg-muted/40 p-4"
    >
        <p class="text-sm text-muted-foreground">{{ message }}</p>
        <Button
            data-slot="region-retry"
            variant="outline"
            size="sm"
            :disabled="retrying"
            @click="retry"
        >
            {{ retryLabel }}
        </Button>
    </div>
</template>
