#!/usr/bin/env tsx
import { execSync } from "child_process";
import { join, resolve } from "path";
import { existsSync, writeFileSync } from "fs";

const root = resolve(__dirname, "..", "..");
const spec = join(root, "backend", "docs", "openapi.json");
const out = join(root, "frontend", "src", "generated");

if (!existsSync(spec)) throw new Error("Run `make openapi` first – spec missing.");

execSync(
  `npx openapi-generator-cli generate \
     -i ${spec} \
     -g typescript-fetch \
     -c ${join(root, "openapi-config.yaml")} \
     -o ${out}`,
  { stdio: "inherit" }
);

// barrel file
writeFileSync(
  join(out, "index.ts"),
  `/* Auto‑generated barrel – DO NOT EDIT */\nexport * from "./src/runtime";\nexport * from "./src/apis";\nexport * from "./src/models";\n`
);
