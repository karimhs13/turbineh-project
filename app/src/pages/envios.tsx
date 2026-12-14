// UI-10: historial de envíos y reenvío tras un fallo de entrega (CU-23, CU-24).
import * as React from "react"
import { toast } from "sonner"
import { useStore } from "@/data/store"
import { fecha } from "@/lib/negocio"
import { auditar } from "@/lib/acciones"
import { Tabla, Campo, Selector } from "@/pages/admin"
import { Button } from "@/components/ui/button"
import type { Factura } from "@/data/types"

export function Envios({ f }: { f: Factura }) {
  const { datos, usuario, actualizar } = useStore()
  const [destino, setDestino] = React.useState("")
  const envios = f.envios ?? []
  const opciones = datos.contactos.filter((p) => p.cliente === f.cliente && p.activo !== false && /factur/i.test(p.rol) && p.email !== "—")
  const reenviar = () => {
    actualizar((d) => {
      const x = d.facturas.find((k) => k.id === f.id)!
      // Mismo PDF y mismo número: solo se añade un reintento.
      x.envios = [...(x.envios ?? []), { fecha: d.config.hoy, destino, tipo: "Reintento", resultado: "Entregado" }]
      // El reenvío cubre al destinatario fallido: se cierra la incidencia y se reanudan los recordatorios.
      x.entrega = "ENTREGADA"
      d.incidencias.filter((i) => i.factura === f.id && i.tipo === "Fallo de entrega" && i.estado !== "CERRADA").forEach((i) => { i.estado = "RESUELTA"; i.resolucion = `Reenviada a ${destino}` })
      if (x.recordatorios?.motivo.includes("entrega")) delete x.recordatorios
      auditar(d, usuario!.id, "Factura reenviada", f.numero!, destino)
    })
    toast.success(`${f.numero} reenviada a ${destino}`); setDestino("")
  }
  return (
    <section className="mt-8 space-y-3">
      <h2 className="font-semibold">Envíos</h2>
      <Tabla vacio="Todavía no se ha enviado" cab={["Fecha", "Destinatario", "Tipo", "Resultado"]}
        filas={envios.map((e) => [fecha(e.fecha), e.destino, e.tipo, <span className={e.resultado === "Rebotado" ? "text-mal" : "text-bien"}>{e.resultado}</span>])} />
      {(f.entrega === "PARCIAL" || f.entrega === "FALLIDA") && (
        <div className="flex flex-wrap items-end gap-2 rounded-lg border bg-card p-4">
          <div className="min-w-60 flex-1">
            <Campo id="rd" label="Reenviar el mismo PDF a">
              <Selector id="rd" value={destino} onChange={(e) => setDestino(e.target.value)}>
                <option value="">Elige un contacto de facturación…</option>
                {opciones.map((p) => <option key={p.id} value={p.email}>{p.nombre} · {p.email}</option>)}
              </Selector>
            </Campo>
          </div>
          <Button disabled={!destino} onClick={reenviar}>Reenviar</Button>
          {opciones.length === 0 && <p className="w-full text-sm text-mal">Esta factura no se ha podido notificar: añade un contacto de facturación en la ficha del cliente.</p>}
        </div>
      )}
    </section>
  )
}
