<script setup lang="ts">
import { ChevronLeftIcon, ChevronRightIcon, ChevronsLeftIcon, ChevronsRightIcon, MoreHorizontalIcon } from "@lucide/vue";
import { computed } from "vue";
import {
    Pagination,
    PaginationContent,
    PaginationEllipsis,
    PaginationFirst,
    PaginationItem,
    PaginationLast,
    PaginationNext,
    PaginationPrevious,
} from "@/components/ui/pagination";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { TableTr } from "@/lib/tableTranslations";

type PageOption = number | "all";

interface TablePagination {
    /** Absent on a cursor table, which pages by token (ADR-0100 D4). */
    page?: number;
    perPage: PageOption;
    /** Absent on a simple or cursor table, which skips the count, unless it is selectable. */
    total?: number;
    lastPage?: number;
    pageOptions: PageOption[];
    /** A simple table's "there is a next page", `Paginator::hasMorePages()`. */
    hasMorePages?: boolean;
    /** A cursor table's two tokens, each absent where there is no page that way. */
    previousCursor?: string;
    nextCursor?: string;
    /**
     * `extremePaginationLinks()` on the wire (ADR-0071): jump-to-first and
     * jump-to-last controls beside the numbered pager. Absent means off, which
     * is v5's default.
     */
    extremeLinks?: boolean;
}

// The pagination state, the composable's page and per-page handlers, and the
// table's string resolver (ADR-0020). The parent mounts this only when there
// are rows to page, so total is always at least one here.
const props = defineProps<{
    pagination: TablePagination;
    onPage: (page: number | string) => void;
    onPerPage: (value: unknown) => void;
    tr: TableTr;
}>();

const perPageLabel = computed(() => props.tr("perPage", "Rows per page"));
const allLabel = computed(() => props.tr("perPageAll", "All"));
const previousLabel = computed(() => props.tr("paginationPrevious", "Previous page"));
const nextLabel = computed(() => props.tr("paginationNext", "Next page"));
const moreLabel = computed(() => props.tr("paginationMore", "More pages"));
const firstLabel = computed(() => props.tr("paginationFirst", "First page"));
const lastLabel = computed(() => props.tr("paginationLast", "Last page"));

// Inside the same multi-page gate the numbered pager is behind, which is v5's
// own placement: its extreme links sit within `@if ((! $isSimple) &&
// $paginator->hasPages())`, so a single-page table draws neither them nor the
// pager (`support/resources/views/components/pagination/index.blade.php:118-134,
// 190-203`, v5.7.6).
const hasExtremeLinks = computed(() => props.pagination.extremeLinks === true);

// The record summary is interpolated client side (the ADR-0014 :token
// precedent): the server ships the template, the renderer fills the window it
// computes from the live page and per-page. last is clamped to total so the
// final page never overreports (ADR-0020).
// "all" is one page holding every matching row, so the window is the whole
// set rather than a slice. Reading it off page/total rather than off a resolved
// row count is what lets the wire carry the reader's chosen OPTION, so the
// control below still shows "All" after the round trip.
const rowsPerPage = computed(() =>
    props.pagination.perPage === "all" ? Math.max(1, props.pagination.total ?? 0) : props.pagination.perPage,
);

// ADR-0100 D4. v5 draws Simple and Cursor identically: Previous and Next, each
// only where there is a page that way, no summary and no numbered items
// (`support/resources/views/components/pagination/index.blade.php:16,28-62,
// 102-122`, v5.8.4). A table with no last page is one of the two (a
// selectable one still carries the matching total, which only selection reads),
// and a cursor table is the one with no page number: its targets are the tokens.
const counted = computed(() => props.pagination.lastPage !== undefined);

const previousTarget = computed(() => {
    const { page, previousCursor } = props.pagination;

    return page === undefined ? previousCursor : page > 1 ? page - 1 : undefined;
});

const nextTarget = computed(() => {
    const { page, hasMorePages, nextCursor } = props.pagination;

    return page === undefined ? nextCursor : hasMorePages === true ? page + 1 : undefined;
});

// v5's gate, ported (ADR-0055 D2, executed in the V3 session). The numbered
// pager and the previous/next controls are drawn only when there is a second
// page to reach: `@if ((! $isSimple) && $paginator->hasPages())` wraps the whole
// <ol> of items in v5.7.6's
// packages/support/resources/views/components/pagination/index.blade.php:118.
// The per-page control sits OUTSIDE that gate in v5 too (:60), and stays here
// unconditionally, because it is the only way back out of a page size the reader
// chose — "all" in particular collapses every table to one page by construction.
//
// Read off lastPage rather than off total/perPage: the server already resolved
// it, including the 'all' case where perPage is the literal string.
const hasPages = computed(() => (props.pagination.lastPage ?? 1) > 1);

const summaryLabel = computed(() => {
    const page = props.pagination.page ?? 1;
    const total = props.pagination.total ?? 0;
    const perPage = rowsPerPage.value;
    const first = total === 0 ? 0 : (page - 1) * perPage + 1;
    // One page holds every row. A records() array sends its default page size
    // beside all the rows it has, so a range read off perPage would claim fewer
    // than the page draws (the 2026-09-24 verdict on ADR-0103's member 3).
    const last = hasPages.value ? Math.min(page * perPage, total) : total;

    return props
        .tr("paginationSummary", "Showing :first to :last of :total results")
        .replaceAll(":first", String(first))
        .replaceAll(":last", String(last))
        .replaceAll(":total", String(total));
});
</script>

<template>
    <div class="flex flex-wrap items-center justify-between gap-4 py-4">
        <p v-if="counted" data-slot="table-pagination-summary" class="text-sm text-muted-foreground">
            {{ summaryLabel }}
        </p>

        <div class="flex items-center gap-2 text-sm text-muted-foreground" data-slot="table-per-page">
            <span>{{ perPageLabel }}</span>
            <Select :model-value="String(props.pagination.perPage)" @update:model-value="props.onPerPage">
                <SelectTrigger class="w-20" :aria-label="perPageLabel">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem v-for="option in props.pagination.pageOptions" :key="option" :value="String(option)">
                        {{ option === "all" ? allLabel : option }}
                    </SelectItem>
                </SelectContent>
            </Select>
        </div>

        <div v-if="!counted" class="flex items-center gap-2" data-slot="table-pagination-simple">
            <Button
                v-if="previousTarget !== undefined"
                variant="ghost"
                data-slot="table-pagination-previous"
                @click="props.onPage(previousTarget)"
            >
                <ChevronLeftIcon class="size-4" aria-hidden="true" />
                {{ previousLabel }}
            </Button>
            <Button
                v-if="nextTarget !== undefined"
                variant="ghost"
                data-slot="table-pagination-next"
                @click="props.onPage(nextTarget)"
            >
                {{ nextLabel }}
                <ChevronRightIcon class="size-4" aria-hidden="true" />
            </Button>
        </div>

        <Pagination
            v-else-if="hasPages"
            :page="props.pagination.page ?? 1"
            :total="props.pagination.total ?? 0"
            :items-per-page="rowsPerPage"
            @update:page="props.onPage"
        >
            <PaginationContent v-slot="{ items }">
                <PaginationFirst v-if="hasExtremeLinks" :aria-label="firstLabel">
                    <ChevronsLeftIcon class="size-4" />
                </PaginationFirst>
                <PaginationPrevious :aria-label="previousLabel">
                    <ChevronLeftIcon class="size-4" />
                </PaginationPrevious>
                <template v-for="(item, index) in items" :key="index">
                    <PaginationItem
                        v-if="item.type === 'page'"
                        :value="item.value"
                        :is-active="item.value === props.pagination.page"
                    >
                        {{ item.value }}
                    </PaginationItem>
                    <PaginationEllipsis v-else :index="index">
                        <MoreHorizontalIcon class="size-4" aria-hidden="true" />
                        <span class="sr-only">{{ moreLabel }}</span>
                    </PaginationEllipsis>
                </template>
                <PaginationNext :aria-label="nextLabel">
                    <ChevronRightIcon class="size-4" />
                </PaginationNext>
                <PaginationLast v-if="hasExtremeLinks" :aria-label="lastLabel">
                    <ChevronsRightIcon class="size-4" />
                </PaginationLast>
            </PaginationContent>
        </Pagination>
    </div>
</template>
