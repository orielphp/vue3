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
    /** Absent on a cursor table, which pages by token. */
    page?: number;
    perPage: PageOption;
    /** Absent on a simple or cursor table, which skips the count, unless it is selectable. */
    total?: number;
    lastPage?: number;
    /** Absent on a records() array, which sends no select it cannot honour. */
    pageOptions?: PageOption[];
    /** A simple table's "there is a next page". */
    hasMorePages?: boolean;
    /** A cursor table's two tokens, each absent where there is no page that way. */
    previousCursor?: string;
    nextCursor?: string;
    /**
     * `extremePaginationLinks()`: jump-to-first and jump-to-last beside the numbered pager. Absent
     * means off, v5's default.
     */
    extremeLinks?: boolean;
}

// Mounted only when there are rows, so total is at least one.
const props = defineProps<{
    pagination: TablePagination;
    onPage: (page: number | string) => void;
    onPerPage: (value: unknown) => void;
    tr: TableTr;
    // extraPaginationAttributes(): RAW, bound last so the author's key wins.
    extraAttributes?: Record<string, unknown>;
}>();

const perPageLabel = computed(() => props.tr("perPage", "Rows per page"));
const allLabel = computed(() => props.tr("perPageAll", "All"));
const previousLabel = computed(() => props.tr("paginationPrevious", "Previous page"));
const nextLabel = computed(() => props.tr("paginationNext", "Next page"));
const moreLabel = computed(() => props.tr("paginationMore", "More pages"));
const firstLabel = computed(() => props.tr("paginationFirst", "First page"));
const lastLabel = computed(() => props.tr("paginationLast", "Last page"));

// Inside the multi-page gate the numbered pager sits behind, as in v5, so a single-page table
// draws neither.
const hasExtremeLinks = computed(() => props.pagination.extremeLinks === true);

// The record summary is interpolated client side: the server ships the template and the renderer
// fills the window from the live page and per-page, clamping last to total. "all" is one page
// holding every matching row, read off page and total rather than a row count, so the control
// below still shows "All" after the round trip.
const rowsPerPage = computed(() =>
    props.pagination.perPage === "all" ? Math.max(1, props.pagination.total ?? 0) : props.pagination.perPage,
);

// v5 draws Simple and Cursor identically: Previous and Next, each only where there is a page that
// way, with no summary and no numbered items. A table with no last page is one of the two (a
// selectable one still carries the total, which only selection reads), and a cursor table has no
// page number, its targets being the tokens.
const counted = computed(() => props.pagination.lastPage !== undefined);

const previousTarget = computed(() => {
    const { page, previousCursor } = props.pagination;

    return page === undefined ? previousCursor : page > 1 ? page - 1 : undefined;
});

const nextTarget = computed(() => {
    const { page, hasMorePages, nextCursor } = props.pagination;

    return page === undefined ? nextCursor : hasMorePages === true ? page + 1 : undefined;
});

// As in v5, the numbered pager and previous and next controls are drawn only when there is a
// second page to reach, and the per-page control sits outside that gate, because it is the
// only way back out of a page size the reader chose; "all" collapses every table to one page.
// Read off lastPage, which the server resolved, including the 'all' case where perPage is a
// string.
const hasPages = computed(() => (props.pagination.lastPage ?? 1) > 1);

const summaryLabel = computed(() => {
    const page = props.pagination.page ?? 1;
    const total = props.pagination.total ?? 0;
    const perPage = rowsPerPage.value;
    const first = total === 0 ? 0 : (page - 1) * perPage + 1;
    // One page holds every row: a records() array sends its default page size beside all its rows,
    // so a range read off perPage would claim fewer than the page draws.
    const last = hasPages.value ? Math.min(page * perPage, total) : total;

    return props
        .tr("paginationSummary", "Showing :first to :last of :total results")
        .replaceAll(":first", String(first))
        .replaceAll(":last", String(last))
        .replaceAll(":total", String(total));
});
</script>

<template>
    <div class="flex flex-wrap items-center justify-between gap-4 py-4" data-slot="table-pagination" v-bind="props.extraAttributes">
        <p v-if="counted" data-slot="table-pagination-summary" class="text-sm text-muted-foreground">
            {{ summaryLabel }}
        </p>

        <div v-if="props.pagination.pageOptions" class="flex items-center gap-2 text-sm text-muted-foreground" data-slot="table-per-page">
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
                <ChevronLeftIcon class="rtl:rotate-180 size-4" aria-hidden="true" />
                {{ previousLabel }}
            </Button>
            <Button
                v-if="nextTarget !== undefined"
                variant="ghost"
                data-slot="table-pagination-next"
                @click="props.onPage(nextTarget)"
            >
                {{ nextLabel }}
                <ChevronRightIcon class="rtl:rotate-180 size-4" aria-hidden="true" />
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
                    <ChevronsLeftIcon class="rtl:rotate-180 size-4" />
                </PaginationFirst>
                <PaginationPrevious :aria-label="previousLabel">
                    <ChevronLeftIcon class="rtl:rotate-180 size-4" />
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
                    <ChevronRightIcon class="rtl:rotate-180 size-4" />
                </PaginationNext>
                <PaginationLast v-if="hasExtremeLinks" :aria-label="lastLabel">
                    <ChevronsRightIcon class="rtl:rotate-180 size-4" />
                </PaginationLast>
            </PaginationContent>
        </Pagination>
    </div>
</template>
