# Poseidon — entrega de backend (548e2ee)

Contiene solo lo desplegable. No incluye código fuente, pruebas ni documentación de diseño.

```
lambdas/       un .zip por función (handler: index.handler, runtime Node.js ≥ 20, ESM)
migraciones/   SQL de node-pg-migrate, en orden por nombre de archivo
SHA256SUMS     verificación de integridad:  shasum -a 256 -c SHA256SUMS
VERSION        commit y fecha de compilación
```

## Funciones
Una Lambda HTTP por entidad detrás de API Gateway HTTP API (con autorizador Cognito) y `rndc-worker`.
Rutas: `/v1/<entidad>/...`. `GET /v1/me` devuelve el tenant y el rol del usuario autenticado.
El worker tiene dos disparadores: la cola SQS (`batchSize` 1, `ReportBatchItemFailures`) y una regla programada cada 5 minutos.

## Orden de despliegue
1. Crear los roles de BD (`poseidon_owner`, `poseidon_app`, `poseidon_scheduler`) **antes** de migrar.
   `poseidon_app` y `poseidon_scheduler` no pueden ser dueños, superusuarios ni tener `BYPASSRLS`: el aislamiento entre empresas depende de ello.
   `poseidon_owner` debe tener privilegios por defecto `SELECT/INSERT/UPDATE/DELETE` (y secuencias) hacia `poseidon_app`.
2. Aplicar las migraciones con el rol dueño (node-pg-migrate, carpeta `migraciones/`).
3. Subir las Lambdas y activar los disparadores.

## Variables de entorno
| Variable | Contenido |
|---|---|
| `DB_PROXY_HOST`, `DB_NAME`, `DB_APP_SECRET_ARN` | Conexión de runtime (RDS Proxy) |
| `RNDC_QUEUE_URL` | Cola de radicaciones (las Lambdas de terceros, vehículos, remesas, manifiestos y viajes necesitan `sqs:SendMessage`) |
| `RNDC_AMBIENTE` | `pruebas` (por defecto) o `produccion` |
| `DB_SCHEDULER_SECRET_ARN` | Solo worker: credencial de `poseidon_scheduler` |
| `RNDC_MAX_INTENTOS`, `RNDC_LEASE_SEGUNDOS`, `RNDC_ESPERA_BASE_SEGUNDOS`, `RNDC_MARGEN_REPUBLICAR_SEGUNDOS` | Solo worker, opcionales (5, 300, 30, 900) |
| `RNDC_HOSTS_JSON` | Hosts del RNDC por ambiente |
| `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID` | Validación de tokens (claims `sub` y `custom:tenant_id`; no modificables por el usuario) |

No definir `RNDC_PERMITIR_REF_LOCAL` ni `POSEIDON_DEV` en la nube. Las contraseñas nunca van en variables planas.

## Secretos
- Credenciales RNDC por tenant y ambiente: `poseidon/rndc/<tenantId>/<pruebas|produccion>`, con `{"username":"...","password":"..."}`. Lectura solo para el worker.
- Credenciales de `poseidon_app` y de `poseidon_scheduler`.

## Red
- Cola SQS estándar con DLQ (`maxReceiveCount` ≈ 5) y alarma sobre la DLQ.
- Salida al puerto 8080 de los hosts del RNDC (pruebas solo desde IP colombiana; producción permite EE. UU.).

## Estado
Probado contra PostgreSQL 16 y un RNDC simulado. Ningún envío de remesa o manifiesto ha sido aceptado aún por el RNDC de pruebas.
Antes de usar esta versión aplicar todas las migraciones, incluida `motivo-suspension`.
