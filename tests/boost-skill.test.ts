// The agent skill Laravel Boost installs from node_modules/@orielphp/vue3 (core ADR-0183). Boost
// copies each directory under resources/boost/skills, so these prove that what an agent reads there
// names things the published package has. Nothing here runs Boost.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..");
const skillsDir = join(root, "resources/boost/skills");
const read = (path: string): string => readFileSync(join(root, path), "utf8");

const skills = existsSync(skillsDir) ? readdirSync(skillsDir) : [];
const markdown = skills.flatMap((name) =>
    readdirSync(join(skillsDir, name), { recursive: true, encoding: "utf8" })
        .filter((file) => file.endsWith(".md"))
        .map((file) => ({ file: `${name}/${file}`, text: read(`resources/boost/skills/${name}/${file}`) })),
);
const all = markdown.map((entry) => entry.text).join("\n");
const matches = (text: string, pattern: RegExp): string[] => [...new Set([...text.matchAll(pattern)].map((match) => match[1]!))];

const exported = new Set(
    matches(read("src/index.ts"), /^export (?:type )?\{([^}]+)\}/gm)
        .flatMap((list) => list.split(","))
        .map((name) =>
            name
                .trim()
                .split(/\s+as\s+/)
                .at(-1)!,
        ),
);

describe("the Boost skill", () => {
    it("ships the renderer skill", () => {
        expect(skills).toContain("oriel-vue3-development");
    });

    it.each(skills)("%s has the frontmatter Boost needs, under its own directory name", (name) => {
        const frontmatter = read(`resources/boost/skills/${name}/SKILL.md`).match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? "";

        expect(frontmatter).toContain(`name: ${name}\n`);
        expect(frontmatter).toMatch(/^description: \S.+$/m);
        expect(name).not.toMatch(/\.\.|[/\\\0]/);
    });

    it.each(skills)("%s points at reference files that exist, and at every one", (name) => {
        const pointed = matches(read(`resources/boost/skills/${name}/SKILL.md`), /\]\((references\/[\w.-]+)\)/g);
        const folder = join(skillsDir, name, "references");
        const files = existsSync(folder) ? readdirSync(folder).map((file) => `references/${file}`) : [];

        expect(pointed.sort()).toEqual(files.sort());
    });

    it("imports and names only what the package exports", () => {
        const imported = matches(all, /import (?:type )?\{([^}]+)\} from ['"]@orielphp\/vue3['"]/g)
            .flatMap((list) => list.split(","))
            .map((name) => name.trim().replace(/^type /, ""));
        const named = matches(all, /`<?((?:Oriel[A-Z]\w*|(?:create|use|register|resolve)[A-Z]\w*))(?:\(\))?\s?\/?>?`/g);

        expect(imported.length).toBeGreaterThan(0);
        expect([...imported, ...named].filter((name) => !exported.has(name))).toEqual([]);
    });

    it("names only entry points the exports map publishes", () => {
        const published = Object.keys((JSON.parse(read("package.json")) as { exports: object }).exports);
        const named = matches(all, /@orielphp\/vue3(\/[\w./-]+)/g).map((path) => `.${path}`);

        expect(named.filter((path) => !published.includes(path))).toEqual([]);
    });

    it("names only CSS tokens the stylesheets or the renderer declare", () => {
        const declared = `${read("styles/tokens.css")}\n${read("styles/oriel.css")}`;
        const named = matches(all, /(?<![\w-])(--[a-z][a-z0-9-]*)/g).filter((token) => !token.endsWith("-"));

        expect(named.length).toBeGreaterThan(0);
        expect(named.filter((token) => !new RegExp(`${token}(?![\\w-])`).test(declared))).toEqual([]);
    });

    it("names only data-slot hooks and createOriel options the source has", () => {
        const source = readdirSync(join(root, "src"), { recursive: true, encoding: "utf8" })
            .filter((file) => /\.(vue|ts)$/.test(file))
            .map((file) => read(`src/${file}`))
            .join("\n");
        const slots = matches(all, /data-slot="([\w-]+)"/g);
        const options = matches(all, /createOriel\(\{\s*(\w+)/g);

        expect(slots.length).toBeGreaterThan(0);
        expect(slots.filter((slot) => !source.includes(`"${slot}"`))).toEqual([]);
        expect(options.filter((option) => !new RegExp(`^ {4}${option}\\?:`, "m").test(read("src/plugin.ts")))).toEqual([]);
    });

    it("is in the published tarball", () => {
        const output = JSON.parse(execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], { cwd: root, encoding: "utf8" })) as object;
        // npm 12 keys the report by package name, earlier versions send a list.
        const [pack] = Object.values(output) as [{ files: { path: string }[] }];
        const resources = pack.files.map((file) => file.path).filter((path) => path.startsWith("resources/"));

        expect(resources.sort()).toEqual(markdown.map((entry) => `resources/boost/skills/${entry.file}`).sort());
        expect(resources.length).toBeGreaterThan(0);
    });
});
