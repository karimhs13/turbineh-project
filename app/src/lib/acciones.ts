import type { Datos } from "@/data/types"
import { sumarDias, total } from "./negocio"

/** Emite una factura o, si supera el umbral (FR-49), la manda a aprobación. Devuelve qué ha pasado. */
export function emitirOAprobar(d: Datos, id: string, usuario: string): "emitida" | "aprobacion" {
  const f = d.facturas.find((x) => x.id === id)!
  if (f.estado === "BORRADOR" && total(f) > d.config.umbralAprobacion) {
    f.estado = "PENDIENTE_APROBACION"
    d.aprobaciones.push({ id: "a" + Date.now(), factura: id, solicitante: usuario, fecha: d.config.hoy, motivo: "El total supera el umbral configurado", estado: "PENDIENTE" })
    // RB-07: un administrador no aprueba lo suyo; se avisa al resto de administradores.
    d.usuarios.filter((u) => u.rol !== "Responsable" && u.activo !== false && u.id !== usuario).forEach((u) =>
      d.avisos.push({ id: "n" + Date.now() + u.id, para: u.id, tipo: "INFO", titulo: "Nueva solicitud de aprobación", detalle: `Factura de ${d.clientes.find((c) => c.id === f.cliente)?.nombre}`, enlace: "/aprobaciones", leido: false, fecha: d.config.hoy }))
    return "aprobacion"
  }
  emitir(d, id)
  return "emitida"
}

export function emitir(d: Datos, id: string) {
  const f = d.facturas.find((x) => x.id === id)!
  const c = d.clientes.find((x) => x.id === f.cliente)!
  f.numero = `F-${d.config.hoy.slice(0, 4)}-${String(d.config.siguienteNumero++).padStart(4, "0")}`
  f.estado = "EMITIDA"
  f.emision = d.config.hoy
  f.vencimiento = sumarDias(d.config.hoy, c.plazo)
  f.entrega = "ENTREGADA" // shortcut: el envío se simula como entregado; con backend vendría del servicio de mensajería.
  d.historial.push({ cliente: c.id, fecha: d.config.hoy, texto: `Factura ${f.numero} emitida` })
}

/** Registro de auditoría de solo lectura (FR-75): se añade, nunca se edita. */
export function auditar(d: Datos, usuario: string, accion: string, entidad: string, motivo = "—", antes?: string, despues?: string) {
  d.auditoria.unshift({ id: "au" + Date.now() + Math.random().toString(36).slice(2, 6), fecha: d.config.hoy + " " + new Date().toTimeString().slice(0, 5), usuario, accion, entidad, motivo, antes, despues })
}

/** Periodo contable (AAAA-MM) de una fecha; las operaciones económicas en un periodo cerrado se bloquean (RB-08). */
export const periodoCerrado = (d: Datos, iso: string | null) => !!iso && d.periodos.some((p) => p.id === iso.slice(0, 7) && p.estado === "CERRADO")

/** Abre una solicitud de aprobación (CU-26) y avisa a los administradores que no son el solicitante (RB-07). */
export function solicitar(d: Datos, a: Omit<Datos["aprobaciones"][number], "id" | "fecha" | "estado">) {
  d.aprobaciones.push({ ...a, id: "a" + Date.now(), fecha: d.config.hoy, estado: "PENDIENTE" })
  d.usuarios.filter((u) => u.rol !== "Responsable" && u.activo !== false && u.id !== a.solicitante).forEach((u) =>
    d.avisos.push({ id: "n" + Date.now() + u.id, para: u.id, tipo: "INFO", titulo: "Nueva solicitud de aprobación", detalle: a.motivo, enlace: "/aprobaciones", leido: false, fecha: d.config.hoy }))
}
