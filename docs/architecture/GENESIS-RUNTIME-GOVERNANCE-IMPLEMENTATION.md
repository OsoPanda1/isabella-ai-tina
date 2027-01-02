# Genesis Runtime Governance — implementation status

This change adds a versioned Canonical Action Representation (CAR), Ed25519 principal verification, single-use permit abstraction, commit-time policy/premises recheck, hash-chain audit interface, memory-origin attenuation, and PostgreSQL schema for permits, evidence, lineage, and outbox.

## Enforcement model

The cognitive model is an untrusted proposer. The action boundary validates a principal signature and explicit policy allowlists, checks capability sinks and egress constraints, snapshots policy/premises, issues a short-lived permit, then re-reads policy, premises, dependency readiness and route eligibility immediately before consuming the permit. It appends the ALLOW decision before invoking the executor. Exceptions and uncertain effect outcomes fail closed.

## Production blockers (explicit)

- In-memory permit and audit implementations are test adapters only. Production requires PostgreSQL atomic conditional consumption and a durable append-and-sync audit sink.
- The SQL schema is not automatically applied. Integrate it into the authoritative migration runner and review tenant isolation/RLS before deployment.
- Ed25519 keys must be provisioned outside the model process. A trusted public-key registry and protected permit-signing key are required.
- Every effectful tool, skill, MCP, shell, filesystem, database and network adapter must be wired through this boundary; this commit alone does not prove universal mediation.
- eBPF LSM, Firecracker microVMs, vsock mediation, WebAuthn, HSM custody and remote destination idempotency require host-level implementation and independent adversarial tests.
- A hash chain is not WORM and is not durable when using the in-memory test adapter.
- Outbox delivery is at-least-once unless the destination honors idempotency or provides reconciliation/compensation.

## Required release gates

1. Wire all effectful adapters through the boundary and remove bypass paths.
2. Implement production PostgreSQL permit/audit adapters; apply the migration through the canonical runner.
3. Add RLS/tenant isolation, permit revocation, signature verification, and key rotation.
4. Integrate independently verified human step-up approval.
5. Prove offline local inference with egress disabled.
6. Deploy and verify kernel/VM isolation; test child-process and syscall bypass.
7. Run typecheck, lint, full tests, security scan, migration tests and build on the exact commit.
