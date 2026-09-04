<script setup lang="ts">
/**
 * ADR-0075: previous and next record, inside the table's own filtered, ordered
 * set, with the reader's position in it.
 *
 * Every decision here is already taken server side. The neighbours arrive as
 * two resolved urls and the position as two numbers, because an ORDER is SQL and
 * cannot travel, so this adapter draws a descriptor rather than computing one.
 *
 * AN EDGE IS AN ABSENT URL, and the control is DISABLED rather than removed.
 * The consumer this capability comes from wraps instead — previous from the
 * first record goes to the last — and Oriel deliberately does not, because this
 * chrome also shows the position: "Next" from "340 of 340" landing on "1 of 340"
 * would contradict the number beside it. A disabled control keeps the boundary
 * legible and the chrome's width stable between records.
 *
 * An enabled side is a real `<a href>`, so modifier and middle clicks keep
 * working natively and only the plain click is intercepted for an Inertia visit,
 * which is exactly what a table's row link does. A disabled side is a real
 * `<button disabled>` rather than an anchor carrying `aria-disabled`, because a
 * disabled anchor is still followable by keyboard and middle click.
 *
 * The test hooks are `data-record-nav` rather than `data-slot`: the vendored
 * Button sets its own `data-slot="button"`, and adding a second one to the same
 * element leaves which value survives up to attribute-merge order rather than to
 * this file.
 *
 * `disabled` is passed as `true` or `undefined`, never `false`. The vendored
 * Button forwards it through reka's `Primitive` as an ordinary attribute, and on
 * the `<a>` branch a literal `false` stringifies into `disabled="false"` — a
 * meaningless attribute on an anchor whose mere presence is the sort of thing a
 * stylesheet or an assistive technology can read as the opposite of what it
 * says. Caught by the edge fixture's own rendering test.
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
 * The position readout, interpolated client side from the template the server
 * sent. That split is the house pattern for every chrome string carrying
 * replacements (the pagination summary is the worked example): the package
 * translation owns the wording and the order of the numbers, the renderer owns
 * the substitution.
 *
 * No live region. A navigation here is a full document visit, so the readout is
 * simply read on arrival; announcing it would either duplicate that or fire on a
 * change the reader did not make.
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
