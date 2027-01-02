// Puts the four engines, unchanged, inside one HTML page, so the demo runs the
// same code as the tests. --check fails if the built page is out of date.
import { readFileSync, writeFileSync } from "node:fs";

const at = (p) => new URL(`../${p}`, import.meta.url);
const code = ["tapelens", "spreadlab", "signlens", "soundbench"].map((name) => {
  const src = readFileSync(at(`${name}/engine.mjs`), "utf8");
  const names = [...src.matchAll(/^export (?:const|function|class) (\w+)/gm)].map((m) => m[1]);
  const body = src.replace(/^export /gm, "");
  if (/^(import|export) /m.test(body)) throw new Error(`${name}: an import or export this script does not understand`);
  return `lib.${name} = (() => {\n${body}\nreturn { ${names.join(", ")} };\n})();`;
}).join("\n\n");
if (code.includes("</script")) throw new Error("source would close the script tag");
const html = readFileSync(at("demo/template.html"), "utf8").replace("/* ENGINES */", () => `const lib = {};\n${code}`);
if (process.argv.includes("--check")) {
  if (readFileSync(at("demo/index.html"), "utf8") !== html) { console.error("demo/index.html is out of date: run npm run demo"); process.exit(1); }
} else writeFileSync(at("demo/index.html"), html);
