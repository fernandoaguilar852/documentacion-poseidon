# Poseidon — Tareas para las lambdas restantes

Basado en `POSEIDON-GUIA-DESPLIEGUE-LAMBDAS.md` (15/dic/2026) y en comprobaciones propias contra la BD.
Reglas: us-east-1 · no crear otra API/VPC/RDS/NAT/User Pool/Amplify · `RNDC_AMBIENTE=pruebas` · no activar el worker sin aprobación · no compartir secretos en tickets.

## 0. Estado verificado (BD, 16/dic)
- [x] Las 10 migraciones aplicadas (tabla `pgmigrations`, última `motivo-suspension`). 24 tablas.
- [x] Roles `poseidon_owner`, `poseidon_app`, `poseidon_scheduler` creados.
- [x] Tenant `41041cff-754f-4a30-bfd7-d3cff4f6c87e` = "Poseidon Demo" (prefijo DEMO), activo, con 1 usuario `admin` activo.
- [x] Conexión con SSL verificado al RDS probada (certificado global de RDS).
- [x] `poseidon-me-prod` ya responde 200 (referencia de configuración; no tocar).
- [ ] **Catálogos casi vacíos**: `catalogo_rndc` solo tiene `motivo_suspension`. Faltan `categoria_licencia`, municipios y demás. Sin ellos, los POST que usan catálogo (conductores, vehículos, terceros…) responden 400.
- [ ] Datos de negocio en 0 (terceros, conductores): normal, aún no hay carga.

## 1. Alertas a resolver (antes o en paralelo)
- [ ] **RDS expuesto**: el puerto 5432 respondió desde un equipo externo. La guía dice que NO debe abrirse a Internet. Revisar el SG `poseidon-sg-rds`: solo debe aceptar desde `poseidon-sg-lambda` (y una IP administrativa concreta si hace falta migrar).
- [ ] **Claves débiles** de `poseidon_owner` y `poseidon_app` (con un patrón predecible) y compartidas por chat: rotarlas. Actualizar el valor del secreto `poseidon/db/app` y `ALTER ROLE`. Las lambdas la toman al renovar contenedor.
- [ ] El ARN compartido fue el de `poseidon/db/scheduler`. Las lambdas HTTP necesitan el ARN de **`poseidon/db/app`** (con sufijo aleatorio). El scheduler es solo para el worker.
- [ ] Cargar catálogos oficiales RNDC/municipios con procedimiento aprobado (la entrega no garantiza que estén completos).
- [ ] La guía pide variables `COGNITO_USER_POOL_ID/CLIENT_ID`: el código compilado de conductores no las lee (no es un error ponerlas). La validación del token la hace API Gateway.

## 2. Datos a reunir una sola vez (de la consola AWS)
- [ ] Runtime y arquitectura exactos de `poseidon-me-prod`.
- [ ] ID del SG `poseidon-sg-lambda` (de la función me).
- [ ] **Client ID real de `poseidon-web`** (el compartido `3d3kq9ls8aig0uqdn5i4etv3i5`: confirmar que es ese client).
- [ ] Nombre/ID del autorizador `poseidon-cognito-authorizer`.
- [ ] **ARN completo de `poseidon/db/app`** y de `poseidon/db/scheduler`.
- [ ] Verificar integridad: `shasum -a 256 -c SHA256SUMS` en la raíz de la entrega.

## 3. SQS (antes de las 5 publicadoras y el worker)
- [ ] Ver si existen `poseidon-rndc-queue` y `poseidon-rndc-dlq`; si no, crearlas (Standard, SSE-SQS; principal: visibility 720 s, long polling 20 s, retención 4 d, DLQ con 5 recepciones; DLQ retención 14 d).
- [ ] Anotar **URL** (para `RNDC_QUEUE_URL`) y **ARN** (para IAM) de la cola principal.
- [ ] Alarma CloudWatch en la DLQ (`ApproximateNumberOfMessagesVisible` ≥ 1) con SNS confirmado.

## 4. Plantilla por cada lambda HTTP (repetir 13 veces)
Nombre `poseidon-<x>-prod`. Marcar por función:
- [ ] Crear función: mismo runtime/arquitectura que `me`; **rol propio**; memoria 256 MB, timeout 25 s; sin Function URL.
- [ ] Subir el **ZIP individual intacto**; handler `index.handler` (no recomprimir).
- [ ] VPC: la VPC `vpc-0cee28729805cf68e`, subredes privadas `subnet-030af59e291a2a71a` y `subnet-092e8abf56c9d9ecf`, solo `poseidon-sg-lambda`. Rol con `AWSLambdaVPCAccessExecutionRole`. Esperar *Last update successful*.
- [ ] Capa `poseidon-rds-ca:1` (`arn:aws:lambda:us-east-1:650251704076:layer:poseidon-rds-ca:1`).
- [ ] Variables: `DB_PROXY_HOST=database-pseidon.ctiw48myq04p.us-east-1.rds.amazonaws.com`, `DB_NAME=poseidon`, `DB_APP_SECRET_ARN=<ARN app>`, `NODE_EXTRA_CA_CERTS=/opt/certs/global-bundle.pem`, `RNDC_AMBIENTE=pruebas`. `RNDC_QUEUE_URL` solo en las 5 publicadoras. NO definir `POSEIDON_DEV`, `RNDC_PERMITIR_REF_LOCAL`, `DATABASE_URL_*`.
- [ ] IAM: política `poseidon-read-db-app-secret` (`secretsmanager:GetSecretValue` solo sobre el ARN del secreto app).
- [ ] Solo publicadoras: política `poseidon-send-rndc-queue` (`sqs:SendMessage` sobre el ARN de la cola).
- [ ] API Gateway `poseidon-api-prod` (`5e8cpcgbwl`): integración Lambda payload 2.0; rutas base y `{proxy+}` (o rutas explícitas) con **autorizador JWT en cada ruta**; confirmar permiso de invocación; sin rutas `$default` ni `ANY /{proxy+}`.
- [ ] Verificar que `GET /v1/me` sigue en 200 y que CORS no cambió.
- [ ] Retención de logs 30 días y alarmas Errors/Throttles.
- [ ] Pruebas: (a) consola con claims simulados → 200; (b) `curl` OPTIONS → 2xx con CORS; (c) GET sin token → 401; (d) desde Amplify con sesión real → 200.
- [ ] Registrar: hash/versión, runtime, rol, rutas, resultado, responsable.

## 5. Orden y particularidades
| # | Función | Rutas | SQS | Nota |
|--:|---|---|:-:|---|
| 1 | catalogos | GET `/v1/catalogos/municipios`, `/v1/catalogos/{categoria}` | No | Probar con `categoria_licencia`: hoy vacío. |
| 2 | parametros | ANY `/v1/parametros` y `{proxy+}` | No | |
| 3 | terceros | ANY `/v1/terceros` y `{proxy+}` | **Sí** | Base de conductores/vehículos. |
| 4 | sedes | ANY `/v1/sedes` y `{proxy+}` | No | |
| 5 | clientes | ANY `/v1/clientes` y `{proxy+}` | No | |
| 6 | **conductores** | ANY `/v1/conductores` y `{proxy+}` | No | Ver sección 6. |
| 7 | vehiculos | ANY `/v1/vehiculos` y `{proxy+}` | **Sí** | |
| 8 | tarifas | ANY `/v1/tarifas` y `{proxy+}` | No | |
| 9 | viajes | ANY `/v1/viajes` y `{proxy+}` | **Sí** | |
| 10 | remesas | ANY `/v1/remesas` y `{proxy+}` | **Sí** | |
| 11 | manifiestos | ANY `/v1/manifiestos` y `{proxy+}` | **Sí** | |
| 12 | jobs | GET `/v1/jobs/{id}` | No | Necesita un job real; no inventar. |
| 13 | transacciones | GET `/v1/rndc/transacciones` | No | |
| 14 | rndc-worker | ninguna (SQS + EventBridge) | **Sí** | Ver sección 7. |

Dependencias de datos: para crear un conductor o vehículo hace falta antes un **tercero** (persona natural para conductor). Probar terceros antes que conductores.

## 6. Conductores (ya revisada)
- [x] Código revisado; mapeo de columnas coincide con la tabla `conductor`; reglas: tercero persona natural, no desactivar con viaje/manifiesto abierto, deja el tercero pendiente de sincronizar con RNDC.
- [x] **Proyecto autocontenido y SAM según la guía** (`lambdas-fuentes/conductores/`): `template.yaml`, `samconfig.toml`, `package.json`, `tsconfig.json`, `README.md` y `src/` con el código. **No depende del zip ni de rutas fuera de la carpeta.** `sam build` compila `src/` con esbuild en cada despliegue (un endpoint nuevo = editar `src/` y desplegar). Usa la API existente `5e8cpcgbwl`, el autorizador JWT existente, la VPC/subredes/SG y la capa `poseidon-rds-ca:1`. No crea API, Cognito, VPC ni RDS. Crea: función (rol propio, 256 MB, 25 s), log group (30 d), integración, 5 rutas explícitas por método con JWT y permisos de invocación acotados.
- [x] Verificado: el bundle compilado desde `src/` (por esbuild y por `sam build`) responde **igual que el original** contra la BD real en 7 casos (200 lista, 404, 401, 400 y ruta inexistente).
- [x] `samconfig.toml` completo: autorizador `s4umqq`, SG `sg-0f15e6948d4b19121`, secreto app `...:secret:poseidon/db/app-3HbeRl`, `nodejs22.x`, `arm64`.
- [x] SAM CLI actualizada a 1.175.0 (global; soporta `nodejs22.x`). Quien clone el repo necesita una versión reciente.
- [ ] `npm install` en la carpeta antes de `sam build`.
- [x] **DESPLEGADA** (16/dic): stack `lambda-poseidon-conductores-stack` en `UPDATE_COMPLETE`. Función `poseidon-conductores-prod` (nodejs22.x, arm64, VPC, capa RDS CA), integración, 5 rutas explícitas con JWT y 2 permisos. `GET /v1/me` intacta.
- [x] Verificado en AWS: invocación directa con claims del tenant demo → **200**, lista vacía (conecta a RDS desde la VPC, lee el secreto, SSL, RLS). Sin token → 401 en las 5 rutas. Preflight OPTIONS desde Amplify → 204 con el origen correcto.
- [x] Contrato `lambdas-fuentes/conductores/swagger.yaml` (OpenAPI 3.0.3): 5 operaciones, esquemas, errores y roles. YAML y referencias validados; 15 casos contrastados contra la lambda desplegada (400/404 con los mensajes reales).
- [ ] Pendiente: probar desde el frontend con sesión real (ID token) y un POST/PUT/DELETE con un tercero persona natural (requiere antes cargar `categoria_licencia` en `catalogo_rndc` si se envía categoría).
- [x] Las rutas creadas por CloudFormation SÍ se publicaron solas en `$default` (auto-deploy funcionó; no hizo falta crear deployment).
- [x] `GET /v1/me` sigue respondiendo (401 sin token, 204 en preflight).
- [ ] Cargar `categoria_licencia` en `catalogo_rndc` antes de probar POST con categoría.
- [ ] Probar: GET lista vacía; POST con `terceroId` de persona natural + `Idempotency-Key`; repetir → misma respuesta; PUT; DELETE; rol `consulta` no puede escribir.
- [x] Decisión tomada: se usa SAM alineado con la guía. El `template.yaml` de conductores es el **molde** para las otras 13 (ver sección 9).

## 6b. Terceros (DESPLEGADA 16/dic)
- [x] Proyecto autocontenido en `lambdas-fuentes/terceros/` (mismo molde que conductores): `src/`, `template.yaml`, `samconfig.toml`, `package.json`, `tsconfig.json`, `swagger.yaml`, `postman/`, `README.md`.
- [x] 6 rutas explícitas con JWT: GET/POST `/v1/terceros`, GET/PUT/DELETE `/v1/terceros/{id}` y **POST `/v1/terceros/{id}/sincronizar`** (encola el proceso 11 del RNDC).
- [x] Verificado: bundle compilado desde `src/` = original en **18 casos** contra la BD real (sin escrituras), incluida `sincronizar`. `sam validate --lint` y `sam build` OK. Swagger validado (75 refs, 6 operaciones).
- [x] Colas creadas por quien administra la cuenta: `poseidon-rndc-queue` y `poseidon-rndc-dlq` (existencia confirmada por CloudWatch; atributos por verificar: visibility 720, retención 4 d, long polling 20, DLQ con 5 recepciones, SSE-SQS). Tu usuario no puede ver SQS. Confirmar el nombre de la cola principal (por defecto `poseidon-rndc-queue`, parámetro `QueueName`) y que exista antes de desplegar; si no existe, crearla (sección 3: Standard, SSE-SQS, visibility 720 s, DLQ con 5 recepciones, alarma en la DLQ).
- [ ] `sincronizar` responderá 422 hasta que la empresa tenga fila activa en `tenant_rndc_config` (ambiente `pruebas`). El CRUD no lo necesita.
- [ ] `municipio` se valida contra `catalogo_municipio` (vacío): crear terceros con municipio dará 400 hasta cargar el catálogo; sin municipio funciona.
- [x] Desplegada: stack `lambda-poseidon-terceros-stack` (12 recursos), función `poseidon-terceros-prod`, 6 rutas con JWT. Verificado: rol con `sqs:SendMessage` solo sobre la cola principal (sin recibir/borrar), secreto permitido, 401 sin token en las 6 rutas, preflight 204 (12/12), `me` y conductores intactas, 10 casos contra la lambda desplegada coinciden con lo esperado.
- [ ] Probar desde Postman con token real y comprobar `NumberOfMessagesSent` en CloudWatch tras una sincronización (requiere `tenant_rndc_config`).
- [ ] Subir a su propio repositorio de GitHub (pendiente de indicar cuál).

## 6d. Catalogos (DESPLEGADA 16/dic)
- [x] Proyecto autocontenido en `lambdas-fuentes/catalogos/` (mismo molde): `src/`, `template.yaml`, `samconfig.toml`, `package.json`, `tsconfig.json`, `swagger.yaml`, `postman/`, `README.md`. Solo lectura: sin SQS.
- [x] 2 rutas GET con JWT: `/v1/catalogos/municipios` y `/v1/catalogos/{categoria}` (16 categorías; la estática gana a la de parámetro). Un solo permiso de invocación `.../GET/v1/catalogos/*`.
- [x] Verificado: bundle desde `src/` = original en **29 casos** contra la BD real (solo lectura; prueba validada: mismos casos en ambos lados). `sam validate --lint` y `sam build` OK. Swagger validado (35 refs; 16 categorías = las del código).
- [x] Desplegada: stack `lambda-poseidon-catalogos-stack` (7 recursos), función `poseidon-catalogos-prod`, 2 rutas con JWT. Verificado: rol con `GetSecretValue` solo del secreto app (sin scheduler ni SQS), 401 sin token, preflight 204, `me`/conductores/terceros intactas, 6 casos contra la lambda desplegada OK.
- [ ] Probar desde Postman con token real.
- [ ] **CORRECCIÓN:** esta lambda NO carga catálogos (antes se dijo lo contrario). Solo los lee. `catalogo_municipio` y `catalogo_rndc` están vacías (solo `motivo_suspension`: `O`/`OTRO`) y la app no puede escribirlas. **Hay que cargarlas con el rol dueño** (`poseidon_owner`) mediante un procedimiento/script de sincronización que no viene en la entrega: pendiente de definir (fuente: catálogos oficiales del RNDC / DANE). Mientras tanto terceros con `municipio` y conductores con `categoriaLicencia` darán 400.
- [ ] Subir a su propio repositorio de GitHub (pendiente de indicar cuál).

## 6e. Parametros (DESPLEGADA 16/dic)
- [x] Proyecto autocontenido en `lambdas-fuentes/parametros/` (mismo molde): `src/`, `template.yaml`, `samconfig.toml`, `package.json`, `tsconfig.json`, `swagger.yaml`, `postman/`, `README.md`. Sin SQS.
- [x] 5 rutas explícitas con JWT. Particularidades: escritura solo **admin**; controlador y repositorio propios (no el CRUD genérico); `DELETE` no borra, **cierra la vigencia** (hoy, Colombia).
- [x] Verificado: bundle desde `src/` = original en **24 casos** contra la BD real (sin escrituras; ambos lados ejecutaron los mismos casos). `sam validate --lint` y `sam build` OK. Swagger validado (57 refs, 5 operaciones).
- [x] Desplegada: stack `lambda-poseidon-parametros-stack` (11 recursos), función `poseidon-parametros-prod`, 5 rutas con JWT. Verificado: rol con `GetSecretValue` solo del secreto app, 401 sin token, preflight 204 (8/8), `me`/conductores/terceros/catalogos intactas, 11 casos contra la lambda desplegada OK.
- [ ] Probar con Postman con token de usuario **admin** (escritura).
- [ ] **Cargar para cada empresa las 4 claves que usa el sistema**: `retencion_fuente_pct` (0 a 100) y `retencion_ica_por_mil` (0 a 20, dos decimales), para manifiestos y viajes; y `horas_pacto_cargue_default` y `horas_pacto_descargue_default` (`{"horas","minutos"}`), para remesas sin pacto propio. Sin ellas, esas operaciones fallan. Los valores oficiales los define la empresa/contabilidad (no hay valores por defecto ni los invento).
- [ ] Subir a su propio repositorio de GitHub (pendiente de indicar cuál).

## 6f. Sedes (DESPLEGADA 16/dic)
- [x] Proyecto autocontenido en `lambdas-fuentes/sedes/` (mismo molde): `src/`, `template.yaml`, `samconfig.toml`, `package.json`, `tsconfig.json`, `swagger.yaml`, `postman/`, `README.md`. CRUD estándar de 5 rutas, sin SQS.
- [x] Verificado: bundle desde `src/` = original en **23 casos** contra la BD real (sin escrituras; ambos lados ejecutaron los mismos casos). `sam validate --lint` y `sam build` OK. Swagger validado (56 refs, 5 operaciones).
- [x] Desplegada: stack `lambda-poseidon-sedes-stack` (11 recursos), función `poseidon-sedes-prod`, 5 rutas con JWT. Verificado: rol con `GetSecretValue` solo del secreto app, 401 sin token, preflight 204 (8/8), las demás lambdas intactas, 12 casos contra la lambda desplegada OK.
- [ ] Probar con Postman (necesita un tercero activo para crear sedes).
- [ ] Las sedes se sincronizan con el RNDC junto con su tercero (`POST /v1/terceros/{id}/sincronizar`); `municipio` da 400 hasta cargar el catálogo.
- [ ] Subir a su propio repositorio de GitHub (pendiente de indicar cuál).

## 6g. Clientes (DESPLEGADA 16/dic)
- [x] Proyecto autocontenido en `lambdas-fuentes/clientes/` (mismo molde): `src/`, `template.yaml`, `samconfig.toml`, `package.json`, `tsconfig.json`, `swagger.yaml`, `postman/`, `README.md`. CRUD estándar de 5 rutas, sin SQS.
- [x] Verificado: bundle desde `src/` = original en **21 casos** contra la BD real (sin escrituras; ambos lados ejecutaron los mismos casos). `sam validate --lint` y `sam build` OK. Swagger validado (60 refs, 5 operaciones).
- [x] Desplegada: stack `lambda-poseidon-clientes-stack` (11 recursos), función `poseidon-clientes-prod`, 5 rutas con JWT. Verificado: rol con `GetSecretValue` solo del secreto app, 401 sin token, preflight 204 (8/8), las demás lambdas intactas, 12 casos contra la lambda desplegada OK.
- [ ] Probar con Postman (necesita un tercero activo para crear clientes).
- [ ] Subir a su propio repositorio de GitHub (pendiente de indicar cuál).

## 6h. Vehiculos (DESPLEGADA 16/dic)
- [x] Proyecto autocontenido en `lambdas-fuentes/vehiculos/` (mismo molde que terceros): `src/`, `template.yaml`, `samconfig.toml`, `package.json`, `tsconfig.json`, `swagger.yaml`, `postman/`, `README.md`. **Publica en SQS** (`QueueName`, por defecto `poseidon-rndc-queue`, que ya existe).
- [x] 6 rutas explícitas con JWT: CRUD (5) + `POST /v1/vehiculos/{id}/sincronizar` (proceso 12 del RNDC).
- [x] Verificado: bundle desde `src/` = original en **26 casos** contra la BD real (sin escrituras; ambos lados ejecutaron los mismos casos), incluida `sincronizar`. `sam validate --lint` y `sam build` OK. Swagger validado (76 refs, 6 operaciones).
- [x] Desplegada: stack `lambda-poseidon-vehiculos-stack` (12 recursos), función `poseidon-vehiculos-prod`, 6 rutas con JWT. Verificado: rol con `sqs:SendMessage` SOLO sobre `poseidon-rndc-queue` (sin recibir, borrar ni DLQ) y `GetSecretValue` solo del secreto app; `RNDC_QUEUE_URL` correcta; 401 sin token; preflight 204 (12/12); las demás lambdas intactas; 16 casos contra la lambda desplegada OK.
- [ ] Probar con Postman y comprobar `NumberOfMessagesSent` en CloudWatch tras una sincronización (requiere vehículo completo y `tenant_rndc_config`).
- [ ] Campos de catálogo del vehículo (configuración, marca, línea, combustible, color, carrocería) dan 400 hasta cargar los catálogos. `sincronizar` exige además propietario y tenedor (terceros activos) y los datos RNDC completos, y responde 422 sin `tenant_rndc_config`.
- [ ] Subir a su propio repositorio de GitHub (pendiente de indicar cuál).

## 6i. Tarifas (DESPLEGADA 16/dic)
- [x] Proyecto autocontenido en `lambdas-fuentes/tarifas/` (mismo molde): `src/`, `template.yaml`, `samconfig.toml`, `package.json`, `tsconfig.json`, `swagger.yaml`, `postman/`, `README.md`. Sin SQS.
- [x] 6 rutas explícitas con JWT: CRUD (5) + `POST /v1/tarifas/cotizar` (no escribe). Escritura (crear, editar, cerrar) solo **admin**; cotizar: despachador. `DELETE` cierra la vigencia (hoy, Colombia). Sin traslape de vigencias (409).
- [x] Verificado: bundle desde `src/` = original en **27 casos** contra la BD real (sin escrituras; ambos lados ejecutaron los mismos casos), incluida `cotizar`. `sam validate --lint` y `sam build` OK. Swagger validado (77 refs, 6 operaciones).
- [x] Desplegada: stack `lambda-poseidon-tarifas-stack` (12 recursos), función `poseidon-tarifas-prod`, 6 rutas con JWT. Verificado: rol con `GetSecretValue` solo del secreto app (sin scheduler ni SQS), 401 sin token (6/6), preflight 204 (12/12, incluye `/cotizar`), las demás lambdas intactas, 16 casos contra la lambda desplegada OK.
- [ ] Probar con Postman (token **admin** para escribir; necesita un cliente activo).
- [ ] Crear tarifas da 400 hasta cargar el catálogo de municipios (y `configuracion_vehiculo` si se usa configuración).
- [ ] Subir a su propio repositorio de GitHub (pendiente de indicar cuál).

## 6j. Viajes (DESPLEGADA 16/dic)
- [x] Proyecto autocontenido en `lambdas-fuentes/viajes/` (mismo molde que terceros): `src/`, `template.yaml`, `samconfig.toml`, `package.json`, `tsconfig.json`, `swagger.yaml`, `postman/`, `README.md`. **Publica en SQS** (`QueueName`, por defecto `poseidon-rndc-queue`).
- [x] 5 rutas explícitas con JWT: `GET/POST /v1/viajes`, `GET /v1/viajes/{id}`, `POST /v1/viajes/{id}/radicar` y `/cumplir` (asíncronos, 202). Sin editar ni borrar.
- [x] Verificado: bundle desde `src/` = original en **29 casos** contra la BD real (sin escrituras; ambos lados ejecutaron los mismos casos). `sam validate --lint` y `sam build` OK. Swagger validado (91 refs, 5 operaciones).
- [x] Nota técnica: `src/core/rndc/tercero.ts` no venía en el source map de esta lambda; se tomó del de `rndc-worker` (mismo commit).
- [x] Desplegada: stack `lambda-poseidon-viajes-stack` (11 recursos), función `poseidon-viajes-prod`, 5 rutas con JWT. Verificado: rol con `sqs:SendMessage` SOLO sobre `poseidon-rndc-queue` (sin recibir, borrar ni DLQ) y `GetSecretValue` solo del secreto app; `RNDC_QUEUE_URL` correcta; 401 sin token (5/5); preflight 204 (9/9); las demás lambdas intactas; 14 casos contra la lambda desplegada OK.
- [ ] Para crear un viaje de verdad hacen falta: catálogos cargados (municipios, naturaleza_carga, empaque, unidad_medida...), parámetros de retención vigentes, cliente/conductor/vehículo activos y terceros con sedes. Para radicar/cumplir: `tenant_rndc_config` y el worker desplegado y activo.
- [ ] Subir a su propio repositorio de GitHub (pendiente de indicar cuál).

## 6k. Remesas (DESPLEGADA 16/dic)
- [x] Proyecto autocontenido en `lambdas-fuentes/remesas/` (mismo molde que terceros): `src/`, `template.yaml`, `samconfig.toml`, `package.json`, `tsconfig.json`, `swagger.yaml`, `postman/`, `README.md`. **Publica en SQS** (`QueueName`, por defecto `poseidon-rndc-queue`).
- [x] 6 rutas explícitas con JWT: `GET/POST /v1/remesas`, `GET/PUT /v1/remesas/{id}`, `POST /v1/remesas/{id}/radicar` y `/cumplido` (asíncronos, 202). Sin borrado.
- [x] Verificado: bundle desde `src/` = original en **31 casos** contra la BD real (sin escrituras; ambos lados ejecutaron los mismos casos; el análisis de dependencias se comprobó antes de podar). `sam validate --lint` y `sam build` OK. Swagger validado (100 refs, 6 operaciones).
- [x] `src/core/rndc/tercero.ts` tomado de `rndc-worker` (igual que en viajes).
- [x] Desplegada: stack `lambda-poseidon-remesas-stack` (12 recursos), función `poseidon-remesas-prod`, 6 rutas con JWT. Verificado: rol con `sqs:SendMessage` SOLO sobre `poseidon-rndc-queue` (sin recibir, borrar ni DLQ) y `GetSecretValue` solo del secreto app; `RNDC_QUEUE_URL` correcta; 401 sin token (6/6); preflight 204 (12/12); las demás lambdas intactas; 16 casos contra la lambda desplegada OK.
- [ ] **Nuevos parámetros descubiertos** (sin ellos crear una remesa sin pacto propio da 422): `horas_pacto_cargue_default` y `horas_pacto_descargue_default`, valor `{"horas","minutos"}`. Documentados en `parametros/README.md` y `swagger.yaml` (subido al repositorio de parametros, commit `7bea24b`).
- [ ] Subir a su propio repositorio de GitHub (pendiente de indicar cuál).

## 6l. Manifiestos (DESPLEGADA 16/dic)
- [x] Proyecto autocontenido en `lambdas-fuentes/manifiestos/` (mismo molde que remesas): `src/`, `template.yaml`, `samconfig.toml`, `package.json`, `tsconfig.json`, `swagger.yaml`, `postman/`, `README.md`. **Publica en SQS** (`QueueName`, por defecto `poseidon-rndc-queue`).
- [x] 6 rutas explícitas con JWT: `GET/POST /v1/manifiestos`, `GET/PUT /v1/manifiestos/{id}`, `POST /v1/manifiestos/{id}/radicar` y `/cumplido` (asíncronos, 202). Sin borrado. El proceso 73 (aceptación electrónica) NO está aquí: llega con el worker.
- [x] Verificado: bundle desde `src/` = original en **32 casos** contra la BD real (sin escrituras; ambos lados ejecutaron los mismos casos). `sam validate --lint` y `sam build` OK. Swagger validado (98 refs, 6 operaciones).
- [x] Desplegada: stack `lambda-poseidon-manifiestos-stack` (12 recursos), función `poseidon-manifiestos-prod`, 6 rutas con JWT. Verificado: rol con `sqs:SendMessage` SOLO sobre `poseidon-rndc-queue` (sin recibir, borrar ni DLQ) y `GetSecretValue` solo del secreto app; `RNDC_QUEUE_URL` correcta; 401 sin token (6/6); preflight 204 (12/12); las demás lambdas intactas; 17 casos contra la lambda desplegada OK.
- [ ] Parámetros opcionales que lee: `nit_monitoreo_flota` y `max_remesas_por_manifiesto` (documentados en `parametros/`; cambio local sin subir).
- [ ] Subir a su propio repositorio de GitHub (pendiente de indicar cuál).
- [ ] Decisión del equipo: las correcciones locales de documentación (descripciones de swagger en `parametros`, `tarifas`, `viajes` y `remesas`, y las claves opcionales de `parametros`) **no se suben** por ahora; los repositorios publicados conservan las descripciones partidas (solo afecta la documentación).

## 6m. Jobs (DESPLEGADA 16/dic)
- [x] Proyecto autocontenido en `lambdas-fuentes/jobs/` (molde de catalogos: solo lectura): `src/`, `template.yaml`, `samconfig.toml`, `package.json`, `tsconfig.json`, `swagger.yaml`, `postman/`, `README.md`. Sin SQS.
- [x] 1 ruta explícita con JWT: `GET /v1/jobs/{id}` (rol consulta). **Es una lambda HTTP normal**; la que NO lleva API Gateway y se dispara por SQS + regla programada es `rndc-worker`.
- [x] Verificado: bundle desde `src/` = original en **15 casos** contra la BD real (sin escrituras; ambos lados ejecutaron los mismos casos). **No se pudo probar el caso "job encontrado"** (no hay jobs en la BD). `sam validate --lint` y `sam build` OK. Swagger validado (22 refs; verificador de descripciones partidas OK).
- [x] Nombres libres en AWS (comprobado 16/dic): función `poseidon-jobs-prod`, `poseidon-rndc-worker-prod`, `poseidon-transacciones-prod` y la regla `poseidon-rndc-republish-prod`; no hay schedules de EventBridge Scheduler ni reglas de Poseidon (las 8 reglas existentes son de Atenea).
- [x] Desplegada: stack `lambda-poseidon-jobs-stack` (6 recursos), función `poseidon-jobs-prod`, 1 ruta con JWT (`GET /v1/jobs/{id}`). Verificado: rol con `GetSecretValue` solo del secreto app (sin scheduler ni SQS; no tiene `RNDC_QUEUE_URL`), 401 sin token, preflight 204, las demás lambdas intactas, 7 casos contra la lambda desplegada OK. El caso "job encontrado" se probó con una fila de prueba (200 con todos los campos).
- [x] Job de prueba (`PRUEBA-JOBS`, id `4712d714-...`) **borrado** el 16/dic con `poseidon_owner` (1 fila; la empresa demo quedó con 0 jobs; la lambda vuelve a responder "Job no encontrado" para ese id).
- [ ] Subir a su propio repositorio de GitHub (pendiente de indicar cuál).

## 6n. Transacciones (DESPLEGADA 16/dic)
- [x] Proyecto autocontenido en `lambdas-fuentes/transacciones/` (molde de jobs: solo lectura): `src/`, `template.yaml`, `samconfig.toml`, `package.json`, `tsconfig.json`, `swagger.yaml`, `postman/`, `README.md`. Sin SQS.
- [x] 1 ruta explícita con JWT: `GET /v1/rndc/transacciones`, **solo rol admin** (bitácora de llamadas al RNDC; devuelve el XML completo de solicitud y respuesta: información sensible).
- [x] Verificado: bundle desde `src/` = original en **18 casos** contra la BD real (sin escrituras; ambos lados ejecutaron los mismos casos). `sam validate --lint` y `sam build` OK. Swagger validado (19 refs; verificador de descripciones partidas OK).
- [x] Desplegada: stack `lambda-poseidon-transacciones-stack` (6 recursos), función `poseidon-transacciones-prod`, 1 ruta con JWT. Verificado: rol con `GetSecretValue` solo del secreto app (sin scheduler ni SQS), 401 sin token, preflight 204, las 13 lambdas anteriores intactas, y 18+ casos contra la lambda desplegada con 2 filas de prueba (lista, filtros `conError`/`proceso`/`radicado`/fechas/`jobId`, paginación; no se exponen `host` ni `clave`).
- [ ] Probar con un usuario **no admin** para confirmar el 403 (hoy solo hay un usuario admin en la empresa demo).
- [x] Las 2 filas de prueba de `rndc_transaccion` (`PRUEBA-TRANSACCIONES`) fueron **borradas** el 16/dic con `poseidon_owner` (exactamente 2 filas; la bitácora de la empresa demo quedó en 0 y la lambda responde lista vacía).
- [ ] Subir a su propio repositorio de GitHub (pendiente de indicar cuál).

## 6c. Lecciones de conductores y terceros (aplicar a las demás)
- Verificar SIEMPRE que el bundle nuevo responde igual al original: si el script de comparación no ejecuta ningún caso ("0 casos"), la prueba no vale (pasó una vez por una copia fallida).
- El zip de entrega es la fuente de verdad: `unzip -p lambdas/<x>.zip index.mjs` para el original; `index.mjs.map` para los fuentes.
- Poda de `src/` con el metafile de esbuild, y confirmar que el bundle queda idéntico.
- En YAML (swagger): comillas en textos con `: ` o ` #`, y dentro de `{ ... }` en una línea; validar con Ruby (`YAML.safe_load`) y comprobar `$ref`.
- Rutas explícitas por método (nunca `ANY` con JWT: rompe el preflight CORS).
- Publicadoras: parámetro `QueueName` → `RNDC_QUEUE_URL` y `sqs:SendMessage` desde el template.
- **Swagger — comas en descripciones:** dentro de `{ ... }` en una línea, una descripción SIN comillas que lleve coma se parte en silencio (YAML no da error: crea una clave falsa con el resto del texto). Poner siempre entre comillas las descripciones con coma, `:` o `#`. Verificar con `ruby herramientas/validar-swagger.rb` (desde `lambdas-fuentes/`), que además falla si algún YAML es inválido. Se halló en 5 de los 11 contratos (9 casos) y se corrigió a mano, de uno en uno.
- **No arreglar con regex global:** una expresión que "corregía" esas líneas dañó 23 líneas en los 11 contratos (hubo que revertir desde git). Corregir caso por caso, con el texto exacto, y re-validar.
- Si `esbuild` no resuelve un import de un archivo que el bundle original no trae (pasó con `rndc/tercero.ts` en viajes), buscarlo en las fuentes extraídas de otra lambda del mismo commit (p. ej. `rndc-worker`). Y `set -e` no protege dentro de comandos encadenados: comprobar que el análisis de dependencias funcionó antes de podar.

## 7b. Worker: DESPLEGADO 16/dic con disparadores APAGADOS
- [x] `lambdas-fuentes/rndc-worker/` autocontenido (`src/worker|rndc-client|core|db|aws`, `template.yaml`, `samconfig.toml`, `README.md`); `sam validate --lint` y `sam build` OK; 5 casos SQS iguales al original.
- [x] Revisión de BD: `poseidon_scheduler` correcto (sin BYPASSRLS, solo columnas limitadas de `rndc_job`, sin escritura); `poseidon_app` solo inserta en `rndc_transaccion`. Nombres `poseidon-rndc-worker-prod` y `poseidon-rndc-republish-prod` libres.
- [x] `tenant_rndc_config` del tenant demo cargada (ambiente pruebas, usuario TRUCK@4804, secret_ref `poseidon/rndc/<tenant>/pruebas`, activo).
- [x] Secreto RNDC creado por Jose (ARN `...pruebas-KTsp4H`); cargado en `RndcTenantSecretArn` y worker redesplegado (rol puede leerlo). Jose confirmó (19/dic) que el `username` del secreto es el mismo de la fila `tenant_rndc_config` (no verificado por mí: el usuario de despliegue no puede leer secretos).
- [x] Atributos de cola y DLQ: el equipo confirmó (19/dic) que coinciden con lo esperado (visibilidad 720 s, reintentos 5, etc.). No verificado por mí: el usuario de despliegue no tiene permisos de SQS.
- [ ] **Conectividad (probada 19/dic desde la red de las lambdas con `herramientas/prueba-conectividad`)**: DNS OK; IP pública de salida `100.50.148.32` (AWS, NO colombiana); TCP 443 abierto hacia los hosts de producción pero TIMEOUT hacia `rndcpruebas`; **TCP 8080 TIMEOUT hacia todos los hosts**. La EC2 con VPN sí llega, pero las lambdas no usan esa ruta. Pendiente (infraestructura): enrutar el tráfico de las 2 subredes privadas de las lambdas hacia las IPs del RNDC de pruebas (181.58.190.173/32) por la VPN, o abrir 8080 en la NAT y resolver la IP colombiana. Repetir la prueba después. Borrar el stack `lambda-poseidon-prueba-conectividad-stack` al terminar.
- [ ] Probar el secreto del scheduler como `poseidon_scheduler` (el usuario de despliegue no puede leer secretos).
- [x] Desplegado: stack `lambda-poseidon-rndc-worker-stack`, función `poseidon-rndc-worker-prod` (512 MB, 120 s, reservada 5), mapping SQS `Disabled` (batch 1, concurrencia 2), regla `poseidon-rndc-republish-prod` `DISABLED`, sin API Gateway ni URL. Probado a mano: republicador como `poseidon_scheduler` (publicados 0), SQS con job inexistente (ok) y cuerpo inválido (falla controlada). Lección: SAM ignora `!If` en `Schedule.Enabled`; se usa `State`.
- [ ] **Activar disparadores** (`HabilitarDisparadores=true`): solo con aprobación y RNDC accesible.
- [x] Código en `lambda-poseidon-worker-RNDC`.
- [x] Alarmas desplegadas (19/dic): `poseidon-rndc-worker-errores`, `poseidon-rndc-dlq-mensajes`, `poseidon-rndc-cola-antigua` + tema SNS `poseidon-rndc-alarmas`.
- [ ] **Agregar el correo de avisos**: poner `CorreoAlarmas=<correo del equipo>` en el samconfig, redesplegar y aceptar el correo de confirmación de AWS. Hasta entonces las alarmas existen pero no avisan a nadie.

## 7. Worker RNDC (último, independiente)
- [ ] Todo lo de la sección 4 más: rol exclusivo, 512 MB, timeout 120 s, concurrencia reservada 5.
- [ ] Variables extra: `DB_SCHEDULER_SECRET_ARN`, `RNDC_QUEUE_URL`, `RNDC_MAX_INTENTOS=5`, `RNDC_LEASE_SEGUNDOS=300`, `RNDC_ESPERA_BASE_SEGUNDOS=30`, `RNDC_MARGEN_REPUBLICAR_SEGUNDOS=900`.
- [ ] Política exclusiva: secreto scheduler (+ secreto RNDC del tenant de pruebas cuando exista) y SQS Receive/Delete/GetQueueAttributes/ChangeMessageVisibility/SendMessage.
- [ ] Disparador SQS: batch 1, window 0, ReportBatchItemFailures, concurrencia máx 2, **creado deshabilitado**.
- [ ] Regla EventBridge `rate(5 minutes)`, **deshabilitada**; un solo mecanismo (regla o Scheduler).
- [ ] **Bloqueo RNDC**: SOAP por HTTP TCP 8080; la NAT solo reenvía 443; pruebas exige IP colombiana. Responsable de infraestructura debe confirmar acceso, abrir 8080 limitado a destinos RNDC y probar desde Lambda privada.
- [ ] Secreto `poseidon/rndc/<tenantId>/pruebas` + fila en `tenant_rndc_config` (bajo RLS). No activar hasta aprobación formal.

## 8. Seguridad y aceptación (global)
- [ ] Token ausente/inválido/expirado → 401. Rol `consulta` no escribe. Usuario inactivo rechazado.
- [ ] Dos tenants de prueba no ven ni modifican datos del otro (incluyendo IDs directos). Hoy hay un solo tenant: crear un segundo de prueba para esta validación.
- [ ] Pruebas con **ID token** (la guía deja scopes vacíos). Revisar antes de producción: autorización con access token, recuperación de contraseña, exposición del RDS.
- [ ] Membresías/suscripción: no existen en Poseidon. Definir dónde viven y cómo se refleja en `usuario.activo` (ver conversación previa).
- [ ] Reversión: restaurar ZIP/versión anterior o quitar solo las rutas nuevas; no revertir migraciones; no purgar cola ni DLQ.

## 9. Cómo replicar el molde en las otras lambdas
Cada lambda debe quedar **autocontenida** como `lambdas-fuentes/conductores/` (código en `src/`, `template.yaml`, `samconfig.toml`, `package.json`, `tsconfig.json`, `README.md`). Pasos por lambda:
- [ ] Extraer fuentes del source map de su zip (`lambdas/<x>.zip`) a `src/` y crear lo que el compilador borró: barril `src/core/index.ts` con solo lo que use la lambda, `src/aws/index.ts`, `src/api/shared/queue.ts`, `src/db/schema.ts` (tipos mínimos). Quitar de `db/index.ts` el export de `worker.js` salvo en el worker.
- [ ] `npm install` y `npm run build`; ajustar `--external` y entrada (`src/handler/index.ts`).
- [ ] **Verificar contra la BD** que el bundle nuevo responde igual al zip original (mismos casos que en conductores).
- [ ] **`swagger.yaml` por lambda** (OpenAPI 3.0.3) con el contrato de sus endpoints; usar el de conductores como plantilla (mismo formato de respuesta `headers/messageResponse/data|errors`, seguridad `cognitoIdToken`, parámetros `message-uuid`/`request-app-id`/`Idempotency-Key`). Validar YAML y `$ref`, y contrastar con la lambda desplegada.
- [ ] **Rutas EXPLÍCITAS por método, NO `ANY`** (lección de conductores): con `ANY` + JWT el `OPTIONS` del preflight CORS devuelve 401 y el frontend falla; con rutas por método la API atiende el preflight (204). Esto corrige la sugerencia `ANY` de la guía (que ella misma permite sustituir). Comprobar siempre `OPTIONS` con `Origin` de Amplify → 204.
- [ ] En `template.yaml`: nombre de función, log group, nombre del stack y `s3_prefix` (`poseidon-<x>-prod`, `lambda-poseidon-<x>-stack`), `EntryPoints`, `RouteKey` y `SourceArn` según la sección 5 (las de una sola ruta no llevan `{proxy+}`).
- [ ] **Publicadoras** (terceros, vehiculos, viajes, remesas, manifiestos): variable `RNDC_QUEUE_URL` y política `sqs:SendMessage` sobre el **ARN** de la cola.
- [ ] **Worker**: sin API Gateway; rol exclusivo, variables y políticas de la sección 7, disparadores SQS y EventBridge **deshabilitados**; conserva `db/repositories/worker`.
- [ ] Mantener `Ambiente=pruebas`, 256 MB / 25 s (worker 512 MB / 120 s) y el mismo `Runtime`/`Arquitectura` que `lambda-poseidon-me-prod`.
- [ ] Nota de diseño: cada lambda lleva su copia de `api/ core/ db/ aws/`. Si se quiere evitar duplicación, extraer un paquete compartido una vez desplegadas todas.


## 6o. Parámetros de la empresa DEMO: valores de PRUEBA (16/dic)
- [x] Cargados en `parametro` (tenant demo, vigentes desde 2026-01-01) **solo para probar**: `retencion_fuente_pct=1`, `retencion_ica_por_mil=9.66`, `horas_pacto_cargue_default={24h,0m}`, `horas_pacto_descargue_default={24h,0m}`. Son los ejemplos del contrato, NO valores reales: los totales de retenciones no sirven como referencia.
- [ ] Cada empresa real configura los suyos desde el front (`POST /v1/parametros`); para reemplazar los de prueba basta cerrar la vigencia y crear la versión real.
- [ ] Opcionales sin cargar: `nit_monitoreo_flota`, `max_remesas_por_manifiesto`.


## 7c. Transporte RNDC por ambiente (guía POSEIDON_Guia_Deploy_RNDC_Backend.md, 20/dic)
- [x] Código: `src/worker/transporte.ts` (pruebas = proxy HTTPS de la VPS en Bogotá con Basic del secreto del proxy; producción = directo a los 3 destinos oficiales, sin proxy), selector `RNDC_AMBIENTE` estricto, `RNDC_TIMEOUT_MS`. 11 pruebas automáticas con fetch simulado (`npm test`). Subido al repo del worker.
- [x] Plantilla: `ProxySecretArn` (secreto `poseidon/prod/rndc-proxy-EM5c7x`), `ProxySoapUrl`, `TimeoutRndcMs`, permiso de lectura sobre el secreto del proxy. Changeset revisado (4 modificaciones, sin reemplazos).
- [x] **Validado (21/dic) lo agregado a mano en AWS y ya está en la plantilla**: variables `RNDC_PROXY_SECRET_ARN` y `RNDC_PROXY_CHECK_URL`; permiso de lectura del secreto del proxy (política en línea manual `PoseidonReadRNDCProxySecret`, ahora es parte de la política del rol en la plantilla). La detección de deriva marcó solo el rol (`/Policies/0`). Tras desplegar: no se elimina ninguna variable; se agregan `RNDC_PROXY_SOAP_URL` y `RNDC_TIMEOUT_MS`. Existe 1 versión publicada de la función (no es recurso del stack; se conserva).
- [x] **Worker desplegado (21/dic 01:48 UTC)** con el transporte por ambiente; disparadores apagados; variables del proxy conservadas. La política manual `PoseidonReadRNDCProxySecret` sigue en el rol (duplicada, inofensiva; borrar si se quiere).
- [x] **Prueba de conexión (21/dic, desde Lambda en la VPC con `herramientas/prueba-conectividad`, modo proxy)**: secreto del proxy leído; sin Basic = 401 (GET y POST); con Basic `GET /rndc-check` = 200 (520 ms) y POST = 200 (240 ms). El proxy y su salida con IP colombiana funcionan.
- [ ] **INCIDENCIA para infraestructura**: el POST a `/ws` devuelve la página índice del servidor del RNDC (HTML de 4212 bytes, título `wsSvr008svr`), NO un sobre SOAP. Comparado desde un equipo con IP colombiana: `http://rndcpruebas...:8080/ws` -> HTML; `http://rndcpruebas...:8080/soap/IBPMServices` -> sobre SOAP. Falta que Nginx reenvíe `/ws` hacia `/soap/IBPMServices` del upstream (`proxy_pass http://rndcpruebas.mintransporte.gov.co:8080/soap/IBPMServices;`). El código del worker no requiere cambios. Repetir la prueba tras el ajuste. **Validado (21/dic) con POST + Basic real del proxy y credenciales RNDC falsas**: el proxy acepta SOLO la ruta exacta `/ws` (200, devuelve la página índice del RNDC); `/ws/`, `/ws/soap/IBPMServices`, `/ws/IBPMServices`, `/ws/soap`, `/soap/IBPMServices` e `/IBPMServices` responden 404 de Nginx. El RNDC tiene un solo endpoint SOAP (`/soap/IBPMServices`) para todos los procesos; el proceso va dentro del XML, no en la ruta. Por eso la corrección va en Nginx (opción recomendada: `/ws` exacta -> upstream `/soap/IBPMServices`); si se prefiere prefijo (`location /ws/` -> upstream `/`), el worker debería enviar `/ws/soap/IBPMServices` (cambio de código y de `RNDC_PROXY_SOAP_URL`).
- [ ] Prueba POST sintético desde Lambda (sin credenciales reales) y, tras la autorización del transporte, consulta de solo lectura.
- [ ] **Condición de la guía**: confirmar autorización del intermediario y transporte aprobado por el Ministerio; el tramo VPS–RNDC va por HTTP 8080 sin cifrar. No enviar credenciales reales ni datos sensibles hasta resolverlo.
- [ ] Piloto de mínimo 15 días (requisito del cliente) y procedimiento de corte/rollback antes de producción.
- [ ] Descartado: puente propio / proveedor de VPS (ya hay VPS en Bogotá). El mensaje a infraestructura (`MENSAJE-INFRAESTRUCTURA-RNDC.md`) quedó obsoleto.

- [x] **Credencial de pruebas validada contra el RNDC (21/dic, directo desde un equipo con IP colombiana, consulta de solo lectura proceso 9, NIT inexistente 0)**: con `TRUCK@4804` responde `RNDC11: Documento no encontrado` (autenticó); con credenciales falsas responde `RNDC03: El código de usuario del xml no es valido`. La credencial es válida en pruebas. Fue un envío por HTTP sin cifrar, autorizado por el responsable; el worker aún no la usa en AWS (falta el ajuste de Nginx `/ws` -> `/soap/IBPMServices` y la condición de la guía sobre el transporte).

- [x] **INCIDENCIA de Nginx RESUELTA (21/dic)**: infraestructura ajustó `/ws`. Prueba desde Lambda en la VPC (`herramientas/prueba-conectividad`, modo proxy, `real:true`): sin Basic = 401 (GET y POST); con Basic `GET /rndc-check` = 200; `POST /ws` con credencial RNDC falsa = 200 y sobre SOAP con `RNDC03: El código de usuario del xml no es valido`; `POST /ws` con la credencial de pruebas de la empresa demo = 200 y `RNDC11: Documento no encontrado` (consulta de solo lectura, NIT inexistente 0, o sea autenticó). **Camino AWS -> proxy Bogotá -> RNDC de pruebas validado de punta a punta.**
- [ ] Siguiente: probar el WORKER mismo con un job real en pruebas (p. ej. sincronizar un tercero demo completo; escribe en el RNDC de pruebas) invocándolo a mano con un evento SQS; los disparadores siguen apagados. Requiere tercero demo y catálogos completos.
- [ ] Pendientes: condición de la guía sobre transporte aprobado por el Ministerio (tramo VPS-RNDC HTTP sin cifrar); borrar la política manual duplicada `PoseidonReadRNDCProxySecret` (opcional); borrar el stack `lambda-poseidon-prueba-conectividad-stack` al terminar (ahora puede leer el secreto del proxy y el RNDC de pruebas).

## 7d. Prueba de punta a punta del worker en AWS (21/dic) - tercero demo, proceso 11, ambiente pruebas
- [x] Flujo validado de extremo a extremo: `POST /v1/terceros/{id}/sincronizar` (202, jobId `b3adc091-...`) -> worker desplegado invocado a mano con el evento SQS -> BD -> secretos (proxy y RNDC) -> proxy Bogotá -> RNDC de pruebas -> bitácora (`rndc_transaccion`) -> job `RECHAZADO` con el mensaje del RNDC (visible por `GET /v1/jobs/{id}` y `GET /v1/rndc/transacciones`). El RNDC procesó el XML y respondió con errores de negocio, no de formato.
- Resultado: `TER005: El Nit de la Empresa de Transporte no es el correcto` (se envió el NIT inventado 900000001) y `TER016: El dígito de chequeo del NIT del Tercero no es el correcto` (tercero tipo N, numId 13720704 sin dígito de verificación). Usuario RNDC reportado: 73593.
- [ ] **Poner el NIT REAL de la empresa dueña de `TRUCK@4804`** en `tenant.nit` (hoy `900000001`, inventado; original `DEMO-001`). Pedir a Jose.
- [ ] Probar con un tercero de NIT válido: el RNDC valida el dígito de chequeo; probablemente `numId` deba incluir el DV (para 13720704 el DV DIAN calculado es 3 -> `137207043`). `numId` no se puede cambiar por la API: habría que crear otro tercero.
- [ ] El mensaje SQS de esta prueba (job ya cerrado) sigue en la cola; el worker lo descartará al activarse los disparadores (`tomarJob` -> descartar). No se pudo purgar (sin permisos de SQS).
- [ ] La transacción rechazada queda en la bitácora (solo anexar); es esperado.

### 7d (continuación, 21/dic) - iteraciones con el NIT 9017977765 entregado
- [x] Con numId con DV (`137207043`): desaparece `TER016`. Confirmado: para tercero tipo N el RNDC exige el NIT **con** dígito de verificación (DV DIAN: 901797776 -> 5; 13720704 -> 3).
- [x] Con una sede (`codSede 1`, "Sede principal"): desaparecen `TER090` y `TER100`. Un tercero tipo NIT necesita sede (código y nombre); persona natural lleva sede 0.
- [ ] **`TER005: El Nit de la Empresa de Transporte no es el correcto` PERSISTE** con `NUMNITEMPRESATRANSPORTE = 9017977765` (10 dígitos) y con `901797776` (9 dígitos). La consulta de solo lectura proceso 9 con ambos NIT (con y sin comillas) responde `RNDC11 Documento no encontrado` (no concluyente: no se sabe si el proceso 9 consulta empresas). Pedir a Jose el valor EXACTO de `NUMNITEMPRESATRANSPORTE` que el RNDC de pruebas tiene para el usuario 73593 (`TRUCK@4804`).
- Estado de la BD demo tras las pruebas: `tenant.nit = 901797776` (original `DEMO-001`); terceros nuevos `prueba fer SAS` (numId 137207043, con sede 1, job RECHAZADO); el tercero 13720704 (sin DV) rechazado. Nada quedó registrado en el RNDC.

### 7d (resultado final, 21/dic) - PRIMER REGISTRO EXITOSO EN EL RNDC DE PRUEBAS
- [x] **Causa de TER005 encontrada con el manifiesto de ejemplo (PDF)**: la empresa de transporte es `EMPRESA DE CARGA TRUCK EXPRESS S.A.S`, **Nit 9018605600** (DV 0 verificado), prefijo de consecutivo `TRUCKE`. El NIT 9017977765 (INVERSIONES TRANSMOVIL BARUK) es el **titular del manifiesto** (dueño del vehículo), no la empresa de transporte.
- [x] `tenant.nit = 9018605600` (demo). Reintento: el RNDC **aceptó** el proceso 11 (tercero `prueba fer SAS`, tipo N, numId con DV `137207043`, sede 1): respuesta `<ingresoid>516827312</ingresoid>`, job `OK`, bitácora con `radicado 516827312` y sin error. Flujo completo AWS -> worker -> proxy Bogotá -> RNDC pruebas -> BD validado.
- Reglas del RNDC aprendidas: (1) tercero tipo N lleva el NIT con dígito de verificación en `numId`; (2) tercero tipo NIT exige sede (código y nombre); persona natural sede 0; (3) `NUMNITEMPRESATRANSPORTE` es el NIT de la empresa de transporte habilitada para el usuario (10 dígitos con DV tal como figura en el manifiesto).
- [ ] Documentación a corregir: el swagger/README de `transacciones` dice que en pruebas el radicado es > 900.000.000 y que la BD lo impone; la migración `1762905600000_radicados-pruebas.sql` ya eliminó esa restricción (el RNDC de pruebas devuelve p. ej. 516827312 para terceros).
- [ ] Datos demo: `tenant.razon_social` sigue `Poseidon Demo` y `prefijo_consecutivo` `DEMO`; en el manifiesto real el consecutivo es `TRUCKE####`. Decidir si se actualizan.
- [ ] Siguientes pruebas en pruebas: vehículo (proceso 12), conductor, remesa (3), manifiesto (4), cumplidos (5, 6). Requieren catálogos RNDC completos.

### 7e. Prueba del vehículo (proceso 12) en pruebas - 21/dic
- [x] Documentación de `transacciones` corregida y subida (commit 8a6f6d4): el radicado de pruebas no tiene rango fijo.
- Remolque de prueba `R98765` (propietario y tenedor = tercero ya aceptado 137207043) creado y enviado: **RECHAZADO** por `VEH210: El número de póliza reportado no coincide con el registro de esta placa en el RUNT`. **El RNDC de pruebas valida el vehículo contra el RUNT**: una placa inventada no sirve; hace falta un vehículo real registrado en el RUNT (con su SOAT).
- [ ] Un camión/tractocamión (no remolque) exige `linea` y `combustible`; el catálogo de `linea` y `color` está vacío y los demás son de relleno (marca 366 = "MARCA 366"). No se puede crear un vehículo motor hasta cargar los catálogos oficiales (script de Jose).
- [ ] Datos reales para la prueba (del manifiesto de ejemplo, no copiados aquí): usar la placa, SOAT y propietario/tenedor de un vehículo real de la empresa, con los códigos oficiales de marca, línea, color, configuración y combustible.
- [ ] Limpieza opcional en la demo: vehículo `R98765` (job RECHAZADO), terceros QA y `prueba fer SAS` sin DV.

### 7f. Worker ACTIVADO en pruebas (21/dic 03:13 UTC)
- [x] `HabilitarDisparadores=true`: mapping de la cola `Enabled` (lote 1, concurrencia 2, respuesta parcial) y regla `poseidon-rndc-republish-prod` `ENABLED` (cada 5 min). Ambiente `pruebas`. Subido al repo (samconfig).
- [x] Verificado tras activar: el worker consumió los 5 mensajes viejos de las pruebas (descartados sin tocar el RNDC; transacciones 5 -> 5), sin errores; el republicador corrió (publicados 0).
- [ ] La alarma `poseidon-rndc-cola-antigua` quedó en ALARM por esos mensajes viejos; debe volver a OK sola. Revisar.
- [ ] Correo de alarmas pendiente (`CorreoAlarmas` en samconfig + redespliegue + confirmar suscripción).
- [ ] Antes de abrir a usuarios: borrar el stack `lambda-poseidon-prueba-conectividad-stack`, cambiar contraseñas de BD y cerrar 5432, catálogos oficiales del RNDC, condición de la guía sobre el transporte con el Ministerio.
- Rollback del worker: `HabilitarDisparadores=false` y redesplegar.
