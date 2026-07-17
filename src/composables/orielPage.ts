import type { InjectionKey } from "vue";

/**
 * Carries the envelope prop name from `OrielPage` down to `useOrielTableState`
 * so a table's URL-state visits can scope themselves to `only: [name]`
 * (ADR-0021 D5). `OrielPage` provides the locked value `'envelope'`; a table
 * mounted outside `OrielPage` finds nothing injected and falls back to an
 * unscoped visit.
 */
export const orielEnvelopePropKey: InjectionKey<string> = Symbol("orielEnvelopePropKey");
