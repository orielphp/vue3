// Run after `vite build` (package.json check:exports): the published surface exports no component the default registry
// resolves (ADR-0052 D2, decision D4). tests/public-exports.test.ts checks the same against src; this reads the build.
import { readFileSync } from "node:fs";

const dts = readFileSync("dist/index.d.ts", "utf8");
const built = await import(new URL("../dist/index.js", import.meta.url));

// `export { a, default as B } from '...'` lines are the value exports; `export type { ... }` has no brace right after export.
const exported = [...dts.matchAll(/^export \{([^}]+)\}/gm)]
    .flatMap((match) => match[1].split(","))
    .map((item) => item.trim().split(/\s+as\s+/).at(-1))
    .filter(Boolean);

// The registry keeps no list of its types, so they are read off createDefaultRegistry's literal in the source.
const source = readFileSync("src/registry.ts", "utf8");
const start = source.indexOf("return createRegistry({", source.indexOf("export function createDefaultRegistry"));
const literal = source.slice(start, source.indexOf("...components,", start));
const types = [...literal.matchAll(/^ {8}(?:"([^"]+)"|([A-Za-z]\w*)):/gm)].map((match) => match[1] ?? match[2]);
const registry = built.createDefaultRegistry();
const components = new Set(types.map((type) => registry.resolve(type)));

const problems = [];

// Controls: a parser that finds nothing would pass everything.
for (const control of ["OrielShell", "OrielNodeRenderer", "createDefaultRegistry"]) {
    if (!exported.includes(control)) problems.push(`dist/index.d.ts was not parsed: it should export ${control}`);
}

if (types.length < 40 || components.has(undefined)) {
    problems.push(`the registry types were not read: ${types.length} found, ${types.filter((type) => registry.resolve(type) === undefined).join(", ")} unresolved`);
}

for (const name of exported) {
    if (!(name in built)) problems.push(`dist/index.d.ts exports ${name}, which dist/index.js does not`);
    else if (components.has(built[name])) problems.push(`${name} is a component the default registry resolves, so it must not be exported`);
}

if (problems.length > 0) {
    console.error(problems.join("\n"));
    process.exit(1);
}

console.log(`check:exports ok: ${exported.length} exports, ${components.size} registry components, none exported`);
