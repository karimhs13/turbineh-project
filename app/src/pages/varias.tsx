import * as React from "react"
import { Link, useNavigate, useParams, useSearchParams } from "react-router"
import { ArrowLeft, Plus } from "lucide-react"
import { toast } from "sonner"
import { useCartera, useStore } from "@/data/store"
import { dinero, fecha, redondear, total } from "@/lib/negocio"
import { auditar, emitir } from "@/lib/acciones"
import { Cabecera, Estado, Faceta, Vacio } from "@/components/comun"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import type { Aprobacion, Datos, Incidencia } from "@/data/types"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"

/* ───────── Aprobaciones (UI-09: CU-26 resolver, CU-27 seguir mis solicitudes) ───────── */
const TIPO_AP = { EMISION: "Emisión", RECTIFICACION: "Rectificación", ANULACION: "Anulación", INCOBRABLE: "Incobrable", CAMBIO_TARIFA: "Cambio de tarifa" } as const
const EST_AP = { PENDIENTE: { texto: "Pendiente", tono: "aviso" }, APROBADA: { texto: "Aprobada", tono: "bien" }, RECHAZADA: { texto: "Rechazada", tono: "mal" }, CANCELADA: { texto: "Cancelada", tono: "neutro" } } as const

/** Aplica la operación aprobada según su tipo. La factura original nunca se edita: se cambia su estado y, si procede, se crea otra. */
function aplicar(d: Datos, a: Aprobacion) {
  const f = d.facturas.find((x) => x.id === a.factura)
  switch (a.tipo ?? "EMISION") {
    case "EMISION": emitir(d, f!.id); break
    case "ANULACION": f!.estado = "ANULADA"; break
    case "INCOBRABLE": f!.estado = "INCOBRABLE"; break
    case "RECTIFICACION": {
      f!.estado = "RECTIFICADA"
      const id = "f" + Date.now()
      d.facturas.push({ ...structuredClone(f!), id, numero: null, estado: "BORRADOR", lineas: [{ concepto: `Rectificación de ${f!.numero}`, cantidad: 1, precio: redondear((a.importe ?? 0) / 1.21), iva: 21 }], cobrado: 0, origen: f!.id, creadaPor: a.solicitante })
      emitir(d, id); d.facturas.find((x) => x.id === id)!.numero = d.facturas.find((x) => x.id === id)!.numero!.replace("F-", "R-")
      break
    }
    case "CAMBIO_TARIFA": { const c = d.clientes.find((x) => x.id === a.cliente)!; if (c.suscripcion) c.suscripcion.cuota = a.importe!; else c.importeHabitual = a.importe!; break }
  }
}

export function Aprobaciones() {
  const { datos, usuario, esAdmin, actualizar } = useStore()
  const [rechazo, setRechazo] = React.useState<string | null>(null)
  const [motivo, setMotivo] = React.useState("")
  const pendientes = datos.aprobaciones.filter((a) => a.estado === "PENDIENTE")
  const mias = datos.aprobaciones.filter((a) => a.solicitante === usuario!.id)
  const [saliendo, setSaliendo] = React.useState<string | null>(null)
  // La fila se desvanece y cierra su hueco (≈380 ms) y entonces se resuelve; así no salta la lista.
  const resolverConSalida = (id: string, ok: boolean, comentario = "") => { setSaliendo(id); window.setTimeout(() => { resolver(id, ok, comentario); setSaliendo(null) }, 380) }
  const resolver = (id: string, ok: boolean, comentario = "") => {
    let otra = false
    actualizar((d) => {
      const a = d.aprobaciones.find((x) => x.id === id)!
      if (a.estado !== "PENDIENTE") { otra = true; return } // FE: ya la resolvió otra persona
      a.estado = ok ? "APROBADA" : "RECHAZADA"; a.comentario = comentario; a.aprobador = usuario!.id
      if (ok) aplicar(d, a)
      else if ((a.tipo ?? "EMISION") === "EMISION") d.facturas.find((x) => x.id === a.factura)!.estado = "BORRADOR"
      auditar(d, usuario!.id, ok ? "Solicitud aprobada" : "Solicitud rechazada", a.motivo, comentario || "—")
      d.avisos.push({ id: "n" + Date.now(), para: a.solicitante, tipo: ok ? "INFO" : "ALERTA", titulo: ok ? "Solicitud aprobada" : "Solicitud rechazada", detalle: `${a.motivo}${comentario ? " · " + comentario : ""}`, enlace: a.factura ? `/facturas/${a.factura}` : "/aprobaciones", leido: false, fecha: d.config.hoy })
    })
    toast[otra ? "error" : "success"](otra ? "Otra persona ya la ha resuelto" : ok ? "Aprobada" : "Rechazada")
  }
  const objeto = (a: Aprobacion) => {
    const f = datos.facturas.find((x) => x.id === a.factura)
    const c = datos.clientes.find((x) => x.id === (f?.cliente ?? a.cliente))
    return { f, c }
  }
  return (
    <div>
      <Cabecera titulo="Aprobaciones" sub="Operaciones que necesitan el visto bueno de otro administrador" />
      <Tabs defaultValue={esAdmin ? "pend" : "mias"}>
        <TabsList>
          {esAdmin && <TabsTrigger value="pend">Pendientes de resolver ({pendientes.length})</TabsTrigger>}
          <TabsTrigger value="mias">Mis solicitudes ({mias.length})</TabsTrigger>
        </TabsList>
        {esAdmin && <TabsContent value="pend" className="mt-4">
          {pendientes.length === 0 ? <Vacio logro titulo="No hay nada que aprobar">Todas las solicitudes están resueltas.</Vacio> : (
            <ul>
              {pendientes.map((a) => {
                const { f, c } = objeto(a)
                const propia = a.solicitante === usuario!.id
                return (
                  <li key={a.id} className={cn("fila-sale", saliendo === a.id && "saliendo")}><div className="pb-3"><div className="rounded-lg border bg-card p-5">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div>
                        <span className="mr-2 text-xs font-medium text-muted-foreground uppercase">{TIPO_AP[a.tipo ?? "EMISION"]}</span>
                        {f ? <Link to={`/facturas/${f.id}`} className="font-semibold hover:underline">{c?.nombre} {f.numero && `· ${f.numero}`}</Link> : <Link to={`/clientes/${c?.id}`} className="font-semibold hover:underline">{c?.nombre}</Link>}
                        <p className="text-sm text-muted-foreground">Pedida por {datos.usuarios.find((u) => u.id === a.solicitante)?.nombre} el {fecha(a.fecha)} · {a.motivo}</p>
                      </div>
                      <span className="num text-xl font-semibold">{dinero(a.importe ?? (f ? total(f) : 0))}</span>
                    </div>
                    {propia ? (
                      <p className="mt-4 text-sm text-aviso-texto">La pediste tú: otro administrador tiene que resolverla.</p>
                    ) : (
                      <div className="mt-4 flex gap-2">
                        <Button disabled={saliendo === a.id} onClick={() => resolverConSalida(a.id, true)}>Aprobar</Button>
                        <Button variant="outline" onClick={() => { setRechazo(a.id); setMotivo("") }}>Rechazar</Button>
                      </div>
                    )}
                  </div></div>
                  </li>
                )
              })}
            </ul>
          )}
        </TabsContent>}
        <TabsContent value="mias" className="mt-4">
          {mias.length === 0 ? <Vacio titulo="No has pedido ninguna aprobación" /> : (
            <ul className="divide-y rounded-lg border bg-card">
              {mias.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                  <span><span className="font-medium">{TIPO_AP[a.tipo ?? "EMISION"]}</span> · {a.motivo} <span className="text-muted-foreground">· {fecha(a.fecha)}{a.comentario && ` · «${a.comentario}»`}</span></span>
                  <span className="flex items-center gap-2"><Estado {...EST_AP[a.estado]} />
                    {a.estado === "PENDIENTE" && <Button size="sm" variant="ghost" onClick={() => { actualizar((d) => { const x = d.aprobaciones.find((y) => y.id === a.id)!; x.estado = "CANCELADA"; const f = d.facturas.find((y) => y.id === x.factura); if (f && (x.tipo ?? "EMISION") === "EMISION") f.estado = "BORRADOR" }); toast.success("Solicitud cancelada") }}>Cancelar</Button>}</span>
                </li>
              ))}
            </ul>
          )}
        </TabsContent>
      </Tabs>
      <Dialog open={!!rechazo} onOpenChange={(o) => !o && setRechazo(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Rechazar la solicitud</DialogTitle><DialogDescription>Quien la pidió recibe tu motivo. La factura no cambia.</DialogDescription></DialogHeader>
          <div className="space-y-1.5"><Label htmlFor="rmotivo">Motivo</Label><Textarea id="rmotivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} /></div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRechazo(null)}>Cancelar</Button>
            <Button disabled={!motivo.trim()} onClick={() => { resolverConSalida(rechazo!, false, motivo.trim()); setRechazo(null) }}>Rechazar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/* ───────── Incidencias (UI-12) ───────── */
const EST_INC = { ABIERTA: { texto: "Abierta", tono: "mal" }, EN_REVISION: { texto: "En revisión", tono: "aviso" }, RESUELTA: { texto: "Resuelta", tono: "bien" }, CERRADA: { texto: "Cerrada", tono: "neutro" } } as const
const PRIO = { ALTA: "Alta", MEDIA: "Media", BAJA: "Baja" } as const

export function Incidencias() {
  const { id } = useParams()
  const { datos } = useStore()
  const c = useCartera()
  const [sp, setSp] = useSearchParams()
  const [nueva, setNueva] = React.useState(false)
  if (id) return <IncidenciaVista id={id} />
  const est = sp.get("estado")?.split(",").filter(Boolean) ?? ["ABIERTA", "EN_REVISION"]
  const lista = c.incidencias.filter((i) => est.includes(i.estado)).sort((a, b) => ["ALTA", "MEDIA", "BAJA"].indexOf(a.prioridad) - ["ALTA", "MEDIA", "BAJA"].indexOf(b.prioridad))
  return (
    <div>
      <Cabecera titulo="Incidencias" sub="Entregas fallidas, pagos que no cuadran y datos que faltan">
        <Button onClick={() => setNueva(true)}><Plus /> Nueva incidencia</Button>
      </Cabecera>
      <div className="mb-4">
        <Faceta titulo="Estado" valor={est} onChange={(v) => setSp(v.length ? { estado: v.join(",") } : { estado: "ABIERTA,EN_REVISION,RESUELTA,CERRADA" }, { replace: true })}
          opciones={Object.entries(EST_INC).map(([valor, o]) => ({ valor, texto: o.texto, n: c.incidencias.filter((i) => i.estado === valor).length }))} />
      </div>
      {lista.length === 0 ? <Vacio titulo="No hay incidencias con este estado" /> : (
        <ul className="divide-y rounded-lg border bg-card">
          {lista.map((i) => (
            <li key={i.id}>
              <Link to={`/incidencias/${i.id}`} className="flex items-center gap-4 px-4 py-3.5 hover:bg-muted/60">
                <span className={cn("h-9 w-1 shrink-0 rounded-full", i.prioridad === "ALTA" ? "bg-mal" : i.prioridad === "MEDIA" ? "bg-aviso" : "bg-border")} aria-label={`Prioridad ${PRIO[i.prioridad]}`} />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{i.tipo} · {datos.clientes.find((x) => x.id === i.cliente)?.nombre}</span>
                  <span className="block truncate text-sm text-muted-foreground">{i.descripcion}</span>
                </span>
                <span className="hidden text-sm text-muted-foreground sm:block">{fecha(i.fecha)}</span>
                <Estado {...EST_INC[i.estado]} />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <NuevaIncidencia abierto={nueva} onCerrar={() => setNueva(false)} />
    </div>
  )
}

function IncidenciaVista({ id }: { id: string }) {
  const { datos, usuario, actualizar } = useStore()
  const c = useCartera()
  const [nota, setNota] = React.useState("")
  const i = c.incidencias.find((x) => x.id === id)
  if (!i) return <Vacio titulo="Esta incidencia no existe o no es de tu cartera" />
  const f = i.factura ? datos.facturas.find((x) => x.id === i.factura) : null
  const cambiar = (estado: Incidencia["estado"]) => {
    actualizar((d) => {
      const x = d.incidencias.find((y) => y.id === id)!
      x.estado = estado
      if (nota.trim()) x.resolucion = nota.trim()
      d.historial.push({ cliente: x.cliente, fecha: d.config.hoy, texto: `Incidencia «${x.tipo}» pasa a ${EST_INC[estado].texto.toLowerCase()} (${usuario!.nombre})` })
    })
    toast.success(`Incidencia ${EST_INC[estado].texto.toLowerCase()}`)
  }
  return (
    <div className="max-w-3xl">
      <Link to="/incidencias" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Incidencias</Link>
      <Cabecera titulo={i.tipo} sub={<><Link className="hover:underline" to={`/clientes/${i.cliente}`}>{datos.clientes.find((x) => x.id === i.cliente)?.nombre}</Link> · prioridad {PRIO[i.prioridad].toLowerCase()} · <Estado {...EST_INC[i.estado]} /></>} />
      <p className="mb-4">{i.descripcion}</p>
      {f && <p className="mb-6 text-sm">Factura: <Link className="font-medium text-primary underline" to={`/facturas/${f.id}`}>{f.numero ?? "Borrador"}</Link></p>}
      {i.resolucion && <p className="mb-6 rounded-lg bg-muted px-4 py-3 text-sm"><span className="font-medium">Resolución:</span> {i.resolucion}</p>}
      {i.estado !== "CERRADA" && (
        <div className="space-y-3 rounded-lg border bg-card p-4">
          <Label htmlFor="nota">Qué se ha hecho</Label>
          <Textarea id="nota" value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Por ejemplo: corregido el email y reenviada la factura" />
          <div className="flex flex-wrap gap-2">
            {i.estado === "ABIERTA" && <Button variant="outline" onClick={() => cambiar("EN_REVISION")}>Marcar en revisión</Button>}
            {i.estado !== "RESUELTA" && <Button disabled={!nota.trim() && !i.resolucion} onClick={() => cambiar("RESUELTA")}>Marcar resuelta</Button>}
            {i.estado === "RESUELTA" && <Button variant="outline" onClick={() => cambiar("CERRADA")}>Cerrar</Button>}
          </div>
          {i.estado !== "RESUELTA" && !nota.trim() && !i.resolucion && <p className="text-xs text-muted-foreground">Para resolverla, escribe qué se ha hecho.</p>}
        </div>
      )}
    </div>
  )
}

function NuevaIncidencia({ abierto, onCerrar }: { abierto: boolean; onCerrar: () => void }) {
  const { actualizar } = useStore()
  const c = useCartera()
  const ir = useNavigate()
  const [f, setF] = React.useState({ cliente: "", tipo: "Revisión", prioridad: "MEDIA" as Incidencia["prioridad"], descripcion: "" })
  const sel = "h-9 w-full rounded-md border border-input bg-card px-3 text-sm"
  return (
    <Dialog open={abierto} onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Nueva incidencia</DialogTitle><DialogDescription>Para algo que necesita seguimiento con un cliente.</DialogDescription></DialogHeader>
        <form id="ni" className="space-y-4" onSubmit={(e) => {
          e.preventDefault()
          const id = "i" + Date.now()
          actualizar((d) => { d.incidencias.push({ id, ...f, factura: null, estado: "ABIERTA", fecha: d.config.hoy }) })
          toast.success("Incidencia abierta"); onCerrar(); ir(`/incidencias/${id}`)
        }}>
          <div className="space-y-1.5"><Label htmlFor="ni-c">Cliente</Label>
            <select id="ni-c" required className={sel} value={f.cliente} onChange={(e) => setF({ ...f, cliente: e.target.value })}>
              <option value="">Elige un cliente</option>{c.clientes.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
            </select></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label htmlFor="ni-t">Tipo</Label>
              <select id="ni-t" className={sel} value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value })}>
                {["Revisión", "Fallo de entrega", "Pago parcial", "Reclamación del cliente", "Datos incorrectos"].map((t) => <option key={t}>{t}</option>)}
              </select></div>
            <div className="space-y-1.5"><Label htmlFor="ni-p">Prioridad</Label>
              <select id="ni-p" className={sel} value={f.prioridad} onChange={(e) => setF({ ...f, prioridad: e.target.value as Incidencia["prioridad"] })}>
                {Object.entries(PRIO).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
              </select></div>
          </div>
          <div className="space-y-1.5"><Label htmlFor="ni-d">Descripción</Label><Textarea id="ni-d" required value={f.descripcion} onChange={(e) => setF({ ...f, descripcion: e.target.value })} /></div>
        </form>
        <DialogFooter><Button variant="outline" onClick={onCerrar}>Cancelar</Button><Button type="submit" form="ni">Abrir incidencia</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/* ───────── Avisos ───────── */
export function Avisos() {
  const { datos, usuario, actualizar } = useStore()
  const ir = useNavigate()
  const [soloSinLeer, setSoloSinLeer] = React.useState(false)
  const mios = datos.avisos.filter((a) => a.para === usuario!.id && (!soloSinLeer || !a.leido)).sort((a, b) => b.fecha.localeCompare(a.fecha))
  const marcar = (ids: string[]) => actualizar((d) => d.avisos.forEach((a) => { if (ids.includes(a.id)) a.leido = true }))
  return (
    <div className="max-w-3xl">
      <Cabecera titulo="Avisos">
        <Button variant="outline" onClick={() => marcar(mios.map((a) => a.id))}>Marcar todos como leídos</Button>
      </Cabecera>
      <div className="mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <span className="flex items-center gap-2"><Switch id="sl" checked={soloSinLeer} onCheckedChange={setSoloSinLeer} /><Label htmlFor="sl">Solo sin leer</Label></span>
        {/* CU-39: preferencia de entrega de los avisos informativos; las alertas operativas llegan siempre al momento. */}
        <span className="flex items-center gap-2"><Switch id="rd" checked={!!usuario!.resumenDiario} onCheckedChange={(v) => actualizar((d) => { d.usuarios.find((u) => u.id === usuario!.id)!.resumenDiario = v })} /><Label htmlFor="rd">Recibir los avisos informativos en un resumen diario</Label></span>
      </div>
      {mios.length === 0 ? <Vacio logro titulo="No tienes avisos pendientes" /> : (
        <ul className="divide-y rounded-lg border bg-card">
          {mios.map((a) => (
            <li key={a.id}>
              <button className="flex w-full items-start gap-3 px-4 py-3.5 text-left hover:bg-muted/60" onClick={() => { marcar([a.id]); ir(a.enlace) }}>
                <span className={cn("mt-2 size-2 shrink-0 rounded-full", a.leido ? "bg-transparent" : a.tipo === "ALERTA" ? "bg-mal" : "bg-primary")} aria-label={a.leido ? "Leído" : "Sin leer"} />
                <span className="min-w-0 flex-1">
                  <span className={cn("block", !a.leido && "font-semibold")}>{a.titulo}</span>
                  <span className="block text-sm text-muted-foreground">{a.detalle}</span>
                </span>
                <span className="text-sm text-muted-foreground">{fecha(a.fecha)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
