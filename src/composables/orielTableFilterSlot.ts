import type { Component, ComputedRef, InjectionKey, Ref } from "vue";
import type { TableFilterState } from "@/composables/orielTableState";
import type { OrielNode } from "@/protocol";

/** The table's filtersFormSchema(): the author's layout tree, its slot nodes naming filters. */
export const filtersFormSchemaKey: InjectionKey<Ref<OrielNode[] | undefined>> = Symbol("oriel.table.filtersFormSchema");

/** What a `table-filter-slot` node draws: the filter form's own cell, and the filters it can name. */
export const filterSlotKey: InjectionKey<{ cell: Component; filters: ComputedRef<TableFilterState[]> }> = Symbol("oriel.table.filterSlot");
