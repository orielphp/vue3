// @ts-check
import js from "@eslint/js";
import eslintPluginVue from "eslint-plugin-vue";
import globals from "globals";
import tseslint from "typescript-eslint";

// The import convention (see CLAUDE.md): every cross-directory import in src/** and tests/** uses
// the "@/" alias. A bare "./Name" is for a same-directory sibling only, and parent-relative
// ("../") imports are forbidden. The vendored src/components/ui/** tree is excluded below.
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

            // Purely cosmetic rules that conflict with the codebase's established template style
            // (4-space indent, dense multi-attribute lines), which has no formatter behind it.
            "vue/html-indent": "off",
            "vue/max-attributes-per-line": "off",
            "vue/singleline-html-element-content-newline": "off",

            // Targets Options-API object props and misreads the `defineProps<T>()` plus
            // `withDefaults()` pattern used here, where an optional prop with no default is
            // intentionally undefined.
            "vue/require-default-prop": "off",

            // Allows ternary-for-side-effect branching (`cond ? a() : b()`).
            "@typescript-eslint/no-unused-expressions": ["error", { allowTernary: true }],

            // Leading underscore marks an intentionally unused parameter.
            "@typescript-eslint/no-unused-vars": [
                "error",
                { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
            ],
        },
    },
    {
        // The only three type aware rules (D26), kept narrow on purpose: each is a runtime bug
        // class the compiler cannot see, and none is in the non type aware recommended preset.
        // On .vue they read the script block's own types, so they report what a .ts file would;
        // a promise reached through an imported .vue resolves to an error type and is missed, not
        // misreported. Files outside tsconfig.json (scripts, *.config.*) stay on the cheap preset.
        files: ["src/**/*.{ts,vue}", "tests/**/*.ts"],
        languageOptions: {
            parserOptions: {
                projectService: true,
                tsconfigRootDir: import.meta.dirname,
                extraFileExtensions: [".vue"],
            },
        },
        rules: {
            "@typescript-eslint/no-floating-promises": "error",
            "@typescript-eslint/no-misused-promises": "error",
            "@typescript-eslint/switch-exhaustiveness-check": "error",
        },
    },
    {
        // Test specs mount several small inline `defineComponent(...)` harnesses in one file.
        files: ["tests/**/*.ts"],
        rules: {
            "vue/one-component-per-file": "off",
        },
    },
);
