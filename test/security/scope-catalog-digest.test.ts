import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function canonicalJson(value: unknown): string {
  if (value === null || typeof value === "boolean" || typeof value === "number" || typeof value === "string") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    return "{" + Object.keys(record).sort().map((key) =>
      JSON.stringify(key) + ":" + canonicalJson(record[key])
    ).join(",") + "}";
  }
  throw new TypeError("Scope catalog contains a non-JSON value.");
}

describe("Isabella authorization scope catalog integrity", () => {
  it("has a matching canonical SHA3-512 digest", () => {
    const catalog = JSON.parse(
      readFileSync("scripts/authz/isabella_scopes_catalog_v2.json", "utf8"),
    ) as Record<string, unknown>;
    const { catalogDigest, ...payload } = catalog;
    const expected = "sha3_512:" + createHash("sha3-512")
      .update(canonicalJson(payload), "utf8")
      .digest("hex");
    expect(catalogDigest).toBe(expected);
  });

  it("registers the checkout, cancellation and billing-read permissions", () => {
    const catalog = JSON.parse(
      readFileSync("scripts/authz/isabella_scopes_catalog_v2.json", "utf8"),
    ) as { scopes: Array<{ scope: string; tenantBound?: boolean }> };
    const scopes = new Set(catalog.scopes.map((entry) => entry.scope));
    expect(scopes.has("billing:read")).toBe(true);
    expect(scopes.has("billing:checkout")).toBe(true);
    expect(scopes.has("billing:cancel")).toBe(true);
  });
});
