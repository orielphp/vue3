// Run after `vite build` (package.json check:families): no member of a family is in the static import graph of
// dist/index.js, so a page downloads a family only through the registry's dynamic import (ADR-0175). A stray static
// import of OrielForm, a field or the table would put the family back in every consumer's first chunk.
import { readFileSync } from "node:fs";
import path from "node:path";

const dist = path.resolve("dist");
const imports = (file) =>
    [...readFileSync(file, "utf8").matchAll(/^(?:import|export)\s*(?:[^"';]*?from\s*)?"(\.[^"]+)"/gm)].map((match) => path.resolve(path.dirname(file), match[1]));

const reachable = new Set();
const walk = (file) => {
    if (!reachable.has(file)) {
        reachable.add(file);
        imports(file).forEach(walk);
    }
};

walk(path.join(dist, "index.js"));

const problems = [];
let members = 0;

for (const family of ["table", "form"]) {
    const modules = imports(path.join(dist, "families", `${family}.js`));

    members += modules.length;

    for (const file of modules) {
        if (reachable.has(file)) problems.push(`${path.relative(dist, file)} (the ${family} family) is in the static graph of dist/index.js`);
    }
}

// Controls: a parser that finds nothing would pass everything.
if (members < 20) problems.push(`the family modules were not read: ${members} members found`);
if (reachable.size < 200) problems.push(`dist/index.js was not walked: ${reachable.size} modules reached`);

if (problems.length > 0) {
    console.error(problems.join("\n"));
    process.exit(1);
}

console.log(`check:families ok: ${members} family members, none in the ${reachable.size} modules of the static graph`);
