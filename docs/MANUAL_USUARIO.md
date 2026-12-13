# Manual de Usuario — InvoiceH (TurbineH)

Bienvenido a **InvoiceH**, la plataforma web de facturación recurrente/puntual, conciliación de cobros, operativa diaria y gobierno administrativo de **TurbineH**.

- **Aplicación web:** https://invoiceh.damonkeanedkl.workers.dev
- **Entorno local:** `http://localhost:5173` (tras ejecutar `npm run dev`)

> **Nota sobre datos de demostración:** todos los clientes, contactos, importes, envíos de correo/WhatsApp y movimientos bancarios incluidos en el entorno de demostración son **100 % sintéticos** y simulados.

---

## Índice

1. [Acceso, inicio de sesión y recuperación de contraseña](#1-acceso-inicio-de-sesión-y-recuperación-de-contraseña)
2. [Roles y permisos (qué puede hacer cada perfil)](#2-roles-y-permisos-qué-puede-hacer-cada-perfil)
3. [Interfaz principal, navegación y búsqueda rápida (`Ctrl+K`)](#3-interfaz-principal-navegación-y-búsqueda-rápida-ctrlk)
4. [Estado del Sistema (`/`)](#4-estado-del-sistema-)
5. [Trabajo Diario (`/trabajo-diario`)](#5-trabajo-diario-trabajo-diario)
6. [Clientes, Contactos y Delegaciones (`/clientes`)](#6-clientes-contactos-y-delegaciones-clientes)
7. [Suscripciones, Planes Tarifarios y Propuestas (`/suscripciones`)](#7-suscripciones-planes-tarifarios-y-propuestas-suscripciones)
8. [Facturación, Presupuestos, Rectificativas y Catálogo (`/facturacion`)](#8-facturación-presupuestos-rectificativas-y-catálogo-facturacion)
9. [Comunicaciones, Plantillas y Calendario Laboral (`/comunicaciones`)](#9-comunicaciones-plantillas-y-calendario-laboral-comunicaciones)
10. [Automatización Batch y Modo Demo (`/automatizacion`)](#10-automatización-batch-y-modo-demo-automatizacion)
11. [Cobros, Conciliación, Incidencias e Incobrables (`/cobros`)](#11-cobros-conciliación-incidencias-e-incobrables-cobros)
12. [Dashboard Financiero y Objetivos (`/dashboard`)](#12-dashboard-financiero-y-objetivos-dashboard)
13. [Informes y Vistas Guardadas (`/informes`)](#13-informes-y-vistas-guardadas-informes)
14. [Usuarios (`/usuarios`) y Auditoría (`/auditoria`)](#14-usuarios-usuarios-y-auditoría-auditoria)
15. [Configuración y Gobierno (`/configuracion`)](#15-configuración-y-gobierno-configuracion)
16. [Preguntas frecuentes y resolución de avisos habituales](#16-preguntas-frecuentes-y-resolución-de-avisos-habituales)

---

## 1. Acceso, inicio de sesión y recuperación de contraseña

1. Accede a `/login`.
2. Introduce tu **correo corporativo** (debe pertenecer al dominio `@turbineh.com`) y tu contraseña.
3. Pulsa **Iniciar sesión**.

### Cuentas de demostración disponibles

| Rol | Correo electrónico | Contraseña |
|---|---|---|
| **Superadministrador** | `superadmin@turbineh.com` | `TurbineH!2026` |
| **Administrador** | `admin@turbineh.com` | `TurbineH!2026` |
| **Lector** (cartera 1) | `lector@turbineh.com` | `TurbineH!2026` |
| **Lector** (cartera 2) | `lector2@turbineh.com` | `TurbineH!2026` |

### Seguridad de sesión
- **Bloqueo temporal:** tras varios intentos fallidos consecutivos, la cuenta se bloquea temporalmente para evitar accesos no autorizados.
- **Cierre automático por inactividad:** si la sesión permanece inactiva durante el tiempo máximo configurado, deberás iniciar sesión de nuevo.
- **Recuperar contraseña:** pulsa **¿Has olvidado tu contraseña?** en `/login` (`/forgot-password`). En el entorno demo se genera un enlace de recuperación de un solo uso simulado (`/reset-password`) para establecer una nueva contraseña.
- **Cerrar sesión:** utiliza el botón **Cerrar sesión** situado en la esquina superior derecha (o dentro del cajón de menú en móvil).

---

## 2. Roles y permisos (qué puede hacer cada perfil)

InvoiceH aplica una jerarquía de permisos inclusiva: **`Lector` < `Administrador` < `Superadministrador`**. El menú lateral muestra automáticamente solo las secciones autorizadas para tu perfil.

| Sección / Capacidad | Lector | Administrador | Superadministrador |
|---|:---:|:---:|:---:|
| Ver Estado del Sistema, Trabajo Diario, Dashboard e Informes | Solo su cartera y delegaciones activas | Global | Global |
| Consultar clientes, suscripciones, facturas y cobros | Solo su cartera | Global | Global |
| Crear/editar clientes, suscripciones, presupuestos, borradores y emitir facturas | No | Sí | Sí |
| Aprobar solicitudes (sin autoaprobación si supera umbral) | No | Sí | Sí |
| Solicitar anonimización RGPD | Sí (en su cartera) | Sí (global) | Sí (global) |
| Ejecutar/rechazar solicitudes RGPD, cerrar periodos, paquetes gestoría, CSV y facturas `MIGRADA` | No | Sí | Sí |
| Gestionar usuarios y ver Auditoría | No | Consulta / alta básica | Control total |
| Modificar datos fiscales del Emisor y parámetros globales | No | Solo lectura | Sí |
| Reabrir periodos contables cerrados (`RB-08`) | No | No | Sí |
| Copias de seguridad (generar, descargar, verificar dry-run) | No | No | Sí |
| Gestionar claves de API externa (`/api/v1/external/*`) | No | No | Sí |

---

## 3. Interfaz principal, navegación y búsqueda rápida (`Ctrl+K`)

- **Menú lateral izquierdo:** en escritorio permanece fijo; en móvil/tablet se abre desde el botón de menú superior izquierdo y se cierra con clic fuera o `Escape`.
- **Buscador global rápido:** pulsa **`Ctrl+K`** (Windows/Linux) o **`Cmd+K`** (macOS), o el icono de lupa en la cabecera, para buscar al instante entre clientes, contactos, facturas, presupuestos, suscripciones e incidencias. También puedes abrir la vista completa en `/buscar`.
- **Campana de notificaciones:** en la barra superior muestra el contador de notificaciones pendientes y lleva directamente a **Trabajo Diario → Notificaciones** (`/trabajo-diario?tab=notificaciones`).

---

## 4. Estado del Sistema (`/`)

Pantalla inicial de verificación técnica y operativa:
- Muestra el estado en tiempo real de la base de datos (**D1**), el almacenamiento privado de documentos (**R2**) y la versión del esquema.
- Muestra el resumen de las últimas tareas batch automáticas (facturación mensual, recordatorios, mantenimiento diario).
- Muestra la tarjeta real de **Copias de Seguridad** (fecha de la última copia completada, estado y tamaño, con enlace directo a `/configuracion` para `Superadministrador`).

---

## 5. Trabajo Diario (`/trabajo-diario`)

Es el centro operativo para gestionar las prioridades del día en pocos clics:
- **Resumen diario accionable:** vencimientos próximos, facturas impagadas, fallos de entrega de correo/WhatsApp, cobros pendientes de conciliación y revisiones de tarifa.
- **Aprobaciones:** bandeja centralizada para revisar, **aprobar**, **rechazar** o **reasignar** solicitudes (descuentos por encima del umbral, facturas rectificativas, declaración de incobrables).
  - *Regla anti-autoaprobación:* el usuario que creó una solicitud por encima del umbral configurado no puede aprobarla por sí mismo.
  - En acciones reversibles (como pausar recordatorios) se ofrece la opción de **deshacer** de forma auditada.
- **Alertas corporativas:** gestión y evaluación de reglas de alerta (desviación porcentual histórica, vencimiento próximo y fallos operativos).
- **Notificaciones internas:** diferenciadas entre avisos en tiempo real y resumen diario, con marcado individual o masivo como leídas.
- **Comentarios internos:** hilo colaborativo en facturas, clientes e incidencias con soporte de `@menciones` (avisa automáticamente al usuario mencionado) y visibilidad operativa o restringida.

---

## 6. Clientes, Contactos y Delegaciones (`/clientes`)

### Listado y búsqueda (`/clientes`)
- Filtra clientes por texto, estado (`ACTIVO`, `PENDIENTE_VALIDACION`, `BAJA_SOLICITADA`, `INACTIVO`), sector, país, etiquetas operativas, **favoritos** o **recientes**.
- Pulsa **Nuevo cliente** (`/clientes/nuevo`) para dar de alta una empresa (solo `Administrador+`). Los formularios incluyen **autoguardado de borrador** para evitar pérdidas de datos.

### Ficha de cliente (`/clientes/:id`)
- **Datos comerciales y fiscales separados:** soporta identificadores fiscales internacionales, razón social, dirección fiscal, divisa preferente y plazo de pago particular. Si introduces un NIF/ID fiscal ya existente, InvoiceH muestra un **aviso de posible duplicado** sin fusionar fichas automáticamente.
- **Contactos (relación N:M):** una misma persona de contacto puede representar a varias empresas con rol (`FACTURACION`, `ADMINISTRACION`, `COMERCIAL`), idioma (`es`, `en`, `de`…) y consentimiento de WhatsApp independientes por empresa. El sistema impide desactivar el único contacto de facturación activo de un cliente activo.
- **Etiquetas, Centros de Coste y Adjuntos:** añade etiquetas operativas, gestiona centros de coste del cliente y sube documentación privada (PDF/imágenes con validación de formato y tamaño).
- **Control de concurrencia optimista:** si dos personas editan la misma ficha a la vez, la segunda recibe un aviso de conflicto (`409`) sin sobrescribir los cambios ajenos.
- **Solicitar supresión RGPD:** botón disponible en la ficha del cliente para abrir una solicitud documentada de anonimización.

### Delegaciones temporales (`/clientes/delegaciones`)
- Permite ceder temporalmente el acceso a uno o varios clientes de tu cartera a otro usuario (por ejemplo, por vacaciones) indicando fechas de inicio y fin y motivo.
- Al finalizar la fecha indicada, la delegación revierte automáticamente sin intervención manual.

---

## 7. Suscripciones, Planes Tarifarios y Propuestas (`/suscripciones`)

### Planes y Tramos Anuales (`/suscripciones/planes`)
- Consulta los planes tarifarios vigentes y descatalogados (los descatalogados conservan suscripciones existentes pero no admiten nuevas altas).
- El **Superadministrador** puede crear o editar planes y sus **tramos anuales** (escalado de tarifa según volumen anual facturado).

### Suscripciones (`/suscripciones` y `/suscripciones/nueva`)
- Al crear una suscripción puedes elegir plan, tramo, fecha de inicio, divisa y condiciones de pago.
- **Prorrateo automático por días reales:** antes de confirmar, se muestra la vista previa exacta del primer importe prorrateado y su fórmula (incluido el caso de alta el último día del mes).
- **Ciclo de vida desde `/suscripciones/:id`:**
  - **Activar** (soporta fechas de inicio futuras / carencias).
  - **Pausar temporalmente** (con fecha prevista de reactivación y aviso; nunca se reanuda silenciosamente sin confirmación).
  - **Reanudar** o **Cancelar / Baja** (la baja detiene futuras cuotas pero **conserva intacto** cualquier recobro pendiente de facturas ya emitidas).
- **Histórico de tarifas:** registro inmutable de cada cambio de precio aplicado a la suscripción.

### Propuestas de ajuste anual (`/suscripciones/propuestas`)
- Permite revisar, aprobar o rechazar propuestas de cambio de tramo/tarifa cuando un cliente supera o baja de umbral anual.

---

## 8. Facturación, Presupuestos, Rectificativas y Catálogo (`/facturacion`)

### Facturas (`/facturacion`, `/facturacion/nueva`, `/facturacion/:id`)
1. **Crear borrador:** selecciona cliente, divisa (soporta multidivisa con tasa de cambio histórica), categoría, centro de coste y añade líneas (manualmente o desde el catálogo) con cantidad, precio unitario, descuento e impuesto.
2. **Vista previa antes de emitir:** desde la ficha del borrador puedes previsualizar el PDF y comprobar posibles advertencias o bloqueos fiscales (por ejemplo, falta de datos fiscales o periodo contable cerrado).
3. **Aprobación (si aplica):** si el importe o el descuento superan los umbrales configurados, el borrador debe enviarse a `PENDIENTE_APROBACION` antes de poder emitirse.
4. **Emitir factura (irreversible):** requiere confirmación explícita. Al emitir:
   - Se asigna automáticamente el siguiente **número correlativo sin saltos** de la serie activa.
   - Se congelan los datos fiscales del emisor y receptor, la categoría y la tasa de cambio.
   - Se genera y almacena el **PDF legal inmutable** en R2 privado (descargable únicamente mediante enlace autenticado desde la ficha).
   - **Importante:** una factura emitida no puede editarse ni borrarse físicamente.

### Facturas Rectificativas (`/facturacion/rectificativas`)
- Para corregir legalmente una factura emitida, abre la factura original y solicita una **Factura Rectificativa** (`TOTAL` o `PARCIAL`) indicando el motivo legal.
- Tras la aprobación y emisión, se genera el PDF de rectificativa con su propia serie y se recalcula automáticamente el saldo pendiente del cliente.

### Presupuestos (`/facturacion/presupuestos`)
- Crea presupuestos (`/facturacion/presupuestos/nuevo`), regístralos como aceptados o rechazados (con evidencia adjunta) y **conviértelos en una factura puntual** en un clic conservando la trazabilidad.

### Catálogo y Series (`/facturacion/catalogo`)
- Gestiona conceptos reutilizables del catálogo, categorías de facturación, tasas de cambio históricas y series de numeración.

---

## 9. Comunicaciones, Plantillas y Calendario Laboral (`/comunicaciones`)

### Historial y envío de comunicaciones (`/comunicaciones`)
- Desde una factura emitida puedes pulsar **Enviar factura**; el historial completo de envíos e intentos (`PENDIENTE`, `ENTREGADA`, `PARCIAL`, `FALLIDA`) aparece tanto en la factura como en `/comunicaciones`.
- **Protocolo de rebote simulado:** si envías a un correo de prueba con patrón de rebote (p. ej. `*@bounce.test`), el sistema registra el rebote, abre una incidencia automática, pausa los recordatorios y, si el contacto tiene teléfono válido y consentimiento WhatsApp, lanza un aviso complementario simulado por WhatsApp (sin marcar el PDF como entregado).
- **Pausa / reanudación de recordatorios:** puedes pausar o reanudar recordatorios de una factura concreta desde su ficha.

### Plantillas (`/comunicaciones/plantillas`)
- Edita plantillas de Email y WhatsApp por idioma con validación automática de variables (`{{numeroFactura}}`, `{{importeTotal}}`, etc.), vista previa renderizada e historial de versiones.

### Calendario Laboral (`/comunicaciones/calendario`)
- Define festivos y días no laborables. Los envíos programados en festivo o fin de semana se aplazan automáticamente al siguiente día laborable.

---

## 10. Automatización Batch y Modo Demo (`/automatizacion`)

- Muestra el registro histórico de todas las tareas automáticas (`RECURRING_BILLING`, `PAYMENT_REMINDERS`, `DAILY_MAINTENANCE`, `BACKUP`) con su clave de idempotencia, estado y detalle elemento a elemento (`/automatizacion/:id`).
- **Modo Demo Universitaria (`Administrador+`):** permite ejecutar bajo demanda cualquiera de los procesos automáticos eligiendo una **fecha de negocio simulada** (por ejemplo, simular el día 1 de un mes para lanzar la facturación recurrente o simular un fallo a mitad de lote y verificar que al reanudar no se duplican facturas ya procesadas).

---

## 11. Cobros, Conciliación, Incidencias e Incobrables (`/cobros`)

### Registro y simulación de cobros (`/cobros`)
- Consulta todos los eventos de cobro recibidos (transferencia bancaria o pasarela) y su estado (`CONCILIADO`, `PENDIENTE_CONCILIACION`, `DISCREPANCIA`, `REVERTIDO`).
- Incluye un **simulador de cobros** para inyectar pagos de prueba y comprobar los 4 escenarios:
  1. **Coincidencia exacta:** se concilia automáticamente y la factura pasa a `PAGADA`.
  2. **Pago parcial:** imputa el importe recibido, actualiza el saldo pendiente y registra una discrepancia.
  3. **Sobrepago:** registra el exceso como discrepancia para su gestión.
  4. **Referencia ambigua:** retiene el cobro en bandeja manual y enruta la alerta al responsable de la cartera o a administración.

### Conciliación manual y reversión (`/cobros/:id`)
- Desde el detalle de un cobro pendiente puedes imputarlo manualmente a una o varias facturas indicando el importe y motivo.
- Si hubo un error de imputación, puedes **revertir la conciliación** dejando rastro completo en auditoría (siempre que el periodo contable esté abierto).

### Incidencias e Incobrables
- En las pestañas de `/cobros` puedes abrir y resolver **Incidencias de facturación** (con opción de pausar recordatorios mientras está abierta) y tramitar **Expedientes de incobrable** (marcando facturas como `INCOBRABLE`, claramente diferenciadas de `PAGADA`).

---

## 12. Dashboard Financiero y Objetivos (`/dashboard`)

- **KPIs consolidados en moneda base (EUR):** facturación emitida, cobrado, pendiente de cobro, vencido e incobrable, filtrables por **semana**, **mes** o **año**.
- **Navegación *drill-down*:** haz clic en cualquier tarjeta o desglose para saltar directamente al listado filtrado de las facturas o cobros exactos que componen esa cifra.
- **Objetivos financieros:** visualiza el porcentaje de progreso frente a los objetivos definidos; los usuarios `Administrador+` pueden crear o actualizar objetivos manteniendo el historial de cambios.

---

## 13. Informes y Vistas Guardadas (`/informes`)

- Genera informes exportables en **CSV (UTF-8)** o **PDF** de:
  - Facturas
  - Clientes
  - Cobros
  - Suscripciones
  - Resumen financiero
- Todos los informes respetan automáticamente el aislamiento de cartera de tu rol y registran cada exportación en auditoría.
- **Vistas guardadas:** guarda tus combinaciones frecuentes de filtros para reutilizarlas con un clic.

---

## 14. Usuarios (`/usuarios`) y Auditoría (`/auditoria`)

### Usuarios (`/usuarios`)
- Alta de nuevas cuentas corporativas (`@turbineh.com`), asignación de rol (`LECTOR`, `ADMINISTRADOR`, `SUPERADMINISTRADOR`) y desactivación de cuentas sin borrar su historial de acciones.

### Auditoría (`/auditoria`)
- Registro **inmutable (*append-only*)** de todas las operaciones relevantes: inicios de sesión, cambios de clientes, emisiones, descargas de PDFs, conciliaciones, cierres contables, exportaciones y acciones RGPD.
- Permite filtrar por acción, entidad, usuario y rango de fechas en UTC.

---

## 15. Configuración y Gobierno (`/configuracion`)

Disponible para `Administrador` y `Superadministrador` en **6 pestañas**:

1. **Emisor y Parámetros:** consulta (o edita como `Superadministrador`) los datos fiscales de TurbineH, plazo de pago por defecto, umbrales de aprobación/autoaprobación, cadencia de recordatorios, retención de copias de seguridad e informes, y activación de la API externa. Los cambios del emisor aplican solo a futuras emisiones sin alterar facturas ya emitidas.
2. **Periodos Contables y Gestoría:**
   - Crea y **cierra periodos mensuales o trimestrales**. Mientras un periodo esté `CERRADO`, queda bloqueada cualquier emisión, rectificativa, cobro o factura `MIGRADA` con fecha dentro de ese rango.
   - Solo un **Superadministrador** puede **reabrir** un periodo cerrado indicando un motivo detallado (queda registrado en el historial del periodo y en auditoría).
   - Genera **paquetes versionados para gestoría (`v1`, `v2`…)** en formato `.zip` descargable que incluyen `manifest.json` (con hashes SHA-256), `facturas.csv`, `rectificativas.csv`, `cobros.csv` y `resumen_gestoria.pdf`.
3. **Importación CSV y Migración:**
   - **Asistente CSV de clientes:** sube un `.csv` o pega el texto, revisa el mapeo de columnas y la **vista previa fila a fila** (verás qué filas son válidas, cuáles tienen error y cuáles son duplicados), decide si omitir duplicados y confirma la importación. Los errores en filas concretas no impiden importar las filas válidas.
   - **Importar factura histórica (`MIGRADA`):** registra facturas emitidas en sistemas anteriores junto con su PDF original opcional, **sin consumir numeración de serie** ni enviar correos al cliente.
4. **RGPD / Anonimización:**
   - Revisa solicitudes documentadas de supresión de datos personales (por contacto en un cliente, contacto global o cliente completo).
   - Antes de ejecutar, inspecciona el **Análisis de Impacto** (deuda pendiente, vínculos en otras empresas que se preservarán, suscripciones que se detendrán y campos exactos a anonimizar).
   - Confirma y ejecuta (irreversible) o rechaza con motivo. Las facturas legales, PDFs y registros de auditoría se conservan siempre intactos por obligación legal.
5. **Copias de Seguridad *(solo Superadministrador)*:**
   - Lanza copias manuales (`.json.gz` en R2), descárgalas de forma autenticada y ejecuta **Verificar integridad / Dry-run de restauración** para validar el checksum SHA-256 y el conteo de tablas y registros.
6. **API Externa *(solo Superadministrador)*:**
   - Crea claves API con scopes específicos (`debt:read`, `cancellations:write`, `events:write`). El token se muestra **una única vez** al crearlo; guárdalo de inmediato.
   - Revoca claves comprometidas en un clic. Consulta los ejemplos cURL en [`docs/OPERATIONS.md`](./OPERATIONS.md).

---

## 16. Preguntas frecuentes y resolución de avisos habituales

- **«Periodo contable cerrado (`PERIODO_CERRADO`)»:** la fecha contable elegida pertenece a un periodo en estado `CERRADO`. Usa una fecha en un periodo abierto o solicita a un `Superadministrador` la reapertura auditada en **Configuración → Periodos Contables**.
- **«Conflicto de versión (`409 Conflict`)»:** otro usuario guardó cambios en el mismo registro mientras lo editabas. Recarga la ficha para ver los datos más recientes antes de guardar de nuevo.
- **«No puedes aprobar tu propia solicitud»:** la solicitud supera el umbral configurado y requiere validación por un segundo usuario autorizado (regla anti-autoaprobación).
- **«No veo un cliente o una factura»:** si tienes rol `Lector`, solo puedes ver clientes de tu cartera asignada o recibidos mediante una delegación temporal activa.
- **«No puedo editar una factura»:** solo los borradores son editables. Una vez emitida, una factura es legalmente inmutable; para corregirla debes emitir una **Factura Rectificativa**.
