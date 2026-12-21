# Poseidón | Guía de despliegue del backend en AWS

**Hidrasoft S.A.S. — Equipo de desarrollo**  
**Entrega:** 548e2ee · **Región:** us-east-1 · **Fecha:** 15 de diciembre de 2026  
**Alcance:** 14 funciones pendientes, integración con infraestructura existente y pruebas desde Amplify.

## 1. Objetivo y reglas de trabajo

Desplegar las 13 funciones HTTP restantes y el worker RNDC sin recrear la infraestructura existente. La función `poseidon-me-prod` ya respondió HTTP 200 y el frontend productivo mostró el usuario administrador y la empresa Poseidon Demo. Usarla como referencia de configuración, sin sobrescribirla.

- Trabajar en `us-east-1`, cuenta autorizada de Hidrasoft. No crear otra API, VPC, RDS, NAT, User Pool ni aplicación Amplify.
- Mantener `RNDC_AMBIENTE=pruebas`. No realizar radicaciones reales ni activar el worker hasta aprobación del responsable técnico.
- No compartir contraseñas, tokens, secretos ni datos de clientes en tickets, logs o repositorios.
- Cada desarrollador debe registrar función, versión/hash, rol, rutas, pruebas y resultado. Coordinar cambios compartidos de API Gateway e IAM para evitar conflictos.
- No volver a ejecutar migraciones ni ampliar permisos de BD sin revisión. Las diez migraciones ya fueron aplicadas.

## 2. Inventario de infraestructura existente

| Recurso | Valor |
|---|---|
| API HTTP | `poseidon-api-prod` / `5e8cpcgbwl` |
| URL API | `https://5e8cpcgbwl.execute-api.us-east-1.amazonaws.com` |
| Stage | `$default`, auto deploy habilitado |
| Frontend | `https://main.didzvi5y60e6s.amplifyapp.com` |
| Autorizador | `poseidon-cognito-authorizer` (confirmar nombre/ID en consola) |
| Cognito pool | `poseidon-users-prod` / `us-east-1_YJdKEkmQ2` |
| App client | `poseidon-web` (copiar Client ID real desde Cognito) |
| VPC | `vpc-0cee28729805cf68e` |
| Subred privada A | `subnet-030af59e291a2a71a` / `172.31.100.0/24` |
| Subred privada B | `subnet-092e8abf56c9d9ecf` / `172.31.101.0/24` |
| SG Lambda | `poseidon-sg-lambda` (copiar ID desde Lambda me) |
| SG RDS | `poseidon-sg-rds` |
| NAT | `poseidon-nat-prod` / EIP `100.50.148.32` |
| RDS | `database-pseidon.ctiw48myq04p.us-east-1.rds.amazonaws.com` |
| BD / puerto | `poseidon` / TCP 5432 |
| Secretos | `poseidon/db/app`, `poseidon/db/scheduler` |
| Layer | `poseidon-rds-ca:1` |
| ARN layer | `arn:aws:lambda:us-east-1:650251704076:layer:poseidon-rds-ca:1` |

Confirmar los identificadores contra la función me y la consola antes de operar. No usar el endpoint público de RDS como justificación para abrir el SG a Internet. La conexión Lambda–RDS usa la red privada.

## 3. Paquetes y matriz de despliegue

Descomprimir `poseidon-backend-548e2ee.zip`. Desde su carpeta raíz ejecutar:

```bash
shasum -a 256 -c SHA256SUMS
cat VERSION
unzip -l lambdas/catalogos.zip
```

Cada ZIP contiene su propio `index.mjs`; cargar el ZIP individual intacto. Handler `index.handler`, ESM, Node.js >=20 según la entrega. Usar el mismo runtime soportado y arquitectura que me (preferiblemente Node.js 22 o 24 si coincide con la capa); no asumir arquitectura sin verificar. No subir el ZIP exterior ni recomprimir una carpeta padre.

| Orden | ZIP | Función | Rutas a crear | Publica SQS |
|---:|---|---|---|---|
| 1 | catalogos.zip | poseidon-catalogos-prod | GET /v1/catalogos/municipios; GET /v1/catalogos/{categoria} | No |
| 2 | parametros.zip | poseidon-parametros-prod | ANY /v1/parametros; ANY /v1/parametros/{proxy+} | No |
| 3 | terceros.zip | poseidon-terceros-prod | ANY /v1/terceros; ANY /v1/terceros/{proxy+} | Sí |
| 4 | sedes.zip | poseidon-sedes-prod | ANY /v1/sedes; ANY /v1/sedes/{proxy+} | No |
| 5 | clientes.zip | poseidon-clientes-prod | ANY /v1/clientes; ANY /v1/clientes/{proxy+} | No |
| 6 | conductores.zip | poseidon-conductores-prod | ANY /v1/conductores; ANY /v1/conductores/{proxy+} | No |
| 7 | vehiculos.zip | poseidon-vehiculos-prod | ANY /v1/vehiculos; ANY /v1/vehiculos/{proxy+} | Sí |
| 8 | tarifas.zip | poseidon-tarifas-prod | ANY /v1/tarifas; ANY /v1/tarifas/{proxy+} | No |
| 9 | viajes.zip | poseidon-viajes-prod | ANY /v1/viajes; ANY /v1/viajes/{proxy+} | Sí |
| 10 | remesas.zip | poseidon-remesas-prod | ANY /v1/remesas; ANY /v1/remesas/{proxy+} | Sí |
| 11 | manifiestos.zip | poseidon-manifiestos-prod | ANY /v1/manifiestos; ANY /v1/manifiestos/{proxy+} | Sí |
| 12 | jobs.zip | poseidon-jobs-prod | GET /v1/jobs/{id} | No |
| 13 | transacciones.zip | poseidon-transacciones-prod | GET /v1/rndc/transacciones | No |
| 14 | rndc-worker.zip | poseidon-rndc-worker-prod | Ninguna: SQS + EventBridge | Sí |

Las rutas ANY son una decisión de despliegue para delegar el enrutamiento al controlador interno; no autorizan operaciones por sí solas. El backend valida método, ruta y rol. Se pueden sustituir por rutas explícitas auditadas. `{proxy+}` no cubre la ruta base: crear ambas. No crear una ruta global `$default` ni `ANY /{proxy+}`. La etapa `$default` es distinta de una ruta `$default`.

## 4. Preparación de SQS (antes de funciones publicadoras)

En SQS, región us-east-1, comprobar si existen las colas. Si no, crear:

1. `poseidon-rndc-dlq`, tipo Standard, cifrado SSE-SQS, retención propuesta 14 días.
2. `poseidon-rndc-queue`, tipo Standard, SSE-SQS, retención propuesta 4 días, visibility timeout 720 segundos, long polling 20 segundos.
3. En la cola principal habilitar DLQ, seleccionar la anterior y máximo de recepciones 5. Restringir redrive allow policy de DLQ a la cola principal si se configura.
4. Copiar URL y ARN de la cola principal. La URL se usa en variables; el ARN en IAM. No confundirlos.
5. Crear alarma CloudWatch sobre `ApproximateNumberOfMessagesVisible` de la DLQ >=1, con destino SNS del equipo y suscripción confirmada.

Los 720 s corresponden a seis veces el timeout propuesto de 120 s del worker, con batch window 0. Si cambia el timeout, recalcular. No activar consumo todavía. Si se utiliza SSE-KMS en vez de SSE-SQS, revisar permisos KMS específicos.

## 5. Crear una Lambda HTTP (repetir para las 13 funciones)

### 5.1 Crear función

AWS Lambda > Funciones > Crear función > Crear desde cero.

- Nombre: según matriz.
- Runtime y arquitectura: iguales a `poseidon-me-prod`, previa verificación de compatibilidad.
- Permisos: crear un rol de ejecución por función (recomendado), o reutilizar únicamente un rol aprobado con idénticos permisos mínimos. No reutilizar el rol del worker en funciones HTTP.
- No habilitar Function URL. No crear trigger público adicional.
- Configuración general: memoria inicial propuesta 256 MB, timeout 25 s para HTTP; ajustar por métricas. El límite de integración HTTP API debe ser mayor que el timeout de función.

### 5.2 Cargar código

Código > Cargar desde > Archivo .zip > seleccionar el paquete individual > Guardar. En configuración de runtime comprobar `index.handler`. Verificar que el código esté desplegado y no quede el ejemplo inicial.

### 5.3 Asociar VPC

Configuración > VPC > Editar. Seleccionar la VPC, ambas subredes privadas y exclusivamente `poseidon-sg-lambda` del inventario. Esperar estado Active y Last update successful.

El rol debe tener previamente `AWSLambdaVPCAccessExecutionRole`. Esta política incluye permisos de logs y gestión de interfaces ENI; `AWSLambdaBasicExecutionRole` es redundante si ya se tiene la primera. No añadir acceso administrativo EC2.

Verificar SG Lambda sin reglas de entrada, salida que permita TCP 5432 hacia RDS y TCP 443 para servicios AWS por NAT (si se conserva salida amplia existente, no modificarla sin coordinación). SG RDS permite 5432 desde SG Lambda. No abrir 5432 a 0.0.0.0/0.

### 5.4 Asociar certificado SSL

Código > Capas > Agregar capa > Capas personalizadas > `poseidon-rds-ca` > versión 1. Alternativamente usar ARN del inventario. Confirmar compatibilidad runtime/arquitectura. Ruta del certificado: `/opt/certs/global-bundle.pem`. No deshabilitar `rejectUnauthorized`.

### 5.5 Variables de entorno

Configuración > Variables de entorno > Editar. Agregar cada clave por separado:

| Clave | Valor |
|---|---|
| DB_PROXY_HOST | database-pseidon.ctiw48myq04p.us-east-1.rds.amazonaws.com |
| DB_NAME | poseidon |
| DB_APP_SECRET_ARN | ARN completo real de poseidon/db/app |
| NODE_EXTRA_CA_CERTS | /opt/certs/global-bundle.pem |
| RNDC_AMBIENTE | pruebas |
| COGNITO_USER_POOL_ID | us-east-1_YJdKEkmQ2 |
| COGNITO_CLIENT_ID | Client ID real de poseidon-web |
| RNDC_QUEUE_URL | URL real de cola principal, solo cinco publicadoras y worker |

La entrega documenta RDS Proxy, pero el despliegue existente usa RDS directo con la misma variable `DB_PROXY_HOST`; me ya funcionó así. No crear Proxy ni poner `https://` o puerto en el hostname. Copiar ARN del secreto desde Secrets Manager incluyendo sufijo aleatorio. No colocar contraseñas en variables. No definir `POSEIDON_DEV`, `RNDC_PERMITIR_REF_LOCAL`, `DATABASE_URL_APP` ni `DATABASE_URL_SCHEDULER`.

### 5.6 IAM: acceso al secreto de aplicación

Lambda > Configuración > Permisos > abrir rol de ejecución > Agregar permisos > Crear política insertada > JSON. Nombre sugerido `poseidon-read-db-app-secret`.

```json
{
  "Version": "2012-10-17",
  "Statement": [{
    "Sid": "ReadAppDatabaseSecret",
    "Effect": "Allow",
    "Action": "secretsmanager:GetSecretValue",
    "Resource": "REEMPLAZAR_ARN_COMPLETO_SECRET_APP"
  }]
}
```

El secreto contiene `username` (poseidon_app) y `password`. No copiar el contenido al ticket. Si usa clave KMS propia, agregar `kms:Decrypt` limitado a esa clave y revisar su key policy. No usar SecretsManagerReadWrite ni Resource `*` para secretos. Las funciones HTTP no requieren secreto scheduler ni secretos RNDC.

### 5.7 IAM adicional para las cinco publicadoras

Solo terceros, vehiculos, viajes, remesas y manifiestos: agregar política `poseidon-send-rndc-queue`.

```json
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Action": "sqs:SendMessage",
    "Resource": "REEMPLAZAR_ARN_COLA_PRINCIPAL"
  }]
}
```

El paquete usa SendMessageBatch; IAM lo autoriza con `sqs:SendMessage`. No agregar una acción IAM ficticia SendMessageBatch. No conceder permisos de consumo a las funciones HTTP.

## 6. Integrar cada función HTTP en API Gateway existente

1. API Gateway > `poseidon-api-prod` > Integraciones > Administrar integraciones > Crear.
2. Tipo Lambda, región us-east-1, seleccionar función correspondiente, payload format 2.0. Crear integración.
3. Rutas > Crear: elegir método y ruta de la matriz. Para ANY crear tanto base como `{proxy+}`. Asociar ambas a la misma integración; no crear una Lambda por ruta.
4. En Autorización, asociar `poseidon-cognito-authorizer` a **cada ruta**. Tipo JWT; identity source `$request.header.Authorization`; issuer `https://cognito-idp.us-east-1.amazonaws.com/us-east-1_YJdKEkmQ2`; audience Client ID real de poseidon-web. Scopes vacíos para compatibilidad con el ID token del frontend actual. No dejar Authorization NONE en rutas de negocio.
5. Confirmar que la consola añadió permiso de invocación a la política basada en recursos de Lambda. Principal `apigateway.amazonaws.com`, SourceArn restringido a esta API y preferiblemente a sus rutas. Si falta, usar `aws lambda add-permission` con un statement ID único y ARN de ejecución de esta API, método/ruta adecuados. No confundir con rol de ejecución.
6. Stage `$default` con auto deploy: guardar basta; no crear stage prod ni cambiar URL de Amplify. Esperar despliegue exitoso.
7. Comprobar que GET /v1/me continúa funcionando.

Ejemplo de permiso manual para ruta base de viajes (solo si falta; repetir para subrutas con otro statement ID y sufijo `/v1/viajes/*`):

```bash
aws lambda add-permission --region us-east-1 \
  --function-name poseidon-viajes-prod \
  --statement-id apigw-viajes-base \
  --action lambda:InvokeFunction --principal apigateway.amazonaws.com \
  --source-arn 'arn:aws:execute-api:us-east-1:650251704076:5e8cpcgbwl/$default/*/v1/viajes'
```

## 7. CORS: conservar configuración que permitió el login

API Gateway > CORS. Origin exacto `https://main.didzvi5y60e6s.amplifyapp.com` sin barra final. AllowHeaders: cinco elementos separados (`authorization`, `content-type`, `message-uuid`, `request-app-id`, `idempotency-key`). Métodos GET, POST, PUT, PATCH, DELETE, OPTIONS; max age 300; credentials false; expose headers vacío. No usar `*` como origen. HTTP API gestiona el preflight automáticamente; no añadir autorizador a OPTIONS. No modificar Amplify si el endpoint y origen siguen iguales.

```bash
aws apigatewayv2 get-api --api-id 5e8cpcgbwl --region us-east-1 --query CorsConfiguration
aws apigatewayv2 get-routes --api-id 5e8cpcgbwl --region us-east-1 \
 --query 'Items[].{Ruta:RouteKey,Auth:AuthorizationType,Destino:Target}' --output table
```

## 8. Worker RNDC: despliegue independiente

Crear `poseidon-rndc-worker-prod` con `rndc-worker.zip`, handler, runtime, VPC, subredes, SG, capa y variables comunes del paso 5. Rol exclusivo. Memoria inicial propuesta 512 MB, timeout 120 s. Concurrencia reservada propuesta 5 y máximo de concurrencia del mapping 2 inicialmente, sujetos a cuotas y capacidad RDS/NAT. No conectar a API Gateway ni habilitar Function URL.

Variables adicionales:

| Clave | Valor |
|---|---|
| DB_SCHEDULER_SECRET_ARN | ARN real de poseidon/db/scheduler |
| RNDC_QUEUE_URL | URL cola principal |
| RNDC_MAX_INTENTOS | 5 |
| RNDC_LEASE_SEGUNDOS | 300 |
| RNDC_ESPERA_BASE_SEGUNDOS | 30 |
| RNDC_MARGEN_REPUBLICAR_SEGUNDOS | 900 |
| RNDC_HOSTS_JSON | Omitir para usar hosts del paquete; cambiar solo con aprobación |

IAM: política VPC y secreto app como en paso 5, más la siguiente política exclusiva. Sustituir placeholders con ARNs reales. Para RNDC usar ARNs exactos de los secretos de tenants habilitados (incluido sufijo); actualizar al incorporar tenants. No otorgar acceso a secretos de producción durante pruebas.

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {"Effect":"Allow","Action":"secretsmanager:GetSecretValue","Resource":["REEMPLAZAR_ARN_SCHEDULER","REEMPLAZAR_ARN_RNDC_TENANT_PRUEBAS"]},
    {"Effect":"Allow","Action":["sqs:ReceiveMessage","sqs:DeleteMessage","sqs:GetQueueAttributes","sqs:ChangeMessageVisibility","sqs:SendMessage"],"Resource":"REEMPLAZAR_ARN_COLA_PRINCIPAL"}
  ]
}
```

Si todavía no hay secreto RNDC, omitir ese ARN hasta crearlo. No usar placeholders literalmente. Scheduler usa `poseidon_scheduler`, con lectura limitada de jobs; no ampliar a todas las tablas.

### 8.1 Disparador SQS

Lambda > Agregar desencadenador > SQS > cola principal > batch size 1, batch window 0, habilitar ReportBatchItemFailures (respuesta parcial), máximo de concurrencia 2 propuesto. Crear inicialmente deshabilitado. Verificar mapping y permisos. No conectar DLQ al worker automáticamente.

### 8.2 Disparador programado

EventBridge > Reglas > Crear regla programada (regla clásica, si disponible) > `poseidon-rndc-republish-prod` > `rate(5 minutes)` > destino Lambda worker. Crear deshabilitada. Permitir invocación desde `events.amazonaws.com` restringida al ARN de la regla. Si se utiliza EventBridge Scheduler, configurar rol de ejecución de Scheduler con `lambda:InvokeFunction` sobre el worker y schedule equivalente. No crear ambos mecanismos. El handler distingue eventos con `Records` (SQS) de eventos programados (republicación).

### 8.3 Bloqueo RNDC: red y credenciales

La entrega incluye SOAP por **HTTP TCP 8080**, ruta `/soap/IBPMServices`. Hosts por defecto:

- Pruebas: `rndcpruebas.mintransporte.gov.co`.
- Producción: `rndcws2.mintransporte.gov.co` (expedir), `plc.mintransporte.gov.co` (consultas), `rndcws.mintransporte.gov.co` (general).

El README indica que pruebas requiere IP colombiana y producción admite EE. UU.; esto no se ha comprobado en vivo. La NAT actual está en us-east-1 y solo reenvía TCP 443. No asumir que la prueba de Internet valida RNDC. Antes de activar worker, responsable de infraestructura debe confirmar acceso autorizado, resolver hosts y probar TCP 8080 desde Lambda privada. Si procede, agregar entrada TCP 8080 al SG NAT desde las dos subredes privadas y regla forward nftables persistente limitada a destinos RNDC aprobados; verificar salida del SG y actualizar IPs si cambian. No abrir 8080 al público ni cambiar reglas existentes sin respaldo. Si el proveedor exige IP colombiana, coordinar una salida autorizada en Colombia. Confirmar seguridad del transporte HTTP con el proveedor antes de transmitir credenciales reales.

Crear secreto `poseidon/rndc/<tenantId>/pruebas` con JSON username/password; registrar `tenant_rndc_config` bajo contexto RLS con `tenant_id`, `ambiente`, `username`, `secret_ref` (referencia exacta admitida por el código), `activo`. No insertar credenciales en BD. Validar formato de referencia con el equipo de backend antes de activar. No cambiar ambiente a producción. Cargar catálogos oficiales RNDC/municipios mediante procedimiento aprobado: la entrega no acredita que estén completos.

## 9. Pruebas obligatorias por función

### 9.1 Prueba directa Lambda

En consola > Test > evento privado. Ejemplo para viajes; adaptar ruta y query a cada controlador. Claims simulados del tenant demo existente, no token real:

```json
{
  "version":"2.0",
  "routeKey":"ANY /v1/viajes",
  "rawPath":"/v1/viajes",
  "rawQueryString":"pageSize=20&pageNumber=1",
  "queryStringParameters":{"pageSize":"20","pageNumber":"1"},
  "headers":{"content-type":"application/json","message-uuid":"8d36226a-9e4e-4d93-95cb-6d0c26f3e101","request-app-id":"poseidon-front"},
  "requestContext":{"http":{"method":"GET","path":"/v1/viajes"},"authorizer":{"jwt":{"claims":{"custom:tenant_id":"41041cff-754f-4a30-bfd7-d3cff4f6c87e","sub":"e4e87458-c081-70fd-0209-00f3be08de9c","email":"jadocenteu@gmail.com","token_use":"id"},"scopes":[]}}},
  "isBase64Encoded":false
}
```

Esperar HTTP 200 en consultas válidas, incluso lista vacía. Para jobs usar ID real de un job de prueba; no inventar registros. Para catálogos usar categoría válida. No ejecutar POST de radicación en esta fase. Para operaciones idempotentes usar `Idempotency-Key` único por operación y reutilizarlo únicamente al reintentar la misma operación.

### 9.2 API Gateway

```bash
API='https://5e8cpcgbwl.execute-api.us-east-1.amazonaws.com'
ORIGIN='https://main.didzvi5y60e6s.amplifyapp.com'
curl -i -X OPTIONS "$API/v1/viajes" \
 -H "Origin: $ORIGIN" -H 'Access-Control-Request-Method: GET' \
 -H 'Access-Control-Request-Headers: authorization,content-type,message-uuid,request-app-id'
curl -i "$API/v1/viajes"
```

OPTIONS debe responder 2xx y encabezados CORS correctos; GET sin token debe devolver 401. Repetir por ruta. Probar con token real desde el navegador; no copiar tokens a documentos. Un 200 de Lambda con claims simulados no prueba el autorizador JWT.

### 9.3 Frontend productivo

Abrir Amplify, iniciar sesión con usuario autorizado, DevTools > Network, probar cada módulo. Verificar GET /v1/me y peticiones del módulo con HTTP 200, listas vacías sin error y operaciones permitidas según rol. Registrar errores reales de Network y CloudWatch. No cambiar CORS para ocultar rutas faltantes.

### 9.4 Seguridad y worker

Probar token ausente, inválido y expirado; rol consulta no puede escribir; usuario inactivo rechazado; dos tenants de prueba no pueden leer ni modificar datos ajenos (incluyendo IDs directos). Probar idempotencia y errores controlados. Worker: verificar acceso a ambos secretos de BD, SQS, republicación, fallos parciales, reintentos y DLQ en ambiente controlado. Activar triggers únicamente tras aprobación de red RNDC y datos de prueba. No usar mensajes ficticios en la cola compartida sin coordinación.

## 10. Diagnóstico rápido

| Síntoma | Revisar |
|---|---|
| 401 | JWT, issuer, audience, expiración, asociación de autorizador |
| 403 | Rol, usuario activo, contexto tenant, permisos de invocación según origen del error |
| 404 o CORS en módulo | Ruta base/subruta, integración, despliegue; verificar HTTP original con curl |
| 500 / AccessDenied | CloudWatch, ARN secreto, IAM, KMS, permisos SQL |
| Error SSL | Layer v1, NODE_EXTRA_CA_CERTS, hostname; no desactivar TLS |
| Timeout | VPC, SG, NAT, DNS, RDS, timeout y puerto destino |
| ImportModuleError | ZIP individual, index.mjs en raíz, handler/runtime |
| SQS AccessDenied | ARN cola, SendMessage o permisos worker, KMS si aplica |
| RNDC no conecta | Puerto 8080, reglas NAT, IP geográfica autorizada, hosts |

CloudWatch > Log groups > `/aws/lambda/<nombre>`; establecer retención propuesta 30 días y alarmas de Errors/Throttles y duración. Supervisar conexiones RDS, memoria/CPU/disco NAT y edad de mensajes SQS. RDS directo y NAT única son decisiones de costo con límites de escalabilidad y disponibilidad; revisar antes de aumentar concurrencia. No registrar JWT, contraseñas ni SOAP con credenciales.

## 11. Entrega, aceptación y reversión

Por cada función registrar:

- [ ] ZIP/hash y versión verificados.
- [ ] Runtime, arquitectura, handler, memoria y timeout.
- [ ] Rol, permisos mínimos, VPC, subredes, SG, layer y variables.
- [ ] Integración y todas las rutas JWT (o triggers deshabilitados/validados para worker).
- [ ] Prueba directa, prueba API sin token y prueba frontend autenticada.
- [ ] Evidencia CloudWatch sin información sensible y responsable de despliegue.

Antes de cambios futuros guardar configuración previa y publicar versión de Lambda; si se usan aliases, apuntar integración al alias aprobado y conceder permiso correspondiente. Para revertir, restaurar ZIP/configuración anterior o versión/alias previo; para rutas nuevas defectuosas, retirar solo sus rutas/integraciones y no afectar me. Para worker, deshabilitar mapping y regla; no purgar cola ni DLQ. No revertir migraciones automáticamente.

## 12. Fuentes y límites de esta guía

Base técnica: `poseidon-backend-548e2ee.zip`, `LEEME.md`, inventario de ZIP, controladores y código worker recuperados de los source maps incluidos; configuración y resultados compartidos durante el despliegue de me. Los valores de memoria, timeout, retención, concurrencia, nombres de colas y estrategia ANY son propuestas operativas, no requisitos certificados de la entrega. No se consultó la cuenta AWS en vivo: verificar IDs, ARNs, runtime, estado de colas y autorizador antes de aplicar. La entrega declara pruebas con PostgreSQL 16 y RNDC simulado; no acredita radicaciones aceptadas por RNDC real. El entorno actual usa PostgreSQL 18 y solo se ha validado me; probar las restantes funciones. Revisar antes de producción autorización mediante access token, aislamiento multiempresa, permisos mínimos SQL, recuperación de contraseña y exposición pública de RDS. Mantener RNDC en pruebas hasta aprobación formal.
