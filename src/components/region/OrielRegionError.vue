<script setup lang="ts">
import { router } from "@inertiajs/vue3";
import { ref } from "vue";
import { orielLoadedHeaders, useOrielDeferredRegistry } from "@/composables/orielDeferred";
import { Button } from "@/components/ui/button";

/**
 * A deferred region that failed, and the one affordance that can fix it
 * (ADR-0070 D2/D4a).
 *
 * Reachable from a LOAD-triggered region only. That region rides
 * `Inertia::defer(..., rescue: true)`, so a throwing factory is reported
 * server-side and its path named in the page payload's `rescuedProps`, which is
 * what `<Deferred>`'s rescue slot switches on. A visible-triggered region rides
 * `Inertia::optional()`, which is not `Rescuable` at inertia-laravel v3.1.1, so
 * its failure is Inertia's own page-level dialog and never reaches here. That
 * asymmetry is the recorded cost of D4a and it is documented for authors rather
 * than papered over.
 *
 * `role="alert"` rather than `status`: the skeleton's polite announcement has
 * already been made and superseded, and a section that will not load is the one
 * thing on the page nothing else reports.
 *
 * The retry is the same partial the region would have been fetched by, which is
 * why it can succeed where the first attempt did not: `rescuedProps` is
 * recomputed per response, and inertia's own `mergeRescuedProps` drops any entry
 * the new partial requested, so a successful retry clears this state rather than
 * leaving it stuck beside fresh content.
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

    router.reload({
        only: [props.path],
        ...orielLoadedHeaders(deferred),
        onFinish: () => {
            retrying.value = false;
        },
    });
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
