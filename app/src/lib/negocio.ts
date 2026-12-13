import type { EstadoCliente, EstadoFactura, Factura, Linea } from "@/data/types"

// useGrouping "always": en es-ES, por defecto, 4 cifras salen sin punto de miles (1754,50).
export const dinero = (n: number, divisa = "EUR") =>
  new Intl.NumberFormat("es-ES", { style: "currency", currency: divisa, useGrouping: "always" } as Intl.NumberFormatOptions).format(n)

export const fecha = (iso: string | null) =>
  iso ? new Date(iso + "T00:00:00").toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" }) : "—"

export const redondear = (n: number) => Math.round(n * 100) / 100
export const base = (l: Linea[]) => redondear(l.reduce((s, x) => s + x.cantidad * x.precio, 0))
export const impuestos = (l: Linea[]) => redondear(l.reduce((s, x) => s + (x.cantidad * x.precio * x.iva) / 100, 0))
export const total = (f: Pick<Factura, "lineas">) => redondear(base(f.lineas) + impuestos(f.lineas))
export const pendiente = (f: Factura) => (!f.numero || ["PAGADA", "ANULADA", "INCOBRABLE", "RECTIFICADA"].includes(f.estado) ? 0 : redondear(total(f) - f.cobrado))

export const sumarDias = (iso: string, dias: number) => {
  const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + dias)
  return d.toISOString().slice(0, 10)
}
export const diasEntre = (a: string, b: string) =>
  Math.round((new Date(b + "T00:00:00").getTime() - new Date(a + "T00:00:00").getTime()) / 86400000)

type Tono = "neutro" | "acento" | "bien" | "aviso" | "mal"
export const ESTADO_FACTURA: Record<EstadoFactura, { texto: string; tono: Tono }> = {
  BORRADOR: { texto: "Borrador", tono: "neutro" },
  PENDIENTE_APROBACION: { texto: "En aprobación", tono: "aviso" },
  LISTA_PARA_EMITIR: { texto: "Lista para emitir", tono: "acento" },
  EMITIDA: { texto: "Emitida", tono: "acento" },
  VENCIDA: { texto: "Vencida", tono: "mal" },
  PAGADA: { texto: "Pagada", tono: "bien" },
  ANULADA: { texto: "Anulada", tono: "neutro" },
  RECTIFICADA: { texto: "Rectificada", tono: "neutro" },
  INCOBRABLE: { texto: "Incobrable", tono: "mal" },
}
export const ESTADO_CLIENTE: Record<EstadoCliente, { texto: string; tono: Tono }> = {
  PENDIENTE_VALIDACION: { texto: "Por validar", tono: "aviso" },
  ACTIVO: { texto: "Activo", tono: "bien" },
  BAJA_SOLICITADA: { texto: "Baja solicitada", tono: "aviso" },
  INACTIVO: { texto: "Inactivo", tono: "neutro" },
  BLOQUEADO: { texto: "Bloqueado", tono: "mal" },
}
export const ESTADO_ENTREGA = { PENDIENTE: "Pendiente de envío", ENTREGADA: "Entregada", PARCIAL: "Entregada en parte", FALLIDA: "No entregada" } as const

/** Fases de la línea de vida de una factura y en cuál está. */
export const FASES = ["Borrador", "Aprobación", "Emitida", "Entregada", "Cobrada"] as const
export function faseDe(f: Factura): { indice: number; problema: boolean; cerrada: boolean } {
  const cerrada = ["ANULADA", "RECTIFICADA", "INCOBRABLE"].includes(f.estado)
  if (f.estado === "BORRADOR") return { indice: 0, problema: false, cerrada }
  if (f.estado === "PENDIENTE_APROBACION" || f.estado === "LISTA_PARA_EMITIR") return { indice: 1, problema: false, cerrada }
  if (f.estado === "PAGADA") return { indice: 4, problema: false, cerrada }
  const entregada = f.entrega === "ENTREGADA"
  return { indice: entregada ? 3 : 2, problema: f.estado === "VENCIDA" || f.entrega === "PARCIAL" || f.entrega === "FALLIDA" || cerrada, cerrada }
}

/** CSV con separador ';' (Excel en español) y BOM para que abra bien los acentos. */
export function descargarCSV(nombre: string, filas: (string | number)[][]) {
  const esc = (v: string | number) => `"${String(v).replaceAll('"', '""')}"`
  const csv = "﻿" + filas.map((f) => f.map(esc).join(";")).join("\r\n")
  const a = document.createElement("a")
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }))
  a.download = nombre
  a.click()
  URL.revokeObjectURL(a.href)
}
