import * as React from "react"
import { Link, useNavigate, useParams } from "react-router"
import { ArrowLeft, Printer } from "lucide-react"
import { toast } from "sonner"
import { useCartera, useStore } from "@/data/store"
import { ESTADO_ENTREGA, ESTADO_FACTURA, base, dinero, fecha, impuestos, pendiente, total } from "@/lib/negocio"
import { emitirOAprobar } from "@/lib/acciones"
import { Cabecera, Estado, LineaDeVida, Vacio } from "@/components/comun"
import { Button } from "@/components/ui/button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"

export function FacturaVista() {
  const { id } = useParams()
  const { datos, usuario, actualizar } = useStore()
  const c = useCartera()
  const ir = useNavigate()
  const [anular, setAnular] = React.useState(false)
  const [motivo, setMotivo] = React.useState("")
  const f = c.facturas.find((x) => x.id === id)
  if (!f) return <Vacio titulo="Esta factura no existe o no está en tu cartera"><Link className="text-primary underline" to="/facturas">Volver a facturas</Link></Vacio>
  const cli = datos.clientes.find((x) => x.id === f.cliente)!
  const inc = datos.incidencias.find((i) => i.factura === f.id && i.estado !== "CERRADA" && i.estado !== "RESUELTA")
  const cobro = datos.cobros.find((m) => m.factura === f.id)
  const editar = (fn: (x: NonNullable<typeof f>) => void, msg: string) => {
    actualizar((d) => { fn(d.facturas.find((x) => x.id === f.id)!); d.historial.push({ cliente: f.cliente, fecha: d.config.hoy, texto: `${f.numero ?? "Borrador"}: ${msg}` }) })
    toast.success(msg)
  }

  return (
    <div>
      <Link to="/facturas" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Facturas</Link>
      <Cabecera titulo={f.numero ?? "Borrador de factura"} sub={<><Link className="hover:underline" to={`/clientes/${cli.id}`}>{cli.nombre}</Link> · <Estado {...ESTADO_FACTURA[f.estado]} /></>}>
        {f.estado === "BORRADOR" && <>
          <Button variant="outline" onClick={() => ir(`/facturas/nueva?id=${f.id}`)}>Editar</Button>
          <Button onClick={() => {
            let r = ""
            actualizar((d) => { r = emitirOAprobar(d, f.id, usuario!.id) })
            toast.success(r === "aprobacion" ? "Supera el umbral: enviada a aprobación" : "Factura emitida y enviada")
          }}>Emitir</Button>
        </>}
        {f.estado === "LISTA_PARA_EMITIR" && <Button onClick={() => { actualizar((d) => { d.facturas.find((x) => x.id === f.id)!.estado = "BORRADOR"; emitirOAprobar(d, f.id, usuario!.id) }); toast.success("Factura emitida") }}>Emitir</Button>}
        {f.numero && <Button variant="outline" onClick={() => window.print()}><Printer /> PDF</Button>}
        {f.estado === "VENCIDA" && <Button variant="outline" onClick={() => editar((x) => { x.estado = "INCOBRABLE" }, "Marcada como incobrable")}>Marcar incobrable</Button>}
        {(f.estado === "EMITIDA" || f.estado === "VENCIDA") && <Button variant="outline" className="text-mal" onClick={() => setAnular(true)}>Anular</Button>}
      </Cabecera>

      <section className="mb-8 rounded-lg border bg-card p-5">
        <LineaDeVida factura={f} />
        <p className="mt-4 text-sm text-muted-foreground">
          {f.estado === "BORRADOR" && "Todavía no se ha enviado. Revísala y emítela cuando esté lista."}
          {f.estado === "PENDIENTE_APROBACION" && `Esperando a que un administrador la apruebe: supera ${dinero(datos.config.umbralAprobacion)}.`}
          {f.estado === "LISTA_PARA_EMITIR" && "Aprobada. Ya se puede emitir."}
          {f.numero && f.entrega && <>Envío: {ESTADO_ENTREGA[f.entrega]}. </>}
          {(f.estado === "EMITIDA" || f.estado === "VENCIDA") && <>Vence el {fecha(f.vencimiento)}. Quedan {dinero(pendiente(f), cli.divisa)} por cobrar.</>}
          {f.estado === "PAGADA" && <>Cobrada{cobro ? ` el ${fecha(cobro.fecha)}` : ""}.</>}
        </p>
      </section>

      {inc && (
        <Alert className="mb-6 border-mal/30 bg-mal/5">
          <AlertTitle>{inc.tipo}</AlertTitle>
          <AlertDescription>{inc.descripcion} <Link className="font-medium text-primary underline" to={`/incidencias/${inc.id}`}>Abrir incidencia</Link></AlertDescription>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
        <section className="rounded-lg border bg-card">
          <table className="w-full text-sm">
            <thead><tr className="border-b text-left text-muted-foreground">
              <th className="px-4 py-2.5 font-medium">Concepto</th><th className="px-4 py-2.5 text-right font-medium">Cant.</th>
              <th className="px-4 py-2.5 text-right font-medium">Precio</th><th className="px-4 py-2.5 text-right font-medium">IVA</th><th className="px-4 py-2.5 text-right font-medium">Importe</th>
            </tr></thead>
            <tbody>
              {f.lineas.map((l, i) => (
                <tr key={i} className="border-b last:border-0">
                  <td className="px-4 py-3">{l.concepto}</td><td className="num px-4 py-3 text-right">{l.cantidad}</td>
                  <td className="num px-4 py-3 text-right">{dinero(l.precio, cli.divisa)}</td><td className="num px-4 py-3 text-right">{l.iva} %</td>
                  <td className="num px-4 py-3 text-right font-medium">{dinero(l.cantidad * l.precio, cli.divisa)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <aside className="space-y-2 rounded-lg border bg-card p-4 text-sm">
          <div className="flex justify-between"><span className="text-muted-foreground">Base imponible</span><span className="num">{dinero(base(f.lineas), cli.divisa)}</span></div>
          <div className="flex justify-between"><span className="text-muted-foreground">Impuestos</span><span className="num">{dinero(impuestos(f.lineas), cli.divisa)}</span></div>
          <div className="flex justify-between border-t pt-2 text-base font-semibold"><span>Total</span><span className="num">{dinero(total(f), cli.divisa)}</span></div>
          {f.cobrado > 0 && <div className="flex justify-between text-bien"><span>Cobrado</span><span className="num">{dinero(f.cobrado, cli.divisa)}</span></div>}
          <div className="border-t pt-2 text-muted-foreground">Emitida {fecha(f.emision)} · vence {fecha(f.vencimiento)}</div>
        </aside>
      </div>

      <Dialog open={anular} onOpenChange={setAnular}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Anular {f.numero}</DialogTitle>
            <DialogDescription>La factura queda anulada y deja de contar como pendiente. No se puede deshacer.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5"><Label htmlFor="motivo">Motivo (obligatorio)</Label><Textarea id="motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} /></div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAnular(false)}>Cancelar</Button>
            <Button variant="destructive" disabled={!motivo.trim()} onClick={() => { editar((x) => { x.estado = "ANULADA" }, `Anulada: ${motivo.trim()}`); setAnular(false) }}>Anular factura</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
