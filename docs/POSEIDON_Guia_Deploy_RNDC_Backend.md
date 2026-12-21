# POSEIDON — Integración RNDC y despliegue del backend

**Hidrasoft S.A.S. | Guía para el desarrollador | 20/12/2026 | Revisión 2**

## 1. Objetivo

Implementar una única versión del backend que seleccione automáticamente el transporte y las credenciales RNDC mediante `RNDC_AMBIENTE=pruebas` o `RNDC_AMBIENTE=produccion`. Una vez implementado y preparado ambos ambientes, el cambio no requiere recompilar ni modificar infraestructura.

La VPS, Nginx, DNS, TLS, NAT y autenticación del proxy ya están configurados. El responsable de infraestructura confirma que `/ws` fue configurado y probado; no se adjuntaron los resultados de ese último POST. No repetir la configuración de infraestructura.

## 2. Contrato de integración disponible

| Parámetro | Valor |
|---|---|
| Región | us-east-1 |
| Worker | poseidon-rndc-worker-prod |
| URL SOAP pruebas | https://rndc-pruebas.poseidonrndc.com/ws |
| Método | POST |
| Puerto proxy | 443 HTTPS |
| Autenticación proxy | HTTP Basic, usuario poseidon-worker |
| Secreto proxy | ARN existente en RNDC_PROXY_SECRET_ARN |
| Diagnóstico | https://rndc-pruebas.poseidonrndc.com/rndc-check (GET + Basic) |
| IP salida AWS autorizada | 100.50.148.32 |
| VPS Bogotá | 138.186.141.169 |

En pruebas, Nginx reenvía el POST a `http://rndcpruebas.mintransporte.gov.co:8080/ws`, conservando cuerpo y encabezados SOAP, retirando Authorization del proxy. La respuesta vuelve al cliente SOAP. No desarrollar otro servicio en la VPS.

En producción, el Worker conecta directamente a los servidores oficiales, sin proxy ni Basic del proxy. Mantener la clasificación de procesos y las rutas SOAP productivas existentes.

**Evidencia previa:** diagnóstico Lambda del 20/12/2026 22:21 UTC: secreto leído, autenticación proxy y servicio RNDC disponibles (HTTP 200, 809 ms); producción remesas/manifiestos 280 ms, otros 284 ms, consultas 282 ms, todos HTTP 200; pruebas directas timeout. Estos GET no prueban autenticación RNDC ni registro de documentos.

**Condición de salida a operación real:** confirmar autorización del intermediario y transporte aprobado por el Ministerio. HTTPS AWS–VPS no cifra el tramo VPS–RNDC HTTP 8080; producción directa también usa HTTP en los destinos observados. No enviar credenciales reales ni datos sensibles hasta resolver y documentar este requisito. Si se requiere cambiar el upstream a TLS oficial, coordinar con infraestructura; no desactivar validación de certificados.

## 3. Variables de entorno

En el Worker, conservar las variables existentes y agregar/verificar:

```dotenv
RNDC_AMBIENTE=pruebas
RNDC_PROXY_SOAP_URL=https://rndc-pruebas.poseidonrndc.com/ws
RNDC_PROXY_SECRET_ARN=<ARN_EXISTENTE_DEL_SECRETO_PROXY>
RNDC_PROXY_CHECK_URL=https://rndc-pruebas.poseidonrndc.com/rndc-check
```

El ARN y la URL de diagnóstico ya fueron validados. `RNDC_PROXY_SOAP_URL` es nueva y requiere implementación en código; no basta con crearla en AWS. La URL de diagnóstico no se utiliza para transacciones. Mantener DB, RDS Proxy, SQS, Cognito y demás variables. No activar `RNDC_PERMITIR_REF_LOCAL` en AWS.

Conservar `RNDC_HOSTS_JSON` si ya está configurada para los destinos oficiales; revisar y retirar cualquier override anterior que intente usar el dominio del proxy como host RNDC. La nueva URL de pruebas es un endpoint completo independiente, no un host al que se le concatena `/soap/IBPMServices`.

## 4. Cambios en código fuente

Localizar el código original (no modificar permanentemente el bundle minificado):

```bash
git grep -n -E 'RNDC_AMBIENTE|RNDC_HOSTS_JSON|AtenderMensajeRNDC|tenant_rndc_config|Host del RNDC no permitido'
```

En el bundle revisado: `tw()` selecciona ambiente, `tE()` lee overrides, `rE()` valida hosts, `iE()` construye URL, `Sk()` implementa cliente SOAP con fetch inyectable, `Pj()` crea cliente por job, `Lj()` configura Worker y `Ld()` lee Secrets Manager. Nombres minificados orientativos; localizar equivalentes en fuente.

### 4.1 Selector estricto

```ts
type Ambiente = 'pruebas' | 'produccion';
function ambienteRndc(): Ambiente {
  const a = process.env.RNDC_AMBIENTE;
  if (a !== 'pruebas' && a !== 'produccion') {
    throw new Error('RNDC_AMBIENTE inválido o ausente');
  }
  return a;
}
```

Usar en productores y consumidores; mantener prohibición de producción local y validación del ambiente del job. Nunca fallback a producción.

### 4.2 Resolver destino y autenticar el transporte

Recomendación: conservar el resolver oficial y su clasificación actual, e inyectar un fetch que sustituya únicamente la URL final en pruebas. Así se evita concatenar la ruta antigua `/soap/IBPMServices` al proxy nuevo `/ws` y no es necesario relajar la validación de hosts oficiales.

| Categoría | Pruebas | Producción (rutas actuales del cliente) |
|---|---|---|
| expedir (tipo 1, procesos 3/4) | proxy /ws | http://rndcws2.mintransporte.gov.co:8080/soap/IBPMServices |
| consultas (tipos 2,3,4,5,6,8,9) | proxy /ws | http://plc.mintransporte.gov.co:8080/soap/IBPMServices |
| general (resto) | proxy /ws | http://rndcws.mintransporte.gov.co:8080/soap/IBPMServices |

Las rutas productivas de la tabla provienen del resolver compilado; los GET de conectividad se realizaron sobre `/ws`, no sobre las operaciones SOAP. Confirmar las rutas operativas con WSDL/configuración oficial y el transporte autorizado antes de uso real. No sustituirlas por `/ws` sin verificar.

Ejemplo TypeScript de adaptación, no parche listo para compilar (ajustar a las firmas reales). El cliente existente debe invocar el fetch con URL y RequestInit; si utiliza Request, adaptar preservando todos sus atributos y cuerpo.

```ts
type Credenciales = { username: string; password: string };
type LeerSecreto = (arn: string) => Promise<Credenciales>;
const proxyPermitido = 'https://rndc-pruebas.poseidonrndc.com/ws';
const produccionPermitida = new Set([
  'http://rndcws2.mintransporte.gov.co:8080/soap/IBPMServices',
  'http://plc.mintransporte.gov.co:8080/soap/IBPMServices',
  'http://rndcws.mintransporte.gov.co:8080/soap/IBPMServices',
]); // sustituir por destinos oficiales aprobados si corresponde

function crearFetchRndc(ambiente: Ambiente, leerSecreto: LeerSecreto): typeof fetch {
  return async (input, init) => {
    if (input instanceof Request) {
      throw new Error('Adaptar Request al contrato del cliente SOAP');
    }
    const original = new URL(String(input));
    const headers = new Headers(init?.headers);
    headers.delete('Authorization');
    if (init?.method?.toUpperCase() !== 'POST') {
      throw new Error('Se requiere POST SOAP');
    }
    let destino = original.href;
    if (ambiente === 'pruebas') {
      const url = process.env.RNDC_PROXY_SOAP_URL;
      if (url !== proxyPermitido) throw new Error('URL proxy inválida');
      const arn = process.env.RNDC_PROXY_SECRET_ARN;
      if (!arn) throw new Error('Falta ARN proxy');
      const {username, password} = await leerSecreto(arn);
      if (!username || !password) throw new Error('Secreto proxy inválido');
      headers.set('Authorization', 'Basic ' +
        Buffer.from(`${username}:${password}`, 'utf8').toString('base64'));
      destino = url;
    } else if (ambiente === 'produccion') {
      if (!produccionPermitida.has(destino)) throw new Error('Destino RNDC no permitido');
    } else {
      throw new Error('Ambiente inválido');
    }
    return fetch(destino, {...init, headers, redirect: 'error'});
  };
}
```

Inyectar `fetch: crearFetchRndc(job.ambiente, leerSecretoExistente)` en la fábrica equivalente a `Pj()`/`Sk()`, después de validar que job, configuración y ambiente global coinciden. Aplicar también a cualquier otro consumidor SOAP directo. Mantener la validación original de destinos; validar destinos efectivos, no solo overrides. El ejemplo no reemplaza los controles existentes ni habilita tráfico real antes de la aprobación del apartado 2.

No modificar XML, namespaces, SOAPAction, Content-Type, serialización ISO-8859-1, parser de respuesta ni lógica de radicación por motivo del proxy. Conservar cuerpo binario, timeout y señal de cancelación. No seguir redirects. No reintentar escrituras ambiguas sin reconciliación. No registrar XML completo, contraseñas, Authorization ni respuestas sensibles.

## 5. Secretos e IAM

Reutilizar lector de Secrets Manager existente. El secreto del proxy ya contiene username/password y su lectura fue validada. No duplicarlo ni incluir valores en código, ZIP o logs. El rol del Worker ya tiene acceso; verificar que los demás consumidores SOAP autorizados tengan `secretsmanager:GetSecretValue` sobre el ARN exacto y KMS decrypt limitado si aplica. Producción no debe leer el secreto proxy.

Preparar credenciales RNDC independientes para pruebas y producción por empresa, con referencias activas en `tenant_rndc_config` (`ambiente`, `secret_ref`, `activo`, tenant/RLS). Mantener validación de pertenencia y ambiente. Las credenciales RNDC se incluyen en el XML según el protocolo existente; Basic Auth es exclusivamente del proxy. No confundirlas.

## 6. Despliegue

1. Crear rama y adaptar código fuente. Ejecutar pruebas unitarias e integración con mocks. Usar scripts reales del repositorio; no se dispone de fuentes completos ni comandos exactos de build.
2. Generar artefactos ZIP con proceso existente. Retirar wrapper de diagnóstico temporal del handler productivo o trasladarlo a diagnóstico dedicado sin exposición pública.
3. Respaldar versión/configuración anterior. Desplegar Worker y productores/consumidores modificados. Conservar VPC, SG, runtime, roles, triggers y variables no relacionadas.
4. Configurar variables del apartado 3 y `RNDC_AMBIENTE=pruebas` en todos los componentes que generan o consumen jobs RNDC. Verificar timeout SOAP, Lambda, visibilidad SQS, leases y reintentos; considerar los 60 s de espera upstream del proxy y presupuesto total.
5. Publicar versión y actualizar aliases según pipeline. Verificar artefacto y configuración efectiva sin exponer secretos.

## 7. Pruebas de aceptación del backend

- [ ] Selector acepta únicamente pruebas/produccion; configuración ausente o inválida falla sin tráfico.
- [ ] Mock pruebas: URL exacta `https://rndc-pruebas.poseidonrndc.com/ws`, POST, Basic desde Secrets Manager, XML y SOAPAction originales.
- [ ] Mock producción: destino directo por categoría, sin Basic y sin lectura del secreto proxy.
- [ ] Rechazo de destinos no permitidos, redirects, secretos ausentes y jobs de otro ambiente/tenant.
- [ ] Validar POST sintético sin credenciales reales ni datos de cliente desde Lambda; verificar respuesta del upstream (un SOAP Fault puede ser esperado para sobre inválido). No confundir HTTP 200 con autenticación RNDC.
- [ ] Tras autorización y transporte aprobado: consulta de solo lectura con credenciales de pruebas y documento conocido; comprobar respuesta funcional.
- [ ] Probar remesas, manifiestos, radicados, errores, timeout, reconciliación y auditoría exclusivamente en pruebas.
- [ ] Validar aislamiento de datos y ausencia de secretos en CloudWatch.
- [ ] Piloto de mínimo 15 días según requisito comunicado por el cliente; aceptación y autorización antes del corte.

## 8. Cambio a producción mediante una variable

Preparar previamente secretos de producción, configuración tenant, permisos y endpoints aprobados. Separar datos, estados y radicados de pruebas y producción.

1. Suspender nuevas radicaciones y republicación; drenar o aislar trabajos de pruebas en SQS/BD/DLQ. No purgar ni modificar ambiente de jobs existentes.
2. Cambiar el único parámetro lógico:

```dotenv
RNDC_AMBIENTE=produccion
```

3. Propagar coordinadamente el valor a todas las Lambdas que consumen el selector (idealmente un parámetro único del pipeline/IaC). Si el Worker fuera el único consumidor, bastaría cambiar su variable; el código actual guarda ambiente en los jobs, por lo que no asumirlo sin revisar productores.
4. Esperar actualización de versiones/aliases y comprobar consistencia. Reactivar flujo de forma controlada. Ejecutar consulta productiva autorizada de solo lectura; habilitar registros después de aceptación.
5. Monitorear CloudWatch, SQS/DLQ y rndc_transaccion. Registrar responsable, versión y hora del corte.

No cambiar URL proxy, secretos, Nginx, DNS, NAT ni código durante el corte normal. No fallback automático. Este selector es global por despliegue; clientes simultáneos en distintos ambientes requieren despliegues/colas aislados o selección por tenant diseñada expresamente.

### Rollback

Detener nuevas operaciones, reconciliar pendientes productivos y preservar radicados reales. Aislar trabajos/datos productivos antes de volver coordinadamente a `RNDC_AMBIENTE=pruebas`. Restaurar versión previa compatible si hay defecto de código. El cambio de variable no revierte transacciones ante el Ministerio.

## 9. Entregables del desarrollador

- [ ] Commit/PR con selector y transporte SOAP adaptados.
- [ ] Pruebas automatizadas y evidencia de integración, sin secretos.
- [ ] Artefactos y versiones desplegadas; inventario de Lambdas que usan RNDC_AMBIENTE.
- [ ] Configuración de ambos ambientes y referencias de secretos verificadas.
- [ ] Evidencia del piloto y procedimiento de corte/rollback.

**Fuera de alcance:** recrear o reconfigurar VPS, Nginx, Route 53, certificados, NAT o firewall. Escalar a infraestructura únicamente si se detecta una incidencia o el Ministerio exige otro transporte. La implementación TypeScript es orientativa basada en el bundle disponible; debe adaptarse y validarse en el repositorio original.
