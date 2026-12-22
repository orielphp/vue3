import type { InjectionKey } from "vue";

/**
 * What a ModalTableSelect's slide-over hands the table inside it: the value to tick on open, and
 * where each change of selection goes, with the labels of the picked rows. Its presence also keeps
 * the table's state out of the address bar and the history, as v5's picker keeps none.
 */
export interface OrielTableSelectContext {
    initialKeys: () => string[];
    changed: (keys: string[], labels: Map<string, string>) => void;
    // The table's own query parameters, kept by the field so they outlive the slide-over's
    // content, and whether one of its visits is in flight.
    visits: { params: Array<[string, string]>; inFlight: boolean };
    // Present for a picker whose table is posted for: asks for it again under `visits.params`,
    // in place of a page visit.
    load?: () => Promise<void>;
}

export const orielTableSelectKey: InjectionKey<OrielTableSelectContext> = Symbol("oriel-table-select");
