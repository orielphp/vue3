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
                // ADR-0056 D1, the standing-rule-2 exception. External for the
                // usual reason AND for one specific to it: externalising keeps
                // the adapter's dynamic `import("easymde")` a bare specifier in
                // dist, so the HOST bundler splits it into its own chunk and a
                // consumer with no markdown field never downloads its 483KB.
                // Bundling it here would inline that weight into index.js for
                // everyone. It is an OPTIONAL peer dependency for the same
                // reason: a consumer who never renders one need not install it.
                // ADR-0059 D1, the THIRD standing-rule-2 exception, external for
                // exactly the two reasons the previous two are: the adapter's
                // dynamic `import("chart.js")` stays a bare specifier in dist,
                // so the host bundler splits it into its own chunk and a
                // consumer with no chart and no stat sparkline never downloads
                // it. It is an OPTIONAL peer dependency for the same reason.
                "chart.js",
                "easymde",
                // ADR-0105 D1, the third standing-rule-2 exception, external for
                // the easymde reason: the adapter's dynamic `import("nouislider")`
                // stays a bare specifier, so the host splits it into its own chunk
                // and a consumer with no slider never downloads it.
                "nouislider",
                // ADR-0076 D1, the FOURTH standing-rule-2 exception, external
                // for the same two reasons. It is the smallest of the four by an
                // order of magnitude: gzip -9 over each package's own published
                // bundle measures it at 5,370 bytes against chart.js at 70,523
                // and EasyMDE at 106,698, so ADR-0059's "lightest of the three"
                // now names the second lightest. It also has ZERO runtime
                // dependencies, which means externalising buys less here than it
                // did for EasyMDE. It is done anyway, because the bound this
                // exception was granted under is that a consumer with no
                // currency field installs and downloads nothing, and an OPTIONAL
                // peer dependency plus the adapter's dynamic
                // `import("vue-currency-input")` ENFORCE that bound rather than
                // promising it.
                "vue-currency-input",
                // ADR-0057 D1, the second standing-rule-2 exception, external
                // for exactly the same two reasons as easymde above: the
                // adapter's dynamic imports stay bare specifiers in dist so the
                // HOST bundler splits them, and a consumer with no rich field
                // never downloads the 662KB. All eight are OPTIONAL peers.
                /^@tiptap\/(\w|-)+$/,
            ],
        },
    },
});
