#!/usr/bin/env node
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const catalogPath = fileURLToPath(new URL("./isabella_scopes_catalog_v2.json", import.meta.url));
const mode = process.argv.includes("--write") ? "write" : "check";
if (process.argv.includes("--write") && process.argv.includes("--check")) {
  console.error("Choose exactly one mode: --check or --write.");
  process.exit(2);
}

function canonicalJson(value) {
  if (value === null || typeof value === "boolean" || typeof value === "number" || typeof value === "string") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  if (typeof value === "object") {
    return "{" + Object.keys(value).sort().map((key) =>
      JSON.stringify(key) + ":" + canonicalJson(value[key])
    ).join(",") + "}";
  }
  throw new TypeError("Scope catalog contains a non-JSON value.");
}

const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
const { catalogDigest: previousDigest, ...payload } = catalog;
const expectedDigest = "sha3_512:" + createHash("sha3-512")
  .update(canonicalJson(payload), "utf8")
  .digest("hex");

if (mode === "write") {
  catalog.catalogDigest = expectedDigest;
  writeFileSync(catalogPath, JSON.stringify(catalog, null, 2) + "\n", "utf8");
  process.stdout.write(expectedDigest + "\n");
} else if (previousDigest !== expectedDigest) {
  console.error("Scope catalog digest mismatch.");
  console.error("Expected: " + expectedDigest);
  console.error("Actual:   " + String(previousDigest));
  process.exit(1);
} else {
  process.stdout.write("Scope catalog digest verified: " + expectedDigest + "\n");
}
