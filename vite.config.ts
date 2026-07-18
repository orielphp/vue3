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
        rollupOptions: {
            external: [
                "vue",
                "@inertiajs/vue3",
                "@internationalized/date",
                "clsx",
                "tailwind-merge",
                "class-variance-authority",
                /^reka-ui(\/|$)/,
                "@vueuse/core",
                /^@vueuse\/integrations/,
                "sortablejs",
                "@lucide/vue",
                "@tanstack/vue-table",
                "vue-sonner",
            ],
        },
    },
});
