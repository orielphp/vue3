import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (name: string) => readFileSync(resolve(__dirname, "../styles", name), "utf8");

const oriel = read("oriel.css");
const tokens = read("tokens.css");

function toastVariables(css: string): string[] {
    const blocks = [...css.matchAll(/([^{}]*\[data-sonner-toast\][^{}]*)\{([^}]*)\}/g)].map((match) => match[2]!);

    return [...new Set(blocks.flatMap((body) => [...body.matchAll(/var\((--[\w-]+)/g)].map((match) => match[1]!)))];
}

const defined = (name: string) => new RegExp(`${name}\\s*:`).test(oriel) || new RegExp(`${name}\\s*:`).test(tokens);

describe("toast tokens", () => {
    it("reads at least the error toast's destructive pair, so the check below is not vacuous", () => {
        expect(toastVariables(oriel)).toEqual(expect.arrayContaining(["--destructive", "--destructive-foreground"]));
    });

    it("defines every token a toast reads in tokens.css or oriel.css", () => {
        expect(toastVariables(oriel).filter((name) => !defined(name))).toEqual([]);
    });
});
