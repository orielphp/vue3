import { enableAutoUnmount } from "@vue/test-utils";
import { afterEach, beforeAll } from "vitest";
import { installConsoleGuard } from "./console-guard";

// Imported inside the hook, after the test file's own vi.mock calls are registered: a static import
// here would load the renderer, and Inertia with it, before a file could mock them.
beforeAll(async () => {
    await (await import("./lazy-components")).loadLazyComponents();
});

// Registered first, so its check runs last: after the unmount below, whose own warnings count too.
installConsoleGuard();

// Hooks run in reverse order of registration: every mounted wrapper is unmounted first, so no
// component's timer or document listener outlives its test, and only then is the body emptied.
// A test never clears the body itself: that detaches the DOM of an app that is still mounted.
afterEach(() => {
    document.body.innerHTML = "";
});
enableAutoUnmount(afterEach);
