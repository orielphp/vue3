<script setup lang="ts">
import { ChevronLeftIcon, ChevronRightIcon, MoreHorizontalIcon } from "@lucide/vue";
import { computed } from "vue";
import {
    Pagination,
    PaginationContent,
    PaginationEllipsis,
    PaginationItem,
    PaginationNext,
    PaginationPrevious,
} from "@/components/ui/pagination";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { TableTr } from "../../lib/tableTranslations";

interface TablePagination {
    page: number;
    perPage: number;
    total: number;
    lastPage: number;
    perPageOptions: number[];
}

// The pagination state, the composable's page and per-page handlers, and the
// table's string resolver (ADR-0020). The parent mounts this only when there
// are rows to page, so total is always at least one here.
const props = defineProps<{
    pagination: TablePagination;
    onPage: (page: number) => void;
    onPerPage: (value: unknown) => void;
    tr: TableTr;
}>();

const perPageLabel = computed(() => props.tr("perPage", "Rows per page"));
const previousLabel = computed(() => props.tr("paginationPrevious", "Previous page"));
const nextLabel = computed(() => props.tr("paginationNext", "Next page"));
const moreLabel = computed(() => props.tr("paginationMore", "More pages"));

// The record summary is interpolated client side (the ADR-0014 :token
// precedent): the server ships the template, the renderer fills the window it
// computes from the live page and per-page. last is clamped to total so the
// final page never overreports (ADR-0020).
const summaryLabel = computed(() => {
    const { page, perPage, total } = props.pagination;
    const first = total === 0 ? 0 : (page - 1) * perPage + 1;
    const last = Math.min(page * perPage, total);

    return props
        .tr("paginationSummary", "Showing :first to :last of :total results")
        .replaceAll(":first", String(first))
        .replaceAll(":last", String(last))
        .replaceAll(":total", String(total));
});
</script>

<template>
    <div class="flex flex-wrap items-center justify-between gap-4 py-4">
        <p data-slot="table-pagination-summary" class="text-sm text-muted-foreground">
            {{ summaryLabel }}
        </p>

        <div class="flex items-center gap-2 text-sm text-muted-foreground" data-slot="table-per-page">
            <span>{{ perPageLabel }}</span>
            <Select :model-value="String(props.pagination.perPage)" @update:model-value="props.onPerPage">
                <SelectTrigger class="w-20" :aria-label="perPageLabel">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem v-for="option in props.pagination.perPageOptions" :key="option" :value="String(option)">
                        {{ option }}
                    </SelectItem>
                </SelectContent>
            </Select>
        </div>

        <Pagination
            :page="props.pagination.page"
            :total="props.pagination.total"
            :items-per-page="props.pagination.perPage"
            @update:page="props.onPage"
        >
            <PaginationContent v-slot="{ items }">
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
            </PaginationContent>
        </Pagination>
    </div>
</template>
