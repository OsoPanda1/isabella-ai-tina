import { describe, expect, it } from "vitest";
import { permissionFor } from "../../src/lib/permission-matrix";
import { checkPermission } from "../../src/lib/rbac";

describe("subscription billing authorization mapping", () => {
  it("maps checkout and self-service cancellation to dedicated permissions", () => {
    expect(permissionFor("billing", "read").permission).toBe("billing:read");
    expect(permissionFor("billing", "checkout").permission).toBe("billing:checkout");
    expect(permissionFor("billing", "cancel").permission).toBe("billing:cancel");
  });

  it("grants both operations to authenticated operators but not public guests", () => {
    expect(checkPermission({ role: "Operator" }, "billing:read").allowed).toBe(true);
    expect(checkPermission({ role: "Operator" }, "billing:checkout").allowed).toBe(true);
    expect(checkPermission({ role: "Operator" }, "billing:cancel").allowed).toBe(true);
    expect(checkPermission({ role: "Guest" }, "billing:read").allowed).toBe(false);
    expect(checkPermission({ role: "Guest" }, "billing:checkout").allowed).toBe(false);
    expect(checkPermission({ role: "Guest" }, "billing:cancel").allowed).toBe(false);
  });
});
