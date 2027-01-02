# Rúbrica Canónica de Preparación para Producción — Isabella Genesis

**Identificador:** ISABELLA-PROD-RUBRIC-1.0.0  
**Aplicación:** repositorio completo y cada release candidate  
**Autoridad:** este documento define el porcentaje de preparación para producción y despliegue. README, dashboards y reportes deben derivar sus cifras de esta rúbrica.  
**Regla de evidencia:** sin evidencia vinculada al commit y al entorno, el requisito no puede puntuarse por encima de IMPLEMENTED.

## 1. Qué mide el porcentaje

El porcentaje expresa **preparación demostrada para un despliegue productivo acotado**, no cantidad de código escrito, número de módulos, líneas de código, complejidad o valor científico. No es una probabilidad de éxito ni una certificación.

La evaluación se hace sobre un SHA concreto, un alcance declarado, un ambiente, una fecha y un conjunto de evidencias. Se evalúa el sistema completo y no solo la rama Genesis. Un porcentaje histórico sin esos metadatos queda obsoleto.

## 2. Estados canónicos

| Estado | Factor de crédito | Criterio mínimo |
|---|---:|---|
| CONCEPTUAL | 0.00 | Idea, diseño o requisito sin implementación |
| PLANNED | 0.00 | Trabajo pendiente identificado |
| IMPLEMENTED | 0.25 | Código presente; revisión estática confirma que no es solo un placeholder |
| INTEGRATED | 0.40 | Cableado a un punto de entrada real y dependencias del flujo conectadas |
| TESTED | 0.55 | Tests relevantes ejecutados y aprobados en el SHA evaluado |
| VERIFIED | 0.70 | Evidencia reproducible, contrato/amenazas/escenarios y configuración documentados |
| DEPLOYED | 0.80 | Ejecutado en un ambiente identificado con SHA confirmado y smoke tests aprobados |
| HARDENED | 0.90 | Pruebas adversariales, observabilidad, recuperación, permisos mínimos y rollback aprobados |
| CERTIFIED | 1.00 | Evaluación independiente con alcance, método, fecha y responsable identificables |
| SIMULATED | 0.00 | Mock, fake, stub o sustituto que no demuestra comportamiento real |
| BLOCKED | 0.00 | Gate no ejecutado o requisito impedido por configuración, cuenta, entorno o dependencia |

El estado aplicado es el **máximo nivel completamente demostrado**, no el nivel que se esperaba alcanzar. Un test escrito no cuenta como TESTED si no se ejecutó; un workflow sin jobs no es un test fallido ni aprobado. Si un requisito se contradice o la evidencia no es válida, se baja al último estado respaldado.

## 3. Pesos de las dimensiones

| Dimensión | Peso |
|---|---:|
| A. Funcionalidad, contratos e integración de runtime | 15 |
| B. Identidad, autorización, seguridad y límites de capacidades | 20 |
| C. Datos, migraciones, aislamiento multi-tenant y recuperación | 12 |
| D. Inferencia local-first, routing y modo offline | 10 |
| E. Aislamiento de procesos y herramientas | 10 |
| F. Calidad automatizada, CI y cadena de suministro | 12 |
| G. Despliegue, observabilidad, operación y rollback | 10 |
| H. Evidencia, documentación, SBOM y trazabilidad | 6 |
| I. Memoria, procedencia y control de flujo de información | 5 |
| **Total** | **100** |

Cada dimensión debe dividirse en requisitos atómicos. No se puede asignar una dimensión completa a partir de una única prueba ni aumentar su puntuación por tener más archivos.

## 4. Fórmula

Para cada requisito (i):

- (w_i): peso del requisito, con (sum_i w_i = 100).
- (f_i): factor de estado de la tabla canónica, entre 0 y 1.
- (e_i): multiplicador de evidencia: 1 si la evidencia es válida; 0 si falta, está caducada, corresponde a otro SHA o no puede verificarse.

Puntuación bruta:

[
S_{bruta} = sum_i w_i \, f_i \, e_i
]

La puntuación publicada es:

[
S_{publicada} = min(S_{bruta}, C_1, C_2, \ldots, C_n)
]

donde cada (C_j) es un techo obligatorio activado por un bloqueo crítico. Se redondea a un decimal solo después de aplicar los techos. No se permite compensar un bloqueo crítico con puntuación en documentación o UI.

## 5. Techos de seguridad y lanzamiento

| Bloqueo | Techo máximo | Motivo |
|---|---:|---|
| CI no ejecuta jobs en el SHA candidato | 49% | No existe evidencia automatizada de que el candidato sea construible y testeable |
| Existe un bypass de la frontera para efectos sensibles o un defecto crítico abierto | 39% | La autoridad de ejecución no es confiable |
| Autorización, identidad, tenant o política fallan abiertos | 39% | No hay control de acceso demostrable |
| Migraciones críticas no aplicadas/probadas o aislamiento tenant no verificado | 59% | Integridad y confidencialidad de datos no demostradas |
| No existe deployment identificable con smoke test del SHA candidato | 69% | No puede declararse listo para despliegue real |
| Sin rollback probado o sin observabilidad mínima para operar | 79% | Recuperación y operación no demostradas |
| Afirmación de CERTIFIED sin evaluación independiente | CERTIFIED = 0 | No se puede autocertificar el sistema |

Los techos se aplican solo cuando el bloqueo está presente y respaldado por evidencia. Si el estado no se puede determinar, se marca **UNKNOWN/BLOCKED** y no se afirma que el requisito está satisfecho.

## 6. Requisitos mínimos por dimensión

### A. Funcionalidad, contratos e integración — 15 puntos
- Contratos tipados y versionados con validación runtime.
- Todos los puntos de entrada y dispatchers inventariados.
- Herramientas con side effects interceptadas sin rutas alternativas.
- Errores, cancelación, timeout e idempotencia tratados explícitamente.
- Interfaces de adaptadores conectadas a dependencias reales; mocks etiquetados.

### B. Identidad, autorización y seguridad — 20 puntos
- Autenticación y autorización server-side con tenant y scopes.
- CAR canónico y firma validada contra clave asociada al principal.
- Permisos cortos, de un solo uso, vinculados al hash de acción, policy epoch, premisas y sujeto.
- Revalidación atómica en commit-time y defensa contra replay/stale authorization.
- Aprobación humana autenticada para acciones de alto riesgo, ligada al payload exacto.
- Fail-closed ante error, timeout, falta de veredicto, firma inválida o auditoría no disponible.
- Revisión de SSRF, egress, secretos, inyección de instrucciones y escalamiento de privilegios.

### C. Datos y multi-tenant — 12 puntos
- Migraciones versionadas, repetibles y verificadas contra esquema real.
- RLS probado con roles reales, dos o más tenants y rutas administrativas.
- Consultas y claves de idempotencia scoped por tenant.
- Copia de seguridad y restauración probadas.
- Outbox transaccional, reintentos, dead-letter y reconciliación de recibos probados.

### D. Inferencia local-first — 10 puntos
- Proveedor local instalado y reproducible.
- Conversación útil probada sin Internet ni API externa.
- Clasificación de sensibilidad antes del routing.
- Prohibición de egress aplicada fuera del proceso del modelo.
- Fallback, agotamiento de memoria, timeout y degradación medidos.

### E. Aislamiento — 10 puntos
- Sandbox con límites de filesystem, procesos, CPU, memoria y tiempo.
- Aislamiento de red comprobado desde el sistema operativo.
- eBPF LSM o control equivalente probado en kernel compatible.
- Micro-VM o alternativa documentada para tareas de alto riesgo.
- Ataques de escape, procesos hijos, sockets y exfiltración probados.
- Los mocks nunca cuentan como aislamiento productivo.

### F. Calidad, CI y cadena de suministro — 12 puntos
- Instalación frozen reproducible y lockfile consistente.
- Typecheck, lint, unit/integration/security tests y build ejecutados.
- Secret scanning, SAST, dependency audit y SBOM.
- Gates asociados al SHA del PR y protección de rama.
- Resultados archivados; no se aceptan checks ausentes ni workflows sin jobs como PASS.

### G. Despliegue y operación — 10 puntos
- Entorno, configuración y secreto de despliegue documentados.
- SHA de deployment confirmado desde la plataforma.
- Smoke tests de health/readiness y rutas críticas.
- Logs, métricas, alertas y correlación de acciones.
- Runbook, responsable de guardia y rollback probados.
- Criterios de degradación y kill switch probados.

### H. Evidencia y trazabilidad — 6 puntos
- Registro append-only y detección de alteraciones verificados.
- Firmas con claves custodiadas fuera del agente.
- Evidencia de build y SBOM ligada al SHA.
- Documentación distingue hecho, hipótesis, limitación y estado.
- Claims de cumplimiento/certificación respaldados por evaluador competente.

### I. Memoria y procedencia — 5 puntos
- Etiquetas de origen/autoridad persistidas con cada memoria.
- Linaje conservado durante resumen, retrieval y rehidratación.
- Separación por tenant, scope, consentimiento, retención y sensibilidad.
- Datos externos no pueden adquirir confianza mediante paráfrasis.
- Acciones sensibles bloqueadas o elevadas cuando dependen de linaje no confiable.

## 7. Evidencia válida

Cada requisito debe enlazar a uno o varios elementos:
- SHA completo del commit y ruta/líneas de código.
- ID y URL de workflow/run/job, resultado y logs.
- Reporte de tests y comandos exactos.
- ID de migración y resultado de aplicación/verificación.
- Identificador de entorno y deployment; URL de smoke test y timestamp.
- Informe de prueba adversarial con escenario, resultado esperado, resultado observado y artefactos.
- Para certificación: evaluador, alcance, fecha, metodología e informe.

Una captura de pantalla aislada, un README, una prueba no ejecutada, una declaración del autor o un workflow sin jobs no son evidencia suficiente para un estado superior.

## 8. Procedimiento de evaluación

1. Fijar SHA candidato, alcance y ambiente.
2. Descomponer las dimensiones en requisitos atómicos y asignar pesos que sumen 100.
3. Inspeccionar código y referencias; marcar cada requisito con estado y evidencia.
4. Ejecutar los gates en ese mismo SHA.
5. Probar integraciones, migraciones, tenant isolation, efectos reales y recuperación.
6. Evaluar techos críticos antes de publicar el porcentaje.
7. Registrar fecha, evaluador, score bruto, techos aplicados, score final y bloqueos.
8. Recalcular tras cambios de código o infraestructura; no reutilizar resultados de otro SHA sin justificación explícita.

## 9. Estado inicial de esta rama

Evaluación de alcance acotado con evidencia observada en GitHub:

- PR: [#509](https://github.com/OsoPanda1/isabella-ai-tina/pull/509).
- SHA observado durante esta revisión: `71c4279cebff861ffb8bfc5dc10130fc8d136624` (cualquier commit posterior requiere repetir evaluación).
- Los workflows observados terminaron con `startup_failure`; sus jobs no se ejecutaron.
- Por tanto, se activa provisionalmente el techo de **49%** hasta que CI ejecute correctamente en el SHA candidato.
- No se publica un score bruto ni un porcentaje global de todo Isabella: todavía no se ha completado el inventario atómico de las nueve dimensiones y las integraciones reales no han sido verificadas.
- El valor 49% es un **techo de control**, no una afirmación de que el proyecto haya alcanzado 49%.

El bloqueo de CI debe investigarse en configuración de GitHub Actions, runners, permisos y facturación cuando el run no crea jobs. El código no puede reparar una suspensión de la plataforma. Una vez que los jobs inicien, los errores reales de build/test deben corregirse por separado.

## 10. Condiciones para declarar «listo para producción»

No usar ese estado hasta que:
- score global reproducible sea al menos 90%;
- no haya bloqueos críticos abiertos;
- todos los requisitos de seguridad/tenant/commit gate estén como mínimo VERIFIED;
- el SHA candidato pase los gates obligatorios;
- el deployment real pase smoke tests y rollback;
- los responsables operativos acepten los riesgos residuales.

CERTIFIED requiere además una auditoría independiente y no se deriva automáticamente del 90%, 100% ni de un despliegue exitoso.
