// @ts-check
import js from "@eslint/js";
import eslintPluginVue from "eslint-plugin-vue";
import globals from "globals";
import tseslint from "typescript-eslint";

// Import-convention rule (see CLAUDE.md): every cross-directory import in
// src/** and tests/** must use the "@/" alias (mapped to src/ in
// vite.config.ts and tsconfig.json). A bare "./Name" is reserved for a
// same-directory sibling. Parent-relative ("../") imports are forbidden.
// The vendored src/components/ui/** tree is exempt and excluded below.
const noParentRelativeImports = {
    "no-restricted-imports": [
        "error",
        {
            patterns: [
                {
                    group: ["../**", "./*/**"],
                    message: "Relative imports that leave the current directory are forbidden. Use the '@/' alias for any cross-directory import (including a child subdirectory); a bare './Name' is only for a same-directory sibling.",
                },
            ],
        },
    ],
};

export default tseslint.config(
    {
        ignores: ["dist/**", "node_modules/**", "src/components/ui/**"],
    },
    {
        files: ["**/*.{js,mjs,cjs,ts,vue}"],
        extends: [
            js.configs.recommended,
            ...tseslint.configs.recommended,
            ...eslintPluginVue.configs["flat/recommended"],
        ],
        languageOptions: {
            ecmaVersion: "latest",
            sourceType: "module",
            globals: {
                ...globals.browser,
                ...globals.node,
            },
            parserOptions: {
                parser: tseslint.parser,
            },
        },
        rules: {
            ...noParentRelativeImports,

            // This codebase predates ESLint and has no Prettier/formatter config; its
            // established template style (4-space indent, dense multi-attribute lines)
            // predates and conflicts with these purely-cosmetic vue/flat/recommended
            // rules. Reformatting ~800 pre-existing locations to match them is out of
            // scope for a behavior-frozen import-convention sweep, so the formatting
            // layer is left to the project's existing convention.
            "vue/html-indent": "off",
            "vue/max-attributes-per-line": "off",
            "vue/singleline-html-element-content-newline": "off",

            // vue/require-default-prop targets the Options-API object-form prop
            // declaration; it does not understand the type-based `defineProps<T>()` +
            // `withDefaults()` pattern used everywhere in this codebase, where an
            // optional prop with no entry in withDefaults() is intentionally undefined
            // when absent. False positive on every optional typed prop without a
            // withDefaults() entry.
            "vue/require-default-prop": "off",

            // Idiomatic ternary-for-side-effect branching (e.g. `cond ? a() : b()`),
            // used in src/composables/orielSelection.ts. Documented rule option, not a
            // behavior change.
            "@typescript-eslint/no-unused-expressions": ["error", { allowTernary: true }],

            // Leading-underscore convention for intentionally-unused parameters (e.g.
            // a spied stub's ignored argument in tests).
            "@typescript-eslint/no-unused-vars": [
                "error",
                { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
            ],
        },
    },
    {
        // vue/one-component-per-file targets `Vue.component(...)`/SFC-per-file
        // hygiene; it does not fit test specs that intentionally mount several small
        // inline `defineComponent(...)` harnesses in one spec file.
        files: ["tests/**/*.ts"],
        rules: {
            "vue/one-component-per-file": "off",
        },
    },
);
