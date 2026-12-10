import { createDefaultRegistry } from "@/registry";
import { lazyState } from "@/lib/lazyComponent";

/**
 * The default registry's on demand types: the six with a chunk of their own, and one member of each
 * family, whose chunk makes every member drawable (the table family, the form family).
 */
export const LAZY_TYPES = ["rich-editor", "date-picker", "date-time-picker", "time-picker", "color-picker", "rule-builder", "table", "form"] as const;

/**
 * The one wait for on demand components: loads every lazy type, so a test that mounts one draws
 * the real component, as a page does once the chunk has landed. Run before each file's tests (the
 * setup file), after the file's own mocks are registered, so the loaded modules see them.
 */
export async function loadLazyComponents(): Promise<void> {
    const registry = createDefaultRegistry();

    await Promise.all(LAZY_TYPES.map((type) => lazyState(registry.resolve(type))?.load()));
}
