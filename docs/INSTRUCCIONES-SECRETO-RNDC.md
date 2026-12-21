# Cómo crear el secreto de credenciales del RNDC (ambiente pruebas)

Cuenta AWS `650251704076`, región **us-east-1**. Lo debe crear alguien con permisos de Secrets Manager
(`secretsmanager:CreateSecret`, `TagResource`, `DescribeSecret`).

## Resumen para Jose
1. Fernando te entrega por un canal seguro (no por chat grupal ni correo abierto) el **usuario** y la **contraseña** del RNDC de pruebas.
2. Creas el secreto en AWS con las características de abajo (consola o CLI).
3. Verificas que quedó bien (sección "Verificación").
4. Le devuelves a Fernando el **ARN completo** del secreto. **No** le devuelvas la contraseña.

Quién ejecuta qué: el usuario de despliegue de Fernando (`deploysAteneaPOS`) **no** tiene permiso para crear ni leer secretos
(`AccessDenied` en `CreateSecret`), por eso lo crea Jose con una cuenta que sí lo tenga. Las credenciales no se guardan en
archivos, en el repositorio ni en la base de datos: solo dentro de este secreto.

## Datos del secreto
| Campo | Valor |
|---|---|
| Tipo | **Other type of secret** (genérico, pares clave/valor; NO "Credentials for RDS") |
| Nombre | `poseidon/rndc/41041cff-754f-4a30-bfd7-d3cff4f6c87e/pruebas` (exacto, sin espacios ni barra final) |
| Contenido | `{"username":"USUARIO_RNDC","password":"CLAVE_RNDC"}` |
| Cifrado | Llave por defecto **`aws/secretsmanager`** (no crear ni elegir una llave KMS propia) |
| Rotación | Desactivada |
| Replicación | Ninguna |
| Política de recursos | Ninguna (el acceso lo da el rol de la lambda) |
| Etiquetas | Opcionales: `proyecto=poseidon`, `ambiente=pruebas` |

## Reglas
- El nombre debe ser **exactamente** ese: el código solo acepta `poseidon/rndc/<tenantId>/<ambiente>`; con otro nombre rechaza el secreto.
- `username` y `password` solo con caracteres **Latin-1** (sin emojis ni caracteres fuera de ese rango).
- Es solo para **pruebas**. No crear el secreto de producción ni dar acceso a él.
- No compartir ni pegar la clave en chats, tickets o correos.

## Opción A: consola
Secrets Manager → Store a new secret → *Other type of secret* → pestaña *Plaintext* → pegar el JSON → Encryption key
`aws/secretsmanager` → Secret name (el de arriba) → Next → rotación desactivada → Store.

## Opción B: CLI (la clave no queda en el historial)
```bash
export RNDC_USER='usuario'   # y luego:
read -s RNDC_PASS; export RNDC_PASS
aws secretsmanager create-secret --region us-east-1 \
  --name poseidon/rndc/41041cff-754f-4a30-bfd7-d3cff4f6c87e/pruebas \
  --secret-string "$(python3 -c 'import json,os;print(json.dumps({"username":os.environ["RNDC_USER"],"password":os.environ["RNDC_PASS"]}))')" \
  --query ARN --output text
unset RNDC_PASS
```

## Verificación (sin mostrar la clave)
```bash
# Debe existir, con la llave por defecto y sin rotación:
aws secretsmanager describe-secret --region us-east-1 \
  --secret-id poseidon/rndc/41041cff-754f-4a30-bfd7-d3cff4f6c87e/pruebas \
  --query '{Nombre:Name,ARN:ARN,Llave:KmsKeyId,Rotacion:RotationEnabled}' --output json
# Debe imprimir: ["password","username"]  (solo los nombres de las claves, no los valores)
aws secretsmanager get-secret-value --region us-east-1 \
  --secret-id poseidon/rndc/41041cff-754f-4a30-bfd7-d3cff4f6c87e/pruebas \
  --query SecretString --output text | python3 -c 'import sys,json;print(sorted(json.load(sys.stdin)))'
```
`Llave` debe salir vacío (null) porque usa la llave por defecto `aws/secretsmanager`.

## Qué devolver
1. El **ARN completo** que imprime (termina con un sufijo aleatorio de 6 caracteres, ej. `...pruebas-AbCdEf`).
2. El **usuario** del RNDC (no es secreto).

Con eso se actualiza el parámetro `RndcTenantSecretArn` del worker y se inserta la fila de `tenant_rndc_config`.
