import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite";
import dts from "vite-plugin-dts";

export default defineConfig({
    plugins: [
        vue(),
        dts({ include: ["src"], processor: "vue" }),
    ],
    build: {
        lib: {
            entry: "src/index.ts",
            formats: ["es"],
            fileName: "index",
        },
        sourcemap: true,
        rollupOptions: {
            external: ["vue", "@inertiajs/vue3"],
        },
    },
});
