# Isabella Villaseñor AI Genesis

**TAMV Online Network · Gobernanza determinista, inferencia y ejecución auditable**

Isabella es una arquitectura de orquestación cognitiva gobernada. Los modelos proponen; los componentes de identidad, políticas y ejecución autorizan o rechazan efectos. El proyecto busca operar local-first, preservar la procedencia de la información y mantener evidencia verificable de las decisiones.

> **Regla de verdad:** documentado ≠ implementado; implementado ≠ integrado; integrado ≠ probado; probado ≠ verificado; verificado ≠ desplegado; desplegado ≠ endurecido; endurecido ≠ certificado. Todo porcentaje debe derivarse de requisitos ponderados con evidencia identificable, no de estimaciones subjetivas.

## Estado actual

- **Versión declarada en `package.json`:** 4.3.3.
- **Runtime de gobernanza Genesis:** en desarrollo en la rama `feat/genesis-runtime-governance-2027-01-01`, PR [#509](https://github.com/OsoPanda1/isabella-ai-tina/pull/509).
- **Producción:** no declarada ni demostrada por esta rama.
- **CI:** las ejecuciones observadas finalizaron con `startup_failure` y no proporcionaron trabajos ejecutados; por ello no existe evidencia de que typecheck, lint, tests, build o análisis de seguridad hayan pasado para el commit de esta rama.
- **Porcentaje de avance a producción:** **PENDIENTE DE LÍNEA BASE REPRODUCIBLE**. Se retira la cifra anterior de ≈80% porque la evidencia citada estaba fechada y no prueba el estado actual del commit. El porcentaje se publicará cuando se complete el inventario, se ejecuten los gates y se registre el commit exacto.
- **Certificación externa:** no acreditada.

Consulta la [Rúbrica Canónica de Preparación para Producción](docs/quality/CANONICAL-PRODUCTION-READINESS-RUBRIC.md), que define pesos, estados, evidencia, bloqueos y fórmula de puntuación.

## Principios de arquitectura

1. **Separación de autoridad:** el LLM/SLM produce propuestas no confiables; nunca es la autoridad final de permisos.
2. **Fail-closed:** errores de identidad, política, evidencia, autorización, almacenamiento de auditoría o validación impiden efectos sensibles.
3. **Mediación completa:** cada efecto con side effects debe atravesar una única frontera de ejecución gobernada; los caminos alternativos se consideran defectos críticos.
4. **Autorización en tiempo de compromiso:** política, premisas, grant, ruta y payload se revalidan inmediatamente antes del efecto.
5. **Atenuación de capacidades:** delegar una tarea no puede ampliar permisos ni habilitar egress prohibido.
6. **Procedencia de memoria:** resúmenes y reescrituras heredan la clasificación de menor confianza de sus ancestros.
7. **Evidencia verificable:** hashes y firmas aportan detección de manipulación, pero no equivalen por sí solos a almacenamiento WORM, custodia HSM ni certificación externa.
8. **Local-first:** proveedores remotos son adaptadores explícitos, optativos y sujetos a clasificación de datos y política de salida.
9. **Control humano:** las operaciones de alto riesgo pueden requerir aprobación humana autenticada, vinculada al payload exacto y de un solo uso.
10. **Evidencia por commit:** todos los informes de avance deben identificar SHA, ambiente, fecha, comandos, resultados y artefactos.

## Flujo operativo objetivo

```text
Entrada / solicitud
      |
      v
Identidad + tenant + scopes
      |
      v
Normalización CAR + procedencia de datos
      |
      v
Policy Engine / CROWN / cuotas / capability checks
      |
      +---- DENY / DEFER / NO_VERDICT ----> Auditoría durable + respuesta segura
      |
      v
Aprobación humana cuando aplique
      |
      v
CommitGate: política + premisas + grant + ruta + payload
      |
      v
Ejecutor confinado / adaptador autorizado
      |
      v
Recibo de resultado + outbox idempotente + auditoría
```

## Módulos de la implementación Genesis

| Módulo | Ruta en esta rama | Alcance | Estado real |
|---|---|---|---|
| CAR y frontera de acción | `src/lib/genesis/runtime/action-boundary.ts` | Canonicalización, firma principal, checks de policy/capability, revalidación de commit | Implementación inicial; integración universal no demostrada |
| Memoria y linaje | `src/lib/genesis/runtime/memory-lineage.ts` | Etiquetas de autoridad y herencia conservadora de procedencia | Módulo inicial; persistencia y conexión al retrieval pendientes |
| Adaptadores PostgreSQL | `src/lib/genesis/runtime/postgres-stores.ts` | Store de permisos de un uso y sink de auditoría firmado | Código añadido; typecheck, pruebas con PostgreSQL y migración real pendientes |
| Esquema de datos | `supabase/migrations/20270101010000_genesis_runtime_governance.sql` | Permisos, eventos, linaje y outbox; RLS habilitado | Archivo presente; aplicación, política tenant y pruebas de acceso pendientes |
| Pruebas | `test/unit/genesis-action-boundary.test.ts` | Casos de frontera de autorización | Suite añadida; ejecución remota verificable pendiente |
| Especificación | `docs/architecture/GENESIS-RUNTIME-GOVERNANCE-IMPLEMENTATION.md` | Diseño, límites y puertas de liberación | Documentación; no prueba implementación |

Esta tabla describe solamente el alcance Genesis de esta rama. No debe interpretarse como inventario completo de todos los módulos preexistentes del repositorio.

## Suscripciones, planes y rendimiento

La rama incorpora un catálogo canónico de Isabella Free, Plus, Devs, VIP, Enterprise y Custom en src/lib/billing/subscription-catalog.ts. Plus, Devs y VIP tienen importes mensuales, trimestrales y anuales en centavos USD; Enterprise queda en contratación institucional hasta completar multi-seat, y Custom requiere contrato. La interfaz está en src/components/Billing/SubscriptionPlans.tsx y sustituye el selector comercial legado.

### Autoridad de cobro

- Checkout auto-servicio: POST /api/billing?action=subscription-checkout, con identidad autenticada, consentimiento explícito a renovación, versión de términos/privacidad, idempotency key y Stripe Price ID creado previamente.
- Autoridad del plan: src/lib/repositories/subscription-billing-repository.ts. Un campo plan del token, una redirección exitosa o una fila legacy no demuestran pago. La suscripción verificada por webhook de Stripe determina el plan activo.
- Cancelación propia: POST /api/billing?action=subscription-cancel; desactiva la renovación futura y devuelve el fin del período.
- Avisos de renovación: endpoint protegido /api/billing?action=renewal-notices y tarea diaria en vercel.json. La entrega necesita proveedor de correo configurado y probado. Si no se puede confirmar el aviso cinco días antes de la renovación, el worker solicita cancelar la renovación en Stripe para evitar un cobro sin aviso.
- Persistencia: las migraciones 20270102010000_subscription_billing_v1.sql, 20270102020000_billing_open_subscription_index.sql y 20270102030000_subscription_checkout_leases.sql y 20270102040000_renewal_notice_fail_closed.sql crean la autoridad de suscripción, evidencia de consentimiento, lease de checkout por usuario, cola de avisos con estados de cancelación de seguridad y RLS. La configuración del trabajador transversal está en docs/commerce/BILLING_WORKER_DATABASE_SETUP.md.
- Política comercial y base comparativa: docs/commerce/SUBSCRIPTION_PRICING_AND_BASIS.md. Las condiciones y el aviso de privacidad son borradores; no son asesoría legal ni un contrato definitivo. Los eventos de Stripe llegan a /api/billing?action=webhook con la firma stripe-signature.

### Puertas de producción

El cobro de producción queda bloqueado si faltan Price IDs, STRIPE_SECRET_KEY, firma webhook, PostgreSQL, configuración de Stripe Tax, trabajador de avisos, remitente de correo verificado o aprobación legal explícita. BILLING_LEGAL_REVIEW_APPROVED debe permanecer false hasta completar la revisión por asesoría mexicana. El checkout no crea precios dinámicos ni otorga acceso por la URL de retorno.

### Optimización de ejecución incorporada en esta rama

- Límite distribuido: Redis ejecuta INCR, EXPIRE y TTL en un único script Lua atómico, reduciendo viajes HTTP y evitando la carrera entre incremento y expiración.
- Persistencia de cuotas: reutiliza el pool PostgreSQL canónico y memoriza la inicialización de esquema por proceso.
- Entitlements: la resolución de suscripción y diagnóstico legacy usa una sola consulta, con RLS por tenant.
- Inferencia: SDK Gemini cargado bajo demanda, cliente reutilizado en solicitudes calientes, timeouts explícitos y cascada de modelos con presupuesto de espera acotado.
- Router MoE: comprobaciones independientes de autorización de modelos concurrentes, conservando las puertas de producción.
- Frontend: la vista de suscripciones usa superficies perladas/platinadas con acentos dorados y una sola implementación de catálogo; las animaciones importan desde motion/react.

Estos son cambios de código, no benchmarks certificados. Las ejecuciones de CI observadas para la rama devolvieron startup_failure y no acreditan typecheck, pruebas, build, aislamiento de tenants ni despliegue. Antes de publicar, ejecutar los comandos del manifiesto y registrar el SHA exacto y sus resultados. La instalación de credenciales, migraciones, Stripe Tax, DNS de correo y aprobación jurídica no se realizan automáticamente mediante el repositorio.

## Stack y comandos

El manifiesto declara Node.js 24.x, pnpm 10.34.5, TypeScript, Vite/TanStack Start, React, Vitest, PostgreSQL/Prisma/Drizzle y adaptadores de inferencia. Los comandos canónicos se obtienen de `package.json`; antes de declarar una ejecución hay que usar el lockfile y la versión de Node fijada en el repositorio.

Instalación y gates principales:

```bash
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm test
pnpm security:scan
pnpm build
pnpm db:verify
pnpm production:preflight
```

Estos comandos son la secuencia requerida, **no una afirmación de que se hayan ejecutado con éxito**. Algunos gates requieren variables de entorno, servicios o credenciales de prueba. Un gate bloqueado por configuración debe registrarse como BLOCKED, nunca como PASS.

## CI: protocolo de diagnóstico

Cuando una ejecución termina con `startup_failure` y no tiene jobs, no se debe clasificar como fallo de TypeScript ni como fallo de tests: los pasos no se ejecutaron. Diagnóstico obligatorio:

1. Abrir el run y comprobar que `jobs_url` devuelve cero jobs o un error de inicialización.
2. Revisar estado de GitHub Actions, límites de minutos, facturación, permisos de organización/repositorio, runners y políticas de acciones.
3. Corregir el bloqueo en la configuración de cuenta/repositorio si es de cuota o facturación; un cambio de código no puede resolver una suspensión de ejecución del servicio.
4. Volver a ejecutar el mismo commit y guardar el enlace de cada run.
5. Si los jobs comienzan, resolver fallos reales de instalación, typecheck, lint, tests, seguridad, migración y build.
6. No aprobar el PR hasta obtener checks obligatorios verdes para el SHA candidato.

Run observado de CI: [53254334252](https://github.com/OsoPanda1/isabella-ai-tina/actions/runs/53254334252). Su resultado `startup_failure` no aporta evidencia de aprobación o rechazo del código.

## Puertas obligatorias antes de producción

- [ ] CI inicia jobs y todos los gates requeridos terminan en PASS para el SHA candidato.
- [ ] Auditoría de importadores y de puntos de ejecución: ninguna herramienta con side effects puede eludir la frontera.
- [ ] Pruebas negativas de firmas, replay, expiración, revocación, payload modificado, policy epoch obsoleta y concurrencia.
- [ ] Migración aplicada en una base desechable y en staging; rollback/forward recovery documentados.
- [ ] RLS validado con al menos dos tenants, incluyendo rol de aplicación real y rutas administrativas.
- [ ] Outbox probado ante timeout, reintento, caída y respuesta ambigua del destino.
- [ ] Aprobación humana autenticada y vinculada a la acción exacta; denegación ante cambio del payload.
- [ ] Proveedor local de inferencia probado sin conexión; políticas remotas y red bloqueada verificadas.
- [ ] eBPF LSM o aislamiento equivalente y Micro-VM/contención validados en un host compatible; no se aceptan mocks como prueba de aislamiento.
- [ ] Smoke test en deployment identificable: URL, SHA desplegado, timestamp, health/readiness y resultado guardados.
- [ ] Rollback probado y responsable operativo identificado.
- [ ] Evidencia de seguridad, SBOM y artefactos de build ligados al SHA.

## Seguridad y divulgación

No introducir secretos, credenciales, claves privadas, tokens, dumps ni datos personales en commits, tests, logs o artefactos. Reportar vulnerabilidades mediante GitHub Security Advisories privados. Las claves de firma deben residir fuera del contexto del agente y contar con rotación y control de acceso.

## Gobernanza y licencia

- Código: revisar `LICENSE-CONTROL.md` y los términos de cada dependencia.
- Documentación: revisar las licencias y atribuciones aplicables a cada documento.
- Cambios de autoridad, política, esquema o runtime: documentar ADR cuando corresponda.
- Las afirmaciones académicas, de certificación, cumplimiento o producción requieren evidencia y alcance explícitos; no se infieren por el nombre del módulo.

## Referencias del repositorio

- [AGENTS.md](AGENTS.md): especificación y reglas de contribución.
- [PR #509 — Genesis runtime governance](https://github.com/OsoPanda1/isabella-ai-tina/pull/509).
- [Acciones de GitHub](https://github.com/OsoPanda1/isabella-ai-tina/actions).
- [Rúbrica canónica](docs/quality/CANONICAL-PRODUCTION-READINESS-RUBRIC.md).

**Última revisión de este README:** 2027-01-02. Esta fecha indica la edición documental, no certifica que se hayan ejecutado pruebas en esa fecha.
