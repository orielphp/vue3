const NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

const bound = new Set<string>();
let sheet: CSSStyleSheet | undefined;

/**
 * The class that binds an app's own colour name to the three fixed tokens the literal utilities in
 * colorVariant.ts read, or undefined when the name is not one: it fails the strict pattern (the
 * name becomes part of a CSS property name, so nothing else may reach the rule), or the app
 * defined no `--color-<name>` on the root. The rule goes in a constructed stylesheet, which a
 * content security policy allows where an inline style element would not.
 */
export function customColorClass(name: string): string | undefined {
    if (!NAME.test(name) || typeof document === "undefined") {
        return undefined;
    }

    if (!bound.has(name)) {
        if (getComputedStyle(document.documentElement).getPropertyValue(`--color-${name}`).trim() === "") {
            return undefined;
        }

        if (sheet === undefined) {
            sheet = new CSSStyleSheet();
            document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
        }

        const token = `var(--color-${name}`;

        sheet.insertRule(
            `.oriel-color-${name}{--oriel-color:${token});--oriel-color-foreground:${token}-foreground,var(--primary-foreground));--oriel-color-text:${token}-text,${token}))}`,
        );
        bound.add(name);
    }

    return `oriel-color-${name}`;
}

/** The token a chart reads for a custom name, or none. */
export function customColorToken(name: string): string | undefined {
    return customColorClass(name) === undefined ? undefined : `--color-${name}`;
}
