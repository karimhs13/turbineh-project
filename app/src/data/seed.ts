// Datos ficticios del prototipo. Estados según el modelo de la Entrega 2 (FR-50 factura, D1 entrega).
import type { Datos } from "./types"

const cli = (
  id: string, nombre: string, cif: string, sector: string, pais: string, provincia: string,
  responsable: string, extra: Partial<Datos["clientes"][number]> = {}
): Datos["clientes"][number] => ({
  id, nombre, cif, sector, pais, provincia, responsable,
  estado: "ACTIVO", etiquetas: [], favorito: false, divisa: "EUR", plazo: 30,
  razonSocial: nombre, direccion: `Dirección de ${nombre}`, importeHabitual: 800,
  suscripcion: null, creado: "2025-01-10", ...extra,
})

// Historial de enero de 2025 a octubre de 2026 para que el dashboard tenga 12 meses y comparación con el año anterior.
// Cada cliente tarda de media distinto en pagar (días medios de cobro); algunas vencidas para que la antigüedad de la deuda tenga tramos.
type F = Datos["facturas"][number]
const HIST: [string, number, number][] = [["c1", 980, 12], ["c2", 540, 19], ["c3", 1750, 46], ["c5", 3200, 27], ["c6", 760, 34]]
const NO_COBRADAS = new Set(["c3-2026-09", "c3-2026-10", "c6-2026-09", "c5-2026-10"])
const MESES = Array.from({ length: 22 }, (_, i) => { const d = new Date(Date.UTC(2025, i, 1)); return [d.getUTCFullYear(), d.getUTCMonth() + 1] as const })
const cont: Record<number, number> = { 2025: 1, 2026: 1 }
const historial: F[] = MESES.flatMap(([anio, mes]) =>
  HIST.map(([c, base, dias], k) => {
    const mm = String(mes).padStart(2, "0")
    const pendienteF = NO_COBRADAS.has(`${c}-${anio}-${mm}`)
    const precio = Math.round(base * (anio === 2025 ? 0.9 : 1)) // en 2025 las cuotas eran un 10 % más bajas
    const venc = new Date(Date.UTC(anio, mes, 1)).toISOString().slice(0, 10)
    const retraso = dias + ((mes * 7 + k * 5) % 11) - 5
    return {
      id: `h-${c}-${anio}-${mm}`, numero: `F-${anio}-${String(cont[anio]++).padStart(4, "0")}`, cliente: c,
      estado: pendienteF ? "VENCIDA" : "PAGADA", entrega: "ENTREGADA", emision: `${anio}-${mm}-01`, vencimiento: venc,
      lineas: [{ concepto: `Cuota de ${new Date(Date.UTC(anio, mes - 1, 15)).toLocaleDateString("es-ES", { month: "long", timeZone: "UTC" })}`, cantidad: 1, precio, iva: 21 }],
      cobrado: pendienteF ? 0 : Math.round(precio * 121) / 100, creadaPor: "ana",
      pagadaEl: pendienteF ? undefined : new Date(Date.UTC(anio, mes - 1, 1 + retraso)).toISOString().slice(0, 10),
    } satisfies F
  }),
)

export const SEED: Datos = {
  config: { umbralAprobacion: 3000, hoy: "2026-12-10", siguienteNumero: 143, plazoPago: 30, recordatorios: "Día de emisión · 3 días antes · 1 día antes · cada 2 días tras vencer" },
  emisor: { razonSocial: "TurbineH S.L.", cif: "B26999999", direccion: "Calle Mayor 1, 26001 Logroño" },
  usuarios: [
    { id: "ana", nombre: "Ana Ruiz", email: "ana@turbineh.com", rol: "Responsable", activo: true, pausarRecordatorios: true },
    { id: "pablo", nombre: "Pablo Serrano", email: "pablo@turbineh.com", rol: "Administrador", activo: true },
    { id: "lucia", nombre: "Lucía Herrero", email: "lucia@turbineh.com", rol: "Administrador", activo: true },
    { id: "sara", nombre: "Sara Ibarra", email: "sara@turbineh.com", rol: "Superadministrador", activo: true },
    { id: "mario", nombre: "Mario Gil", email: "mario@turbineh.com", rol: "Responsable", activo: false },
  ],
  presupuestos: [
    { id: "pr1", cliente: "c1", fecha: "2026-11-20", estado: "ACEPTADO", evidencia: "aceptacion_arnedo.pdf", lineas: [{ concepto: "Instalación de sensores", cantidad: 6, precio: 240, iva: 21 }] },
    { id: "pr2", cliente: "c2", fecha: "2026-12-02", estado: "PENDIENTE", lineas: [{ concepto: "Ampliación del soporte a sábados", cantidad: 1, precio: 600, iva: 21 }] },
    { id: "pr3", cliente: "c4", fecha: "2026-10-15", estado: "RECHAZADO", evidencia: "correo_oria.pdf", lineas: [{ concepto: "Migración de servidores", cantidad: 1, precio: 2100, iva: 21 }] },
  ],
  conceptos: [
    { id: "k1", descripcion: "Mantenimiento mensual", precio: 980, iva: 21, activo: true },
    { id: "k2", descripcion: "Hora de soporte", precio: 55, iva: 21, activo: true },
    { id: "k3", descripcion: "Desplazamiento técnico", precio: 120, iva: 21, activo: true },
    { id: "k4", descripcion: "Auditoría anual (antigua)", precio: 1500, iva: 21, activo: false },
  ],
  categorias: [
    { id: "g1", nombre: "Cuotas", activa: true }, { id: "g2", nombre: "Proyectos", activa: true }, { id: "g3", nombre: "Formación", activa: false },
  ],
  tramos: [
    { id: "A", nombre: "A", desde: 0, hasta: 100000, cuota: 350 },
    { id: "B", nombre: "B", desde: 100000, hasta: 500000, cuota: 540 },
    { id: "C", nombre: "C", desde: 500000, hasta: null, cuota: 980 },
  ],
  revisiones: [
    { id: "rv1", cliente: "c2", estado: "PENDIENTE" },
    { id: "rv2", cliente: "c4", estado: "PENDIENTE" },
  ],
  objetivos: [
    { id: "o1", tipo: "FACTURACION", periodo: "MENSUAL", importe: 12000, historial: [{ fecha: "2026-09-01", usuario: "pablo", importe: 10000 }] },
    { id: "o2", tipo: "COBRO", periodo: "MENSUAL", importe: 10000, historial: [] },
  ],
  periodos: [
    { id: "2026-12", nombre: "Diciembre 2026", estado: "ABIERTO" },
    { id: "2026-11", nombre: "Noviembre 2026", estado: "CERRADO", cerradoPor: "pablo" },
    { id: "2026-10", nombre: "Octubre 2026", estado: "CERRADO", cerradoPor: "pablo" },
  ],
  auditoria: [
    { id: "au1", fecha: "2026-12-03 09:12", usuario: "sistema", accion: "Conciliación automática", entidad: "Factura F-2026-0139", motivo: "Referencia y importe coinciden", antes: "Emitida", despues: "Pagada" },
    { id: "au2", fecha: "2026-12-01 10:30", usuario: "pablo", accion: "Cierre de periodo", entidad: "Noviembre 2026", motivo: "Cierre mensual", antes: "Abierto", despues: "Cerrado" },
    { id: "au3", fecha: "2026-11-12 16:05", usuario: "mario", accion: "Exportación CSV", entidad: "Clientes", motivo: "—" },
  ],
  plantillas: [
    { id: "t1", nombre: "Envío de factura", idioma: "Español", asunto: "Factura {{factura.numero}} de TurbineH", texto: "Hola {{contacto.nombre}}, adjuntamos la factura {{factura.numero}} por {{factura.total}}.", activa: 1, versiones: [{ version: 1, fecha: "2026-01-10", asunto: "Factura {{factura.numero}} de TurbineH", texto: "Hola {{contacto.nombre}}, adjuntamos la factura {{factura.numero}} por {{factura.total}}." }] },
    { id: "t2", nombre: "Recordatorio: 3 días antes", idioma: "Español", asunto: "Su factura {{factura.numero}} vence el {{factura.vencimiento}}", texto: "Hola {{contacto.nombre}}, le recordamos que la factura {{factura.numero}} por {{factura.total}} vence el {{factura.vencimiento}}.", activa: 2, versiones: [
      { version: 1, fecha: "2026-01-10", asunto: "Recordatorio de pago", texto: "Hola, la factura {{factura.numero}} vence pronto." },
      { version: 2, fecha: "2026-06-02", asunto: "Su factura {{factura.numero}} vence el {{factura.vencimiento}}", texto: "Hola {{contacto.nombre}}, le recordamos que la factura {{factura.numero}} por {{factura.total}} vence el {{factura.vencimiento}}." }] },
  ],
  copias: [
    { id: "cp1", fecha: "2026-12-10", estado: "VERIFICADA" }, { id: "cp2", fecha: "2026-12-09", estado: "DANADA" }, { id: "cp3", fecha: "2026-12-08", estado: "VERIFICADA" },
  ],
  ejecuciones: [
    { id: "e1", fecha: "2026-12-10", tarea: "Recordatorios", resultado: "CORRECTA", motivo: "" },
    { id: "e2", fecha: "2026-12-01", tarea: "Generación mensual", resultado: "CON_ERRORES", motivo: "Bodegas Lazcano sin dirección fiscal: enviada a incidencias" },
    { id: "e3", fecha: "2026-12-10", tarea: "Limpieza de temporales", resultado: "CORRECTA", motivo: "" },
  ],
  reglas: [
    { id: "r1", condicion: "Importe distinto de la media del cliente", parametro: "± 40 %", activa: true },
    { id: "r2", condicion: "Factura vencida sin gestión", parametro: "7 días", activa: false },
  ],
  festivos: ["2026-12-08", "2026-12-25", "2027-01-01", "2027-01-06"],
  paquetes: [{ id: "pk1", periodo: "Noviembre 2026", version: 1, fecha: "2026-12-02" }],
  clientes: [
    cli("c1", "Talleres Arnedo S.L.", "B26000001", "Mantenimiento industrial", "España", "La Rioja", "ana", {
      etiquetas: ["Prioritario"], favorito: true, importeHabitual: 1180,
      direccion: "Polígono El Sequero, nave 14, 26150 Agoncillo",
      suscripcion: { plan: "Mantenimiento mensual", cuota: 980, estado: "ACTIVA", desde: "2025-03-01" },
    }),
    cli("c2", "Clínica Valdemar", "B26000002", "Salud", "España", "La Rioja", "ana", {
      razonSocial: "Clínica Valdemar S.L.P.", importeHabitual: 640, plazo: 15,
      suscripcion: { plan: "Soporte básico", cuota: 540, estado: "ACTIVA", desde: "2024-11-01" },
    }),
    cli("c3", "Bodegas Lazcano", "A26000003", "Alimentación y bebidas", "España", "Álava", "ana", {
      etiquetas: ["Pago lento"], direccion: "", importeHabitual: 2100,
      suscripcion: { plan: "Mantenimiento mensual", cuota: 1750, estado: "ACTIVA", desde: "2023-06-01" },
    }),
    cli("c4", "Estudio Oria Arquitectos", "B26000004", "Servicios profesionales", "España", "Navarra", "ana", {
      importeHabitual: 420,
      suscripcion: { plan: "Soporte básico", cuota: 350, estado: "PAUSADA", desde: "2025-09-01" },
    }),
    cli("c5", "Transportes Ebro Norte", "B26000005", "Logística", "España", "Zaragoza", "pablo", {
      importeHabitual: 3600,
      suscripcion: { plan: "Flota completa", cuota: 3200, estado: "ACTIVA", desde: "2024-01-01" },
    }),
    cli("c6", "Hotel Murrieta", "B26000006", "Hostelería", "España", "La Rioja", "pablo", {
      estado: "BAJA_SOLICITADA", importeHabitual: 890,
    }),
    cli("c7", "Vignobles Duval SARL", "FR40123456789", "Alimentación y bebidas", "Francia", "Gironde", "ana", {
      importeHabitual: 1500, plazo: 45, creado: "2026-11-28",
    }),
    cli("c8", "Logística Douro Lda.", "PT501234567", "Logística", "Portugal", "Porto", "pablo", {
      importeHabitual: 2200, estado: "PENDIENTE_VALIDACION", creado: "2026-12-05",
    }),
    cli("c9", "Clínica Dental Sorne", "B31000009", "Salud", "España", "Navarra", "pablo", {
      estado: "BLOQUEADO", importeHabitual: 300,
    }),
  ],
  contactos: [
    { id: "p1", cliente: "c1", nombre: "Luis Arnedo", rol: "Facturación", email: "luis@talleresarnedo.example", telefono: "600 100 101" },
    { id: "p2", cliente: "c1", nombre: "Elena Marín", rol: "Facturación", email: "administracion@talleresarnedo.example", telefono: "600 100 102" },
    { id: "p3", cliente: "c1", nombre: "Jorge Arnedo", rol: "Gerencia", email: "jorge@talleresarnedo.example", telefono: "600 100 103" },
    { id: "p4", cliente: "c2", nombre: "Irene Valdemar", rol: "Facturación", email: "irene@clinicavaldemar.example", telefono: "600 200 201" },
    { id: "p5", cliente: "c3", nombre: "Íñigo Lazcano", rol: "Facturación", email: "contabilidad@bodegaslazcano.example", telefono: "600 300 301" },
    { id: "p6", cliente: "c4", nombre: "Nerea Oria", rol: "Facturación", email: "nerea@oria.example", telefono: "600 400 401" },
    { id: "p7", cliente: "c5", nombre: "Raúl Pascual", rol: "Facturación", email: "facturas@ebronorte.example", telefono: "600 500 501" },
    { id: "p8", cliente: "c6", nombre: "Sara Murrieta", rol: "Facturación", email: "sara@hotelmurrieta.example", telefono: "600 600 601" },
    { id: "p9", cliente: "c7", nombre: "Claire Duval", rol: "Facturation", email: "compta@duval.example", telefono: "+33 5 56 00 00 00" },
  ],
  facturas: [
    { id: "f1", numero: "F-2026-0141", cliente: "c1", estado: "EMITIDA", entrega: "PARCIAL", emision: "2026-12-01", vencimiento: "2026-12-31", lineas: [{ concepto: "Mantenimiento mensual de diciembre", cantidad: 1, precio: 980, iva: 21 }], cobrado: 0, creadaPor: "ana", envios: [{ fecha: "2026-12-01", destino: "luis@talleresarnedo.example", tipo: "Envío", resultado: "Rebotado" }, { fecha: "2026-12-01", destino: "administracion@talleresarnedo.example", tipo: "Envío", resultado: "Entregado" }], recordatorios: { estado: "SEGUIMIENTO_PAUSADO", motivo: "Fallo de entrega", revision: "2026-12-15" } },
    { id: "f2", numero: "F-2026-0138", cliente: "c2", estado: "VENCIDA", entrega: "ENTREGADA", emision: "2026-11-01", vencimiento: "2026-12-01", lineas: [{ concepto: "Soporte básico de noviembre", cantidad: 1, precio: 540, iva: 21 }], cobrado: 0, creadaPor: "ana" },
    { id: "f3", numero: "F-2026-0142", cliente: "c2", estado: "EMITIDA", entrega: "ENTREGADA", emision: "2026-12-01", vencimiento: "2026-12-15", lineas: [{ concepto: "Soporte básico de diciembre", cantidad: 1, precio: 540, iva: 21 }], cobrado: 0, creadaPor: "ana" },
    { id: "f4", numero: "F-2026-0139", cliente: "c4", estado: "PAGADA", entrega: "ENTREGADA", emision: "2026-11-01", vencimiento: "2026-12-01", lineas: [{ concepto: "Soporte básico de noviembre", cantidad: 1, precio: 350, iva: 21 }], cobrado: 423.5, creadaPor: "ana" },
    { id: "f5", numero: null, cliente: "c1", estado: "PENDIENTE_APROBACION", entrega: null, emision: null, vencimiento: null, lineas: [{ concepto: "Revisión anual de compresores", cantidad: 4, precio: 820, iva: 21 }, { concepto: "Desplazamiento técnico", cantidad: 1, precio: 120, iva: 21 }], cobrado: 0, creadaPor: "ana" },
    { id: "f6", numero: null, cliente: "c3", estado: "BORRADOR", entrega: null, emision: null, vencimiento: null, lineas: [{ concepto: "Ajuste de líneas de embotellado", cantidad: 1, precio: 1450, iva: 21 }], cobrado: 0, creadaPor: "ana" },
    { id: "f7", numero: "F-2026-0140", cliente: "c5", estado: "EMITIDA", entrega: "ENTREGADA", emision: "2026-12-01", vencimiento: "2026-12-31", lineas: [{ concepto: "Flota completa, diciembre", cantidad: 1, precio: 3200, iva: 21 }], cobrado: 0, creadaPor: "pablo" },
    { id: "f8", numero: "F-2026-0137", cliente: "c6", estado: "EMITIDA", entrega: "ENTREGADA", emision: "2026-11-15", vencimiento: "2026-12-15", lineas: [{ concepto: "Soporte básico, segunda quincena", cantidad: 1, precio: 760, iva: 21 }], cobrado: 0, creadaPor: "pablo" },
    { id: "f9", numero: "F-2026-0120", cliente: "c3", estado: "INCOBRABLE", entrega: "ENTREGADA", emision: "2026-06-01", vencimiento: "2026-07-01", lineas: [{ concepto: "Mantenimiento de junio", cantidad: 1, precio: 1750, iva: 21 }], cobrado: 0, creadaPor: "ana" },
    ...historial,
    { id: "f10", numero: "F-2026-0131", cliente: "c7", estado: "PAGADA", entrega: "ENTREGADA", emision: "2026-10-01", vencimiento: "2026-11-15", lineas: [{ concepto: "Audit annuel", cantidad: 1, precio: 1500, iva: 0 }], cobrado: 1500, creadaPor: "ana" },
  ],
  cobros: [
    { id: "m1", fecha: "2026-12-09", importe: 653.4, referencia: "TRANSF 0918 VALDEMAR", ordenante: "Clínica Valdemar S.L.P.", estado: "CON_DISCREPANCIA", motivo: "Dos facturas del mismo cliente encajan con el importe", candidatas: ["f2", "f3"], factura: null },
    { id: "m2", fecha: "2026-12-10", importe: 3500, referencia: "", ordenante: "Transportes Ebro Norte S.L.", estado: "CON_DISCREPANCIA", motivo: "Sin referencia y el importe no coincide", candidatas: ["f7"], factura: null },
    { id: "m3", fecha: "2026-12-03", importe: 423.5, referencia: "F-2026-0139", ordenante: "Oria Arquitectura S.L.", estado: "CONCILIADO", motivo: "", candidatas: ["f4"], factura: "f4" },
  ],
  aprobaciones: [
    { id: "a1", factura: "f5", solicitante: "ana", fecha: "2026-12-09", motivo: "El total supera el umbral configurado", estado: "PENDIENTE" },
  ],
  incidencias: [
    { id: "i1", tipo: "Fallo de entrega", cliente: "c1", factura: "f1", prioridad: "ALTA", estado: "ABIERTA", fecha: "2026-12-01", descripcion: "El correo de Luis Arnedo rebotó (el buzón no existe). Los recordatorios de esta factura están en pausa." },
    { id: "i2", tipo: "Revisión", cliente: "c3", factura: null, prioridad: "MEDIA", estado: "ABIERTA", fecha: "2026-10-02", descripcion: "Falta la dirección fiscal nueva tras el traslado. Sin ella no se pueden emitir facturas." },
  ],
  avisos: [
    { id: "n1", para: "ana", tipo: "ALERTA", titulo: "F-2026-0141 entregada solo en parte", detalle: "El correo de Luis Arnedo rebotó.", enlace: "/incidencias", leido: false, fecha: "2026-12-01" },
    { id: "n2", para: "ana", tipo: "ALERTA", titulo: "Cobro de 653,40 € retenido", detalle: "Dos facturas de Clínica Valdemar encajan con el importe.", enlace: "/cobros", leido: false, fecha: "2026-12-09" },
    { id: "n3", para: "ana", tipo: "INFO", titulo: "F-2026-0139 pagada", detalle: "El cobro se concilió automáticamente.", enlace: "/facturas/f4", leido: false, fecha: "2026-12-03" },
    { id: "n4", para: "pablo", tipo: "ALERTA", titulo: "Cobro de 3.500,00 € sin referencia", detalle: "Necesita revisión manual.", enlace: "/cobros", leido: false, fecha: "2026-12-10" },
    { id: "n5", para: "pablo", tipo: "INFO", titulo: "Nueva solicitud de aprobación", detalle: "Ana Ruiz pide aprobar una factura de Talleres Arnedo.", enlace: "/aprobaciones", leido: false, fecha: "2026-12-09" },
  ],
  historial: [
    { cliente: "c1", fecha: "2026-12-01", texto: "Factura F-2026-0141 emitida" },
    { cliente: "c3", fecha: "2026-10-02", texto: "Dirección fiscal eliminada a la espera de la nueva" },
    { cliente: "c6", fecha: "2026-11-28", texto: "Baja solicitada con fecha efectiva 31/12/2026" },
  ],
  exportaciones: [],
  vistas: [],
}
