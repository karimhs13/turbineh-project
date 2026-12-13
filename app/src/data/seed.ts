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

// Historial de junio a octubre para que las gráficas del administrador tengan recorrido.
// Casi todo cobrado a tiempo; algunas vencidas para que la antigüedad de la deuda tenga tramos.
type F = Datos["facturas"][number]
const HIST: [string, number][] = [["c1", 980], ["c2", 540], ["c3", 1750], ["c5", 3200], ["c6", 760]]
const NO_COBRADAS = new Set(["c3-09", "c3-10", "c6-09", "c5-10"])
let n = 60
const historial: F[] = ["06", "07", "08", "09", "10"].flatMap((mes) =>
  HIST.map(([c, precio]) => {
    const pendienteF = NO_COBRADAS.has(`${c}-${mes}`)
    const venc = `2026-${String(Number(mes) + 1).padStart(2, "0")}-01`
    return {
      id: `h-${c}-${mes}`, numero: `F-2026-${String(n++).padStart(4, "0")}`, cliente: c,
      estado: pendienteF ? "VENCIDA" : "PAGADA", entrega: "ENTREGADA", emision: `2026-${mes}-01`, vencimiento: venc,
      lineas: [{ concepto: `Cuota de ${new Date(`2026-${mes}-15`).toLocaleDateString("es-ES", { month: "long" })}`, cantidad: 1, precio, iva: 21 }],
      cobrado: pendienteF ? 0 : Math.round(precio * 121) / 100, creadaPor: "ana",
    } satisfies F
  }),
)

export const SEED: Datos = {
  config: { umbralAprobacion: 3000, hoy: "2026-12-10", siguienteNumero: 143 },
  usuarios: [
    { id: "ana", nombre: "Ana Ruiz", email: "ana@turbineh.com", rol: "Responsable" },
    { id: "pablo", nombre: "Pablo Serrano", email: "pablo@turbineh.com", rol: "Administrador" },
  ],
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
    { id: "f1", numero: "F-2026-0141", cliente: "c1", estado: "EMITIDA", entrega: "PARCIAL", emision: "2026-12-01", vencimiento: "2026-12-31", lineas: [{ concepto: "Mantenimiento mensual de diciembre", cantidad: 1, precio: 980, iva: 21 }], cobrado: 0, creadaPor: "ana" },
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
