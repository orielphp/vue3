<script setup lang="ts">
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

interface TablePagination {
    page: number;
    perPage: number;
    total: number;
    lastPage: number;
    perPageOptions: number[];
}

// The pagination state, the composable's page and per-page handlers, and the
// resolved per-page label (its single tr() lookup stays in the parent). Mounted
// by the parent only when there are rows to page, so the state is always
// present here.
const props = defineProps<{
    pagination: TablePagination;
    onPage: (page: number) => void;
    onPerPage: (value: unknown) => void;
    perPageLabel: string;
}>();
</script>

<template>
    <div class="flex flex-wrap items-center justify-between gap-4 py-4">
        <div class="flex items-center gap-2 text-sm text-muted-foreground">
            <span>{{ props.perPageLabel }}</span>
            <Select :model-value="String(props.pagination.perPage)" @update:model-value="props.onPerPage">
                <SelectTrigger class="w-20" :aria-label="props.perPageLabel">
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
                <PaginationFirst />
                <PaginationPrevious />
                <template v-for="(item, index) in items" :key="index">
                    <PaginationItem
                        v-if="item.type === 'page'"
                        :value="item.value"
                        :is-active="item.value === props.pagination.page"
                    >
                        {{ item.value }}
                    </PaginationItem>
                    <PaginationEllipsis v-else :index="index" />
                </template>
                <PaginationNext />
                <PaginationLast />
            </PaginationContent>
        </Pagination>
    </div>
</template>
