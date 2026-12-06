// The code a developer copies must work: every TypeScript snippet of the README and of the documents under docs/,
// and every `ts` example in the comments of src/, is type-checked here against the library's own sources.
//
// A snippet is wrapped in an async function (so it may await and declare what it likes), its imports are moved to
// the top of the module, and `...` (a value of the application) becomes a value of any type. The library's own
// names are imported for a snippet that uses them without importing them; the application's values that snippets
// take for granted (`client`, `area`, an item) are declared once, below.
import {existsSync, readdirSync, readFileSync} from "node:fs";
import {dirname, join, resolve} from "node:path";
import {fileURLToPath} from "node:url";
import ts from "typescript";
import {describe, expect, it} from "vitest";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const COMPILER_PATHS: Record<string, string[]> = {
    "stac-finder": ["src/index.ts"], "stac-finder/cog": ["src/cog.ts"], "stac-finder/toolkit": ["src/toolkit.ts"],
    "ria-geotiff": ["test/stubs/ria-geotiff.d.ts"],
};
/** Where LuciadRIA is not installed (the GitHub workflow), its imports are typed `any`: see test/stubs/luciad-ria.d.ts. */
const LUCIAD_STUB = existsSync(join(root, "node_modules/@luciad/ria/package.json")) ? [] : [join(root, "test/stubs/luciad-ria.d.ts")];
const ENTRIES = Object.entries(COMPILER_PATHS).filter(([name, [file]]) => name.startsWith("stac-finder") && existsSync(join(root, file)));

/** Values of the application that snippets take for granted. A snippet's own declaration of the same name wins. */
const PRELUDE = `
declare const client: import("stac-finder").StacClient;
declare const url: string, catalogUrl: string, collectionId: string, assetKey: string, token: string;
declare const area: import("stac-finder").Bbox, bbox: import("stac-finder").Bbox, datetime: string;
declare const item: import("stac-finder").StacItemJson, items: import("stac-finder").StacItemJson[];
declare const collection: import("stac-finder").StacCollectionJson;
declare const asset: import("stac-finder").StacAssetJson;
declare const west: number, south: number, east: number, north: number, id: string, key: string;
declare const catalog: import("stac-finder").StacClient, api: string;
declare const collections: { id: string }[], assets: import("stac-finder").StacItemJson["assets"];
declare const found: import("stac-finder").StacSelectionResult;
declare const page: import("stac-finder").StacItemCollectionJson, searchResult: import("stac-finder").StacItemJson;
declare const selection: import("stac-finder").StacSelection, filter: import("stac-finder").Cql2Json;
declare const drawnPolygon: import("stac-finder").GeoJsonArea, collectionJson: import("stac-finder").StacCollectionJson;
declare const allItems: import("stac-finder").StacItemJson[];
declare function translate(code: string, params?: Record<string, unknown>): string;
declare function show(...what: unknown[]): void;
declare function addWmsLayer(...what: unknown[]): void;
declare function addTileLayer(...what: unknown[]): void;
`;

interface Snippet { file: string; line: number; code: string }

/** The `ts` blocks of a Markdown file. */
function snippetsOf(file: string): Snippet[] {
    const lines = readFileSync(join(root, file), "utf8").split("\n");
    const out: Snippet[] = [];
    for (let i = 0; i < lines.length; i++) {
        if (!/^\s*```ts\s*$/.test(lines[i])) continue;
        const start = i + 1;
        const body: string[] = [];
        for (i++; i < lines.length && !/^\s*```\s*$/.test(lines[i]); i++) body.push(lines[i]);
        out.push({file, line: start + 1, code: body.join("\n")});
    }
    return out;
}

/** The `ts` examples in the comments of a source file: what a developer reads in the editor's hover. */
function examplesOf(file: string): Snippet[] {
    const lines = readFileSync(join(root, file), "utf8").split("\n");
    const out: Snippet[] = [];
    for (let i = 0; i < lines.length; i++) {
        if (!/^\s*\*\s*```ts\s*$/.test(lines[i])) continue;
        const start = i + 1;
        const body: string[] = [];
        for (i++; i < lines.length && !/^\s*\*\s*```\s*$/.test(lines[i]); i++) body.push(lines[i].replace(/^\s*\* ?/, ""));
        out.push({file, line: start + 1, code: body.join("\n")});
    }
    return out;
}

const sourceFiles = (): string[] => readdirSync(join(root, "src")).filter((f) => f.endsWith(".ts")).map((f) => `src/${f}`);
const documents = (): string[] => ["README.md", ...(existsSync(join(root, "docs")) ? readdirSync(join(root, "docs")).filter((f) => f.endsWith(".md") && f !== "API-REVIEW.md").map((f) => `docs/${f}`) : [])];

/** What the library exports, and from which entry. */
function libraryExports(): Map<string, string> {
    const program = ts.createProgram(ENTRIES.map(([, [file]]) => join(root, file)), {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler, noEmit: true, skipLibCheck: true, types: []});
    const checker = program.getTypeChecker();
    const names = new Map<string, string>();
    for (const [module, [file]] of ENTRIES) {
        const symbol = checker.getSymbolAtLocation(program.getSourceFile(join(root, file))!);
        for (const e of symbol ? checker.getExportsOfModule(symbol) : []) if (!names.has(e.name)) names.set(e.name, module);
    }
    // The reader the examples of stac-finder/cog hand over to (a stand-in: stac-finder does not depend on it).
    names.set("GeoTiffTileSetModel", "ria-geotiff");
    return names;
}

/** A snippet as a module: imports on top, the rest in an async function. */
function moduleOf(code: string, library: Map<string, string>): string | null {
    const lines = code.split("\n");
    // Fragments that are not statements (an object literal, a property list) are shown for reading, not copied.
    const first = lines.find((l) => l.trim() && !l.trim().startsWith("//"))?.trim() ?? "";
    if (first.startsWith("{") || /^[A-Za-z]+: /.test(first)) return null;
    const imports: string[] = [], body: string[] = [];
    for (let i = 0; i < lines.length; i++) {
        if (/^\s*import\s/.test(lines[i])) {
            let statement = lines[i];
            while (!/from\s+["'][^"']+["'];?\s*(\/\/.*)?$|^\s*import\s+["'][^"']+["'];?\s*(\/\/.*)?$/.test(statement) && i + 1 < lines.length) statement += `\n${lines[++i]}`;
            imports.push(statement);
        } else body.push(lines[i]);
    }
    // "..." standing for a value of the application; a spread (...name, ...(x)) is left alone.
    const text = body.join("\n").replace(/\.\.\.(?=\s*[;,)\n]|\s*\/\/|\s*$)/g, "(undefined as any)");
    const own = imports.join("\n");
    const assumed: string[] = [];
    for (const [name, module] of library) {
        if (new RegExp(`\\b${name}\\b`).test(own) || !new RegExp(`\\b${name}\\b`).test(text)) continue;
        if (new RegExp(`\\b(const|let|function|class|interface|type)\\s+${name}\\b`).test(text)) continue;
        assumed.push(`import {${name}} from "${module}";`);
    }
    return `${own}\n${assumed.join("\n")}\n${PRELUDE}\nexport async function snippet() {\n${text}\n}\n`;
}

function check(snippets: Snippet[], library: Map<string, string>): string[] {
    const files = new Map<string, string>();
    const origin = new Map<string, Snippet>();
    snippets.forEach((s, n) => {
        const text = moduleOf(s.code, library);
        if (text === null) return;
        const name = join(root, `test/.docs/snippet-${n}.ts`);
        files.set(name, text);
        origin.set(name, s);
    });
    const options: ts.CompilerOptions = {
        target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, strict: true, noEmit: true,
        skipLibCheck: true, lib: ["lib.es2023.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"], types: [], noUnusedLocals: false,
        baseUrl: root, paths: COMPILER_PATHS,
    };
    const host = ts.createCompilerHost(options);
    const read = host.readFile.bind(host), exists = host.fileExists.bind(host), source = host.getSourceFile.bind(host);
    host.readFile = (f) => files.get(f) ?? read(f);
    host.fileExists = (f) => files.has(f) || exists(f);
    host.getSourceFile = (f, v, ...rest) => (files.has(f) ? ts.createSourceFile(f, files.get(f)!, v) : source(f, v, ...rest));
    const program = ts.createProgram([...files.keys(), ...LUCIAD_STUB], options, host);
    const problems: string[] = [];
    for (const d of ts.getPreEmitDiagnostics(program)) {
        const s = d.file ? origin.get(d.file.fileName) : undefined;
        if (!s) continue;   // only what the snippets say; the library is checked by its own build
        problems.push(`${s.file}:${s.line} (snippet): ${ts.flattenDiagnosticMessageText(d.messageText, " ")}\n    ${d.file!.text.slice(d.start!, d.start! + Math.min(d.length ?? 60, 100)).split("\n")[0]}`);
    }
    return problems;
}

describe("the code in the documentation compiles", () => {
    const library = libraryExports();
    it("the check itself finds a wrong option, a wrong method and a wrong type", () => {
        const wrong = (code: string) => check([{file: "self", line: 1, code}], library).length;
        expect(wrong('const n: number = "a";')).toBe(1);
        expect(wrong("await client.search({collection: 1});")).toBe(1);
        expect(wrong("client.noSuchMethod();")).toBe(1);
        expect(wrong("const found = await client.search({collections: [collectionId]}).collect();\nfound[0].id;")).toBe(0);
    }, 120_000);

    it("the examples in the comments of src/", () => {
        const snippets = sourceFiles().flatMap(examplesOf);
        expect(snippets.length).toBeGreaterThan(40);
        expect(check(snippets, library)).toEqual([]);
    }, 120_000);

    for (const file of documents()) {
        it(file, () => {
            const snippets = snippetsOf(file);
            expect(check(snippets, library)).toEqual([]);
        }, 120_000);
    }
});
