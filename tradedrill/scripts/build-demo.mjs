// Put the real simulator, unchanged, inside one HTML page. Each module becomes a
// function that returns its exports, so the demo runs the same code as the tests.
import { readFileSync, writeFileSync } from "node:fs";

const at = (p) => new URL(`../${p}`, import.meta.url);
const parts = ["rng", "instruments", "book", "drills", "world", "run", "agents"].map((name) => {
  const src = readFileSync(at(`src/${name}.mjs`), "utf8");
  const names = [...src.matchAll(/^export (?:const|function|class) (\w+)/gm)].map((m) => m[1]);
  const body = src.replace(/^import (\{[^}]+\}) from "\.\/(\w+)\.mjs";$/gm, "const $1 = lib.$2;").replace(/^export /gm, "");
  if (/^(import|export) /m.test(body)) throw new Error(`${name}: an import or export this script does not understand`);
  return `lib.${name} = (() => {\n${body}\nreturn { ${names.join(", ")} };\n})();`;
});
const code = `const lib = {};\n${parts.join("\n\n")}`;
if (code.includes("</script")) throw new Error("source would close the script tag");
const html = readFileSync(at("demo/template.html"), "utf8").replace("/* SIMULATOR */", () => code);
if (process.argv.includes("--check")) {
  if (readFileSync(at("demo/index.html"), "utf8") !== html) { console.error("demo/index.html is out of date: run npm run demo"); process.exit(1); }
} else writeFileSync(at("demo/index.html"), html);
