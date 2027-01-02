import { createFileRoute } from "@tanstack/react-router";
import { timingSafeEqual } from "node:crypto";
import { config } from "@/lib/config";
import { SecuritySystem } from "@/lib/security";
import { dispatchDueRenewalNotices } from "@/lib/billing/renewal-notifications";

export const Route = createFileRoute("/api/billing-renewal-notices")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const headers = SecuritySystem.injectSecureHeaders(
          new Headers({ "content-type": "application/json" }),
        );
        headers.set("Cache-Control", "no-store");

        const cfg = config();
        const expected = cfg.CRON_SECRET || cfg.BILLING_CRON_TOKEN;
        if (!expected) {
          return new Response(
            JSON.stringify({
              ok: false,
              error: { code: "BILLING_CRON_NOT_CONFIGURED", message: "The renewal worker secret is not configured." },
            }),
            { status: 503, headers },
          );
        }

        const supplied = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
        const expectedBytes = Buffer.from(expected, "utf8");
        const suppliedBytes = Buffer.from(supplied, "utf8");
        if (expectedBytes.length !== suppliedBytes.length || !timingSafeEqual(expectedBytes, suppliedBytes)) {
          return new Response(
            JSON.stringify({
              ok: false,
              error: { code: "BILLING_CRON_UNAUTHORIZED", message: "Unauthorized." },
            }),
            { status: 401, headers },
          );
        }

        const result = await dispatchDueRenewalNotices();
        if (result.blocked) {
          return new Response(
            JSON.stringify({
              ok: false,
              error: { code: result.blocked, message: "Renewal processing is blocked by configuration or dependencies." },
              attempted: result.attempted,
              sent: result.sent,
              failed: result.failed,
              cancelled: result.cancelled ?? 0,
            }),
            { status: 503, headers },
          );
        }
        return new Response(
          JSON.stringify({ ok: result.failed === 0, ...result }),
          { status: result.failed ? 502 : 200, headers },
        );
      },
    },
  },
});
