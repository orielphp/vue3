<script setup lang="ts">
/**
 * Previous and next record inside the table's filtered, ordered set, with the reader's position in
 * it. Every decision is taken server side: the neighbours arrive as two resolved urls and the
 * position as two numbers, since an order is SQL and cannot travel.
 *
 * An edge is an absent url, and the control is disabled rather than removed. Oriel does not wrap
 * from first to last, because this chrome shows the position, and "Next" from "340 of 340" landing
 * on "1 of 340" would contradict the number. A disabled control keeps the boundary legible and the
 * chrome's width stable.
 *
 * An enabled side is a real `<a href>`, so modifier and middle clicks work natively and only a
 * plain click becomes an Inertia visit, as a table's row link does. A disabled side is a real
 * `<button disabled>`, since a disabled anchor is still followable by keyboard and middle click.
 *
 * The test hooks are `data-record-nav`: the vendored Button sets its own `data-slot="button"`, and
 * a second one on the same element would leave the surviving value to attribute-merge order.
 *
 * `disabled` is `true` or `undefined`, never `false`: the vendored Button forwards it as an
 * ordinary attribute, and on the `<a>` branch `false` stringifies into `disabled="false"`.
 */
import { router } from "@inertiajs/vue3";
import { ChevronLeftIcon, ChevronRightIcon } from "@lucide/vue";
import { computed } from "vue";
import { Button } from "@/components/ui/button";

const props = defineProps<{
    /** The neighbour urls. An absent side means the reader is at that edge. */
    previousUrl?: string;
    nextUrl?: string;
    /** The reader's 1-based position, absent when the record has left the set. */
    position?: number;
    total?: number;
    /** True when the record is no longer in the set the reader came from. */
    stale?: boolean;
    labels?: {
        label?: string;
        previous?: string;
        next?: string;
        position?: string;
        stale?: string;
    };
}>();

const navLabel = computed(() => props.labels?.label ?? "Record navigation");
const previousLabel = computed(() => props.labels?.previous ?? "Previous record");
const nextLabel = computed(() => props.labels?.next ?? "Next record");
const staleLabel = computed(() => props.labels?.stale ?? "This record is no longer in the list you came from.");

/**
 * The position readout, interpolated client side from the server's template, the pattern for every
 * chrome string with replacements (the pagination summary is the worked example): the translation
 * owns the wording and number order, the renderer the substitution.
 *
 * No live region: a navigation here is a full document visit, so the readout is read on arrival,
 * and announcing it would duplicate that.
 */
const positionLabel = computed(() => {
    if (props.position === undefined || props.total === undefined) {
        return "";
    }

    return (props.labels?.position ?? ":position of :total")
        .replaceAll(":position", String(props.position))
        .replaceAll(":total", String(props.total));
});

function onNavigate(event: MouseEvent, url: string | undefined): void {
    if (url === undefined) {
        return;
    }

    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
        return;
    }

    event.preventDefault();
    router.visit(url);
}
</script>

<template>
    <nav data-record-nav="root" :aria-label="navLabel" class="flex flex-wrap items-center gap-3">
        <p v-if="props.stale" data-record-nav="stale" class="text-sm text-muted-foreground">
            {{ staleLabel }}
        </p>

        <template v-else>
            <Button
                :as="props.previousUrl === undefined ? 'button' : 'a'"
                variant="outline"
                size="sm"
                data-record-nav="previous"
                class="min-h-9"
                :href="props.previousUrl"
                :disabled="props.previousUrl === undefined ? true : undefined"
                @click="onNavigate($event, props.previousUrl)"
            >
                <ChevronLeftIcon class="size-4" aria-hidden="true" />
                <span>{{ previousLabel }}</span>
            </Button>

            <p data-record-nav="position" class="text-sm text-muted-foreground">
                {{ positionLabel }}
            </p>

            <Button
                :as="props.nextUrl === undefined ? 'button' : 'a'"
                variant="outline"
                size="sm"
                data-record-nav="next"
                class="min-h-9"
                :href="props.nextUrl"
                :disabled="props.nextUrl === undefined ? true : undefined"
                @click="onNavigate($event, props.nextUrl)"
            >
                <span>{{ nextLabel }}</span>
                <ChevronRightIcon class="size-4" aria-hidden="true" />
            </Button>
        </template>
    </nav>
</template>
