// Zero-dependency build: main.ts -> main.js
// Uses Node's built-in TypeScript type stripping (Node 22.18+).
// main.ts only uses erasable type syntax, so no compiler install is needed.
// Usage: node build.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const source = readFileSync(new URL("./main.ts", import.meta.url), "utf8");
const js = stripTypeScriptTypes(source);
writeFileSync(
  new URL("./main.js", import.meta.url),
  "// Generated from main.ts by `node build.mjs`. Do not edit by hand.\n" + js,
);
console.log("Built main.js from main.ts");
