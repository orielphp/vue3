import { beforeAll } from "vitest";

// Imported inside the hook, after the test file's own vi.mock calls are registered: a static import
// here would load the renderer, and Inertia with it, before a file could mock them.
beforeAll(async () => {
    await (await import("./lazy-components")).loadLazyComponents();
});
