# Inventario inicial de reutilización — perfil GitHub OsoPanda1

**Fecha:** 2027-01-02. **Alcance:** primer barrido del inventario visible, documentación y símbolos; NO es auditoría exhaustiva archivo-por-archivo de repositorios y ramas. Las capacidades descritas se basan en archivos encontrados, no en despliegues productivos demostrados.

## Repositorio canónico
- **OsoPanda1/isabella-ai-tina:** runtime web, registro de skills/herramientas, identidad, cuotas, PostgreSQL, Stripe, BookPI, CROWN/ARGUS, APIs, políticas, tests y scripts. Los cambios deben reutilizar estas autoridades, no crear una facturación paralela.

## Candidatos
| Repositorio | Hallazgo inicial | Prioridad | Condición previa |
|---|---|---|---|
| OsoPanda1/isabella-mexa | Vite/React, Express, APIs y PDP/authz runtime referidos por README; LICENSE declara MIT para código y CC BY 4.0 para docs | Alta para comparar patrones | Comparar implementación real, dependencias y test evidence antes de portar |
| OsoPanda1/ISABELLA-VERSION-TERMINUS-V6 | Referencia de arquitectura y runtime Terminus V6 | Alta como fuente de contratos | LICENSE declara propiedad reservada; no copiar sin autorización/licencia explícita |
| OsoPanda1/isabella-s-genesis-ai | UI Vite/React y módulos de gobernanza/skills; README indica despliegue/Supabase requieren validar migraciones/RLS | Media-alta | Root license no localizada; resolver antes de copiar |
| OsoPanda1/isabella-ai-genesis-yj | Árbol Genesis y documentos de licenciamiento canónico | Media-alta | Leer y reconciliar licencia exacta por archivo |
| OsoPanda1/isabella-ai-genesis-91037f85 | Prototipo de arquitectura cognitiva gobernada | Media | Confirmar licencia, pruebas, imports y divergencia con el core |
| OsoPanda1/isabella-villasenor-ai | Proyecto Next.js/v0 independiente | Media para comparación de UX | No se localizó root LICENSE en el primer barrido; validar derechos antes de portar |
| OsoPanda1/rdm-digital-hub | Plataforma territorial RDM Digital Hub | Media para skills/conocimiento | No se localizó root LICENSE; revisar derechos de contenidos, mapas, imágenes y datos comunitarios |
| OsoPanda1/kernel-tamv | README describe federación, eventos JSONL firmados, BookPI, recuperación y coordinación multi-repo | Media para contratos | Código/artefactos sin auditoría completa y licencia aún por confirmar |
| OsoPanda1/DOCUMENTACION-TAMV-DM-X4-e-ISABELLA-AI | Manuales, blueprints y contratos API/OpenAPI | Alta como fuente de especificación | Root LICENSE no localizado; revisar licencia de cada documento |
| OsoPanda1/tamvweb y tamv-orchestrator | Starter templates Lovable con documentación genérica | Baja hasta auditoría adicional | Identificar boilerplate y proyecto real antes de reutilizar |

## Activos encontrados en isabella-ai-tina
- **Skills:** src/lib/skills/registry.ts, src/lib/isabella-skill-executor.ts.
- **Herramientas:** src/core/runtime/tool-dispatch.ts, src/domains/ai/infrastructure/tools-catalog.ts.
- **Inferencia:** src/core/runtime/provider-registry.ts, src/lib/isabella-inference-engine.ts y src/lib/config.ts.
- **Gobernanza:** CROWN/policy gate, billing authorization/guard, PDP/authz-runtime y production authority.
- **ML:** src/lib/native-ml/, claim-radar y NCUA/epistemic evaluation; modelos/datasets y benchmarks deben revisarse antes de reclamos.
- **Evidencia:** BookPI y src/lib/economic-events.ts para idempotencia de webhooks.
- **Monetización:** src/lib/subscription.server.ts, src/lib/persistence/subscription-store.ts, src/lib/billing/stripe.ts, src/server-routes/api/billing.ts, src/components/Billing/SubscriptionPlans.tsx y repositorios de idempotencia.
- **Ops:** src/lib/env-schema.ts, .env.example, scripts/capability-matrix.mjs, scripts/production-preflight.mjs, scripts/secret-scan.mjs y scripts/smoke.mjs.

## Política de licencias
1. No asumir que dos repositorios del mismo propietario comparten licencia.
2. En isabella-ai-tina, revisar LICENSES.md, LICENSE-CONTROL.md, licencia de software, LICENSE-CONTENT, LICENSE-SOVEREIGN.md y avisos de terceros. Código, docs, marca, fuentes, modelos, datasets e imágenes son categorías distintas.
3. Terminus V6 declara propiedad reservada; no portarlo automáticamente a un repositorio Apache/MIT.
4. Si no se encuentra LICENSE, clasificar como LICENSE_UNKNOWN; no interpretar ausencia como permiso para copiar.
5. Antes de incorporar modelos/datasets, producir SBOM y verificar licencia, atribución, uso comercial, redistribución y requisitos de runtime.
6. El nombre de un módulo o su README no demuestra que el servicio, benchmark, modelo propio o deployment sea operativo.

## Siguiente barrido
Enumerar todos los repos, árboles, ramas y workflows; indexar exports/importers, endpoints, tablas/migraciones y pruebas; extraer licencias/SBOM; y clasificar cada capacidad CONCEPTUAL → IMPLEMENTED → INTEGRATED → TESTED → VERIFIED → DEPLOYED → HARDENED → CERTIFIED. Portar solo artefactos con derecho de uso confirmado.
