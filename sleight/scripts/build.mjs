// node scripts/build.mjs            fetch the tracker, write demo/index.html
// node scripts/build.mjs --package  also make dist/sleight, the folder people download
// node scripts/build.mjs --check    fail if demo/index.html is out of date
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url)), at = (...p) => join(root, ...p), args = process.argv.slice(2);
const hash = (b, how, form) => createHash(how).update(b).digest(form);
async function get(url, how, form, want) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} answered ${r.status}`);
  const b = Buffer.from(await r.arrayBuffer());
  // Pinned, so a changed download stops the build.
  if (hash(b, how, form) !== want) throw new Error(`${url} is not the file this version was built for`);
  return b;
}

// The demo is the same modules in one file, without the camera parts' downloads.
const order = ["poses", "gestures", "performer", "relief", "link", "app"];
const code = order.map((name) => {
  const src = readFileSync(at("web", `${name}.js`), "utf8"), names = [...src.matchAll(/^export (?:const|function|class) (\w+)/gm)].map((m) => m[1]);
  const body = src.replace(/^import (\{[^}]+\}) from "\.\/(\w+)\.js";$/gm, "const $1 = lib.$2;").replace(/^export /gm, "");
  if (/^(import|export) /m.test(body)) throw new Error(`${name}: an import or export this script does not understand`);
  return `lib.${name} = (() => {\n${body}\nreturn { ${names.join(", ")} };\n})();`;
}).join("\n\n");
if (code.includes("</script")) throw new Error("source would close the script tag");
const html = readFileSync(at("web", "index.html"), "utf8").replace('<html lang="en">', '<html lang="en" data-preview="1">')
  .replace('<link rel="stylesheet" href="style.css">', () => `<style>\n${readFileSync(at("web", "style.css"), "utf8")}</style>`)
  .replace('<script type="module" src="app.js"></script>', () => `<script type="module">\nconst lib = {};\n${code}\n</script>`);
if (args.includes("--check")) {
  if (readFileSync(at("demo", "index.html"), "utf8") !== html) { console.error("demo/index.html is out of date: run npm run build"); process.exit(1); }
  process.exit();
}
mkdirSync(at("demo"), { recursive: true });
writeFileSync(at("demo", "index.html"), html);

if (!existsSync(at("web/tracker/hand_landmarker.task"))) {
  const work = mkdtempSync(join(tmpdir(), "sleight-"));
  const lib = await get("https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-1.5.0.tgz", "sha512", "base64", "xO/MMBsBGxJAdFMWOh4B95tPC4sP1p7qIYL3M3Is69r/h7/Vc0dfYAj4+MQRXQDG8TwwPzflgldiH/2FGrX6EQ==");
  const model = await get("https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task", "sha256", "hex", "fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1");
  writeFileSync(join(work, "lib.tgz"), lib);
  execFileSync("tar", ["-xzf", "lib.tgz"], { cwd: work });
  mkdirSync(at("web/tracker/wasm"), { recursive: true });
  cpSync(join(work, "package/vision_bundle.mjs"), at("web/tracker/vision_bundle.js"));
  for (const f of ["vision_wasm_internal.js", "vision_wasm_internal.wasm"]) cpSync(join(work, "package/wasm", f), at("web/tracker/wasm", f));
  for (const f of ["LICENSE", "NOTICE"]) cpSync(join(work, "package", f), at("web/tracker", f));
  writeFileSync(at("web/tracker/hand_landmarker.task"), model);
  rmSync(work, { recursive: true });
}
if (args.includes("--package")) {
  const out = at("dist/sleight");
  rmSync(at("dist"), { recursive: true, force: true }); mkdirSync(out, { recursive: true });
  for (const f of ["web", "windows", "Start sleight.bat", "LICENSE", "README.md"]) cpSync(at(f), join(out, f), { recursive: true });
  console.log(`Ready in ${out}`);
}
