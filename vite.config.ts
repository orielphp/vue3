import path from "node:path";
import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite";
import dts from "vite-plugin-dts";

export default defineConfig({
    plugins: [
        vue(),
        dts({ include: ["src"], processor: "vue" }),
    ],
    resolve: {
        alias: {
            "@": path.resolve(import.meta.dirname, "src"),
        },
    },
    build: {
        lib: {
            entry: "src/index.ts",
            formats: ["es"],
            fileName: "index",
        },
        sourcemap: true,
        rolldownOptions: {
            // One file per module, so a consumer's bundler splits the renderer as finely as its own
            // code: a component the registry loads on demand lands in that consumer's on demand
            // chunk, and an export nobody imports is shaken out.
            output: { preserveModules: true, preserveModulesRoot: "src", entryFileNames: "[name].js" },
            external: [
                "vue",
                "@inertiajs/vue3",
                "@internationalized/date",
                "clsx",
                "cn",
                "tailwind-merge",
                "class-variance-authority",
                /^reka-ui(\/|$)/,
                "@vueuse/core",
                /^@vueuse\/integrations/,
                "sortablejs",
                "@lucide/vue",
                "vue-sonner",
                // The standing-rule-2 exceptions (chart.js, easymde, nouislider, cropperjs,
                // vue-currency-input and the tiptap family). External so each adapter's dynamic
                // `import()` stays a bare specifier the host bundler splits into its own chunk,
                // and optional peers, so a consumer that renders none of these fields installs and
                // downloads none of them.
                /^chart\.js(\/|$)/,
                "easymde",
                "nouislider",
                "cropperjs",
                "vue-currency-input",
                // Subpaths too: a bundled `@tiptap/pm/*` would be a second ProseMirror beside the host's.
                /^@tiptap\/(\w|-)+(\/|$)/,
            ],
        },
    },
});
