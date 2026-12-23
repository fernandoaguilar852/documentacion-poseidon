# Guía de sesión con el cliente: Poseidon paso a paso desde cero

**Para quién es:** quien dirige la sesión guiada (Hidrasoft) con el cliente.
**Duración estimada:** 60 a 75 minutos.
**Ambiente:** **pruebas** del RNDC (rndcpruebas). Nada de lo que se hace aquí toca producción.
**Qué se logra:** crear todo desde la pantalla, en el orden correcto, hasta dejar un viaje con su **remesa radicada** ante el RNDC.

---

## 0. Lo que hay que decirle al cliente desde el inicio (honestidad primero)

Léelo en voz alta antes de empezar:

> «Todo lo que vamos a hacer hoy funciona contra el **ambiente de pruebas** del Ministerio, no contra producción. Los terceros, el vehículo, el conductor y la **remesa** se registran y se radican bien. Al crear el **manifiesto**, el ambiente de pruebas lo rechaza con un mensaje sin código (`Paso3 Expidiendo ProcesoId:4`). Ya lo reprodujimos con la herramienta oficial del Ministerio (wstest) y con el mismo XML da el mismo error, así que **no es del sistema**. Está reportado al soporte del RNDC. Hoy vamos a ver el flujo completo hasta ese punto y cómo se comporta el sistema cuando el RNDC rechaza algo.»

Puntos que conviene dejar claros:

- El error del manifiesto es del ambiente de pruebas: el usuario de pruebas y la copia de datos del RNDC tienen conductores con licencia por defecto que impiden expedir manifiestos.
- Cuando el RNDC rechaza el manifiesto, **la remesa conserva su radicado** y el viaje queda en **Error del RNDC**, con el motivo a la vista y el botón **Reintentar**.
- Este mismo flujo es el que se usará en producción cuando se cambie de ambiente. No hay que reaprender nada.

---

## 1. Antes de empezar

| Tema | Detalle |
|---|---|
| Rol necesario | **admin** o **despachador** (los roles *consulta* y *conductor* solo ven) |
| Acceso | Correo y contraseña. La primera vez pide cambiar la clave temporal |
| Base de datos | Se explica como si estuviera **vacía** (cliente nuevo) |
| Orden obligatorio | Terceros → Sedes → Clientes → Conductores → Vehículos → Viaje |

**¿Por qué ese orden?** Cada pantalla se apoya en la anterior. El cliente, el conductor y el vehículo se eligen de una lista de terceros que ya existen. Si falta uno, no aparece en la lista.

> ⚠️ **Aviso solo para quien presenta (no leer al cliente):** los datos de esta guía **ya existen en el RNDC de pruebas** (se registraron el 21/12/2026). Si los vuelves a crear y sincronizar, el RNDC de pruebas los acepta o los marca como existentes, y eso es normal. **Pero nunca registres por Poseidon un conductor real que ya exista en el RNDC**: en pruebas, reenviarlo **sobrescribe su licencia** con una por defecto. Por eso aquí se usan cédulas ficticias de prueba.

---

## 2. Paso 1 · Ingresar

1. Abre la dirección del sistema.
2. Escribe el **correo** y la **contraseña**. Pulsa **Entrar**.
3. Si es la primera vez, el sistema pide una **contraseña nueva**: escríbela dos veces y pulsa **Cambiar contraseña e ingresar**.
4. Se abre la pantalla **Viajes**, vacía.

**Qué decirle al cliente:** «Aquí vivirán todos los viajes. Ahora está vacía porque el sistema es nuevo.»

---

## 3. Paso 2 · Terceros (en este orden)

Menú **Terceros** → **Nuevo tercero**. Un *tercero* es cualquier persona o empresa: cliente, remitente, destinatario, titular, conductor, propietario.

**Regla de oro:** si es empresa (**N** = NIT), el número se escribe **con el dígito de verificación, sin guion ni puntos**. Toda persona natural y toda empresa necesita **dirección y municipio**.

Crea estos **5 terceros**:

| # | Para qué sirve | Tipo | Número | Nombres / Razón social | 1.er apellido | Teléfono | Dirección | Municipio |
|---|---|---|---|---|---|---|---|---|
| 1 | Cliente | N (NIT) | `9008634791` | VIVA FRESH SAS | — | — | CALLE 11 N 1 03 | Cota |
| 2 | Remitente | N (NIT) | `9011862920` | ALBIVERDE SAS | — | — | CALLE 11 # 2A | Cota |
| 3 | Destinatario | N (NIT) | `9004805691` | JERONIMO MARTINS COLOMBIA SAS | — | — | KM 3 VIA CABILDO SAN DIEGO LT 2 | Girardota |
| 4 | Titular, propietario y tenedor | C (Cédula) | `80664117` | TITULAR | PRUEBA | 3000000001 | CALLE 1 NO. 1-1 | Funza |
| 5 | Persona del conductor | C (Cédula) | `80664640` | CONDUCTOR | PRUEBA | 3000000002 | CALLE 2 NO. 2-2 | Funza |

Son **5 terceros** en total.

Para cada uno:
1. Elige el **Tipo de documento**.
2. Escribe el **Número**.
3. Escribe **Razón social** (empresas) o **Nombres** y **Primer apellido** (personas).
4. Completa **Teléfono**, **Dirección** y **Municipio**.
5. Deja **Régimen simple** apagado.
6. Pulsa **Guardar**.

**Sincronizar con el RNDC:** en la fila de cada tercero hay un icono de nube/flecha: **Sincronizar con el RNDC**. Púlsalo. Pasados unos segundos, la columna de sincronización muestra la **fecha y hora**. Eso significa que el RNDC lo aceptó.

> 💡 Marca **«Solo pendientes de sincronizar»** para ver rápido cuáles faltan.

**Qué decirle al cliente:** «Cada tercero se registra una sola vez y queda guardado. El sistema lo envía solo al RNDC cuando hace falta.»

---

## 4. Paso 3 · Sedes de remitente y destinatario

El RNDC pide que el cargue y el descargue se hagan en una **sede** con código. Es obligatorio para empresas.

1. En **Terceros**, ubica **ALBIVERDE SAS** y pulsa el icono **Sedes**.
2. **Nueva sede**:

| Campo | Remitente: ALBIVERDE SAS | Destinatario: JERONIMO MARTINS COLOMBIA SAS |
|---|---|---|
| Código de sede | `2` | `2` |
| Nombre | Sede Funza | Sede Gachancipa |
| Municipio | **Funza** | **Gachancipá** |
| Dirección | CALLE FUNZA 1 | CALLE GACHANCIPA 1 |
| Latitud / Longitud | (vacío) | (vacío) |

3. Guarda. Pulsa **Sincronizar** si la sede aparece pendiente.

**Por qué importa el municipio de la sede:** el origen y el destino del manifiesto deben coincidir con los municipios de cargue y descargue de sus remesas. Aquí: Funza → Gachancipá.

**Menú Sedes:** lista todas las sedes de la empresa. Sirve para revisar.

---

## 5. Paso 4 · Cliente

Menú **Clientes** → **Nuevo cliente**.

| Campo | Qué escribir |
|---|---|
| Tercero | **VIVA FRESH SAS** (elígelo de la lista; debe existir en Terceros) |
| Plazo de pago (días) | `30` |
| Contacto de facturación | (opcional) |
| Notas | (opcional) |

Pulsa **Guardar**.

**Qué decirle al cliente:** «El cliente es quien paga el flete. Es distinto del remitente y del destinatario, que son quienes entregan y reciben la carga.»

---

## 6. Paso 5 · Conductor

Menú **Conductores** → **Nuevo conductor**.

| Campo | Qué escribir |
|---|---|
| Persona (tercero) | **CONDUCTOR PRUEBA** (cédula 80664640) |
| Número de licencia | `PRUEBA1` |
| Categoría | `C2` (para camión rígido se necesita **C2 o superior**) |
| Vence | `01/01/2030` |

Pulsa **Guardar**.

> ⚠️ **Para quien presenta:** el RNDC de pruebas asigna a **todo conductor registrado por web service** una licencia por defecto (`.`, vencida el 26/03/2024). Es una particularidad del ambiente de pruebas y es parte de por qué el manifiesto no se expide. No lo menciones como falla del cliente.

---

## 7. Paso 6 · Vehículo

Menú **Vehículos** → **Nuevo vehículo**.

| Campo | Qué escribir |
|---|---|
| Placa | `NUX813` |
| Es remolque | Apagado |
| Configuración | CAMION RIGIDO DE 2 EJES |
| Marca | CHEVROLET |
| Línea | CHEVROLET NPR |
| Año de fabricación | `2015` |
| Combustible | DIESEL O ACPM |
| Carrocería | ESTACAS |
| Peso vacío (kg) | `5000` |
| Propietario | TITULAR PRUEBA |
| Tenedor | TITULAR PRUEBA |
| NIT de la aseguradora (SOAT) | `8909034079` |
| Número de póliza SOAT | `11111111` |
| Vence (SOAT) | `30/06/2027` |

Pulsa **Guardar** y luego **Sincronizar con el RNDC** en la fila.

> ⚠️ **Capacidad de carga (para quien presenta):** para esta configuración el RNDC exige la **capacidad en kg** (en este vehículo, `5000`). El servidor ya lo soporta, pero **la pantalla todavía no tiene ese campo**. En esta demostración el dato ya está guardado en el vehículo. Si lo creas de cero, pide a Hidrasoft cargarlo por API antes de sincronizar. Está en la lista de mejoras del front.

> 💡 En el selector **Marca** y **Línea** solo aparecen los primeros 200 valores del catálogo. Si no encuentras tu marca o línea, escríbelo a Hidrasoft; es una mejora pendiente.

---

## 8. Paso 7 · El viaje

Menú **Viajes** → **Nuevo viaje**. Es un asistente de **3 pasos**: *Viaje → Remesas → Manifiesto*. Pulsa **Siguiente** al terminar cada uno.

### 8.1 Paso «Viaje»

| Campo | Qué escribir |
|---|---|
| Cliente | VIVA FRESH SAS |
| Origen | Funza |
| Destino | Gachancipá |
| Vehículo | NUX813 |
| Remolque (opcional) | (vacío) |
| Conductor | CONDUCTOR PRUEBA |
| Peso (kg) | `1000` |
| Valor cobrado al cliente | (vacío en este ejemplo) |

> 💡 El botón **Usar tarifa** busca el valor en el módulo **Tarifas** para esa ruta y cliente. Si no hay una tarifa vigente, avisa **«No hay tarifa vigente para esa ruta»**. No es un error: significa que falta crearla. En este ejemplo dejamos el valor vacío.

### 8.2 Paso «Remesas»

| Campo | Qué escribir |
|---|---|
| Naturaleza | Normal |
| Empaque | General fraccionada (bulto, caja, saco, paca, pieza) |
| Unidad | Kilogramos |
| Código del producto | `000701` |
| Descripción del producto | `PAPA` |
| Cantidad | `1000` |
| Remitente | ALBIVERDE SAS → sede **2 · Sede Funza** |
| Destinatario | JERONIMO MARTINS COLOMBIA SAS → sede **2 · Sede Gachancipa** |
| Cita de cargue | **22/12/2026 08:00** (hora de Colombia) |
| Cita de descargue | **23/12/2026 08:00** (hora de Colombia) |

> ⚠️ **Las fechas deben ser futuras y razonables:** el RNDC acepta la fecha de expedición hasta 30 días hacia adelante y 60 hacia atrás. **Ajusta las fechas del ejemplo a la fecha del día de la sesión** (por ejemplo, cargue mañana y descargue pasado mañana).

Para varias remesas en un mismo viaje usa **Agregar otra remesa**. Hoy basta con una.

### 8.3 Paso «Manifiesto»

| Campo | Qué escribir |
|---|---|
| Fecha de expedición | **22/12/2026** (igual a la fecha de cargue; ajusta a la fecha de la sesión) |
| Titular del manifiesto | TITULAR PRUEBA |
| Flete pactado (COP) | `933.000` |
| Anticipo (COP) | `0` |
| Municipio de pago del saldo | Cota |
| Fecha de pago del saldo | **24/12/2026** (ajusta a la sesión) |
| Responsable del pago del cargue | Remitente |
| Responsable del pago del descargue | Remitente |

**Quién es el titular:** quien figura en el RUNT como **propietario** del vehículo (o tenedor, si es leasing o renting). Por eso aquí el titular es el mismo del vehículo.

Pulsa **Crear viaje**.

---

## 9. Paso 8 · Radicar ante el RNDC

1. Aparece **«Viaje creado»** y se abre el **detalle del viaje** con estado **Borrador**.
2. Pulsa **Radicar**. Aparece **«Radicación en curso»**.
3. **Espera unos segundos.** La pantalla se actualiza sola, sin recargar.

---

## 10. Qué se ve al terminar (resultado de la prueba)

| Documento | Consecutivo | Estado | Radicado |
|---|---|---|---|
| **Remesa** | `TRUCKE6072` | ✅ **Radicado** | **171204451** (21/12/2026, 4:00 p. m.) |
| Manifiesto | `TRUCKE1503` | ❌ Rechazado por el RNDC de pruebas | — |

*(Los consecutivos siguen la numeración de la empresa: prefijo `TRUCKE` + número. Cada empresa tiene el suyo. En tu sesión saldrán números nuevos.)*

**Valores que el sistema calculó solo** (tarjeta **Valores** del detalle):

| Concepto | Valor |
|---|---|
| Flete pactado | $ 933.000 |
| Retención en la fuente (1 %) | $ 9.330 |
| Retención de ICA | $ 0 |
| Anticipo | $ 0 |
| Valor neto | $ 923.670 |
| Saldo | $ 923.670 |

**Qué decirle al cliente en este momento:**

> «La remesa quedó **radicada** ante el Ministerio con el número 171204451. Ese es el resultado que importa del lado de la carga. El manifiesto lo rechazó el ambiente de pruebas con el mensaje sin código que le comenté al inicio. Fíjese que el sistema no se rompe: el viaje queda en **Error del RNDC**, conserva la remesa, muestra el motivo y permite **Reintentar** cuando el Ministerio lo corrija.»

---

## 11. Si el cliente pregunta…

| Pregunta | Respuesta corta |
|---|---|
| ¿Esto afecta mi operación real? | No. Todo va al RNDC de **pruebas**. Producción no se toca hasta que ustedes lo autoricen. |
| ¿Por qué se rechaza el manifiesto? | Es un rechazo sin código del ambiente de pruebas. Lo reprodujimos con la herramienta oficial del Ministerio y da lo mismo. Está en consulta con su soporte. |
| ¿Se pierde la remesa? | No. Queda radicada con su número. |
| ¿Se puede reintentar? | Sí, botón **Reintentar** en el detalle del viaje. |
| ¿Puedo anular o editar un viaje? | Todavía no hay pantalla para eso. Está en la lista de mejoras. |
| ¿Cómo se numeran remesas y manifiestos? | Cada empresa tiene su **prefijo** y un **contador** propio, que empieza donde terminó su numeración real. Se configura al dar de alta la empresa. |
| ¿Qué roles hay? | *admin* y *despachador* operan; *consulta* y *conductor* solo ven. Solo *admin* desactiva registros y edita tarifas y parámetros. |
| ¿Qué falta en pantalla? | Campo de capacidad de carga del vehículo, búsqueda de marcas y líneas con más de 200 valores, lista de colores (el RNDC no publica la tabla), anular y editar viajes. |

---

## 12. Cierre de la sesión (checklist)

- [ ] Se ingresó con usuario y contraseña propios.
- [ ] Se crearon los 5 terceros y quedaron sincronizados.
- [ ] Se crearon las 2 sedes (Funza y Gachancipá).
- [ ] Se creó el cliente VIVA FRESH SAS.
- [ ] Se creó el conductor (categoría C2).
- [ ] Se creó el vehículo NUX813 y quedó sincronizado.
- [ ] Se creó el viaje con 1 remesa y se pulsó **Radicar**.
- [ ] La remesa quedó **Radicada** con su número.
- [ ] Se explicó el error del manifiesto y el uso de **Reintentar**.
- [ ] Se acordó el siguiente paso: respuesta del soporte del RNDC y paso a producción.

---

*Datos tomados de la prueba real del 21/12/2026 contra el RNDC de pruebas. Documento interno de apoyo; no contiene contraseñas ni credenciales.*
