// Partes de la ficha del cliente (UI-04, UI-07): editar (CU-08), contactos (CU-09), comentarios (CU-13), baja (CU-17) y anonimizar (CU-54).
import * as React from "react"
import { MoreHorizontal, Pencil, Plus } from "lucide-react"
import { toast } from "sonner"
import { useCartera, useStore } from "@/data/store"
import { dinero, fecha, pendiente } from "@/lib/negocio"
import { auditar } from "@/lib/acciones"
import { Vacio } from "@/components/comun"
import { Campo } from "@/pages/admin"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import type { Cliente, Contacto, Datos } from "@/data/types"

/** Aplica un cambio al cliente, lo deja en su historial y en la auditoría. */
function useCambioCliente(x: Cliente) {
  const { actualizar, usuario } = useStore()
  return (msg: string, fn: (d: Datos, k: Cliente) => void, motivo = "—", antes?: string, despues?: string) => {
    actualizar((d) => {
      fn(d, d.clientes.find((k) => k.id === x.id)!)
      d.historial.push({ cliente: x.id, fecha: d.config.hoy, texto: `${msg} (${usuario!.nombre})` })
      auditar(d, usuario!.id, msg, x.nombre, motivo, antes, despues)
    })
    toast.success(msg)
  }
}

/* ───────── CU-08 Modificar cliente y etiquetas ───────── */
export function EditarCliente({ x }: { x: Cliente }) {
  const [abierto, setAbierto] = React.useState(false)
  const [f, setF] = React.useState(x)
  const cambio = useCambioCliente(x)
  const set = (k: keyof Cliente) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: k === "plazo" ? Number(e.target.value) : e.target.value })
  const etiquetas = f.etiquetas.join(", ")
  return (
    <>
      <Button variant="outline" disabled={x.anonimizado} onClick={() => { setF(x); setAbierto(true) }}><Pencil /> Editar</Button>
      <Dialog open={abierto} onOpenChange={setAbierto}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle>Editar {x.nombre}</DialogTitle><DialogDescription>El valor anterior queda en el historial del cliente.</DialogDescription></DialogHeader>
          <form id="ed" className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => {
            e.preventDefault()
            cambio("Datos del cliente modificados", (_, k) => Object.assign(k, { ...f, nombre: f.nombre.trim() }), "—", `${x.razonSocial} · ${x.direccion} · ${x.etiquetas.join(", ")}`, `${f.razonSocial} · ${f.direccion} · ${f.etiquetas.join(", ")}`)
            setAbierto(false)
          }}>
            <div className="sm:col-span-2"><Campo id="ed-n" label="Nombre comercial"><Input id="ed-n" required value={f.nombre} onChange={set("nombre")} /></Campo></div>
            <div className="sm:col-span-2"><Campo id="ed-r" label="Razón social"><Input id="ed-r" required value={f.razonSocial} onChange={set("razonSocial")} /></Campo></div>
            <div className="sm:col-span-2"><Campo id="ed-d" label="Dirección fiscal"><Input id="ed-d" value={f.direccion} onChange={set("direccion")} /></Campo></div>
            <Campo id="ed-s" label="Sector"><Input id="ed-s" value={f.sector} onChange={set("sector")} /></Campo>
            <Campo id="ed-p" label="Provincia o región"><Input id="ed-p" required value={f.provincia} onChange={set("provincia")} /></Campo>
            <Campo id="ed-pl" label="Plazo de pago (días)"><Input id="ed-pl" type="number" min={1} max={120} required value={f.plazo} onChange={set("plazo")} /></Campo>
            <Campo id="ed-e" label="Etiquetas (separadas por comas)">
              <Input id="ed-e" value={etiquetas} onChange={(e) => setF({ ...f, etiquetas: e.target.value.split(",").map((t) => t.trim()).filter(Boolean) })} />
            </Campo>
            <p className="text-xs text-muted-foreground sm:col-span-2">Las etiquetas sirven para filtrar; no cambian el estado contable del cliente.</p>
          </form>
          <DialogFooter><Button variant="outline" onClick={() => setAbierto(false)}>Cancelar</Button><Button type="submit" form="ed">Guardar cambios</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

/* ───────── CU-09 Personas de contacto ───────── */
const esFacturacion = (p: Contacto) => /factur/i.test(p.rol)
export function Contactos({ x }: { x: Cliente }) {
  const { datos } = useStore()
  const cambio = useCambioCliente(x)
  const [edit, setEdit] = React.useState<Contacto | null>(null)
  const contactos = datos.contactos.filter((p) => p.cliente === x.id)
  const activosFact = contactos.filter((p) => p.activo !== false && esFacturacion(p))
  const desactivar = (p: Contacto) => {
    // RB-05: un cliente activo conserva al menos un contacto de facturación.
    if (x.estado === "ACTIVO" && esFacturacion(p) && activosFact.length === 1) return toast.error("No se puede desactivar el único contacto de facturación. Añade otro antes.")
    cambio(`Contacto ${p.nombre} desactivado`, (d) => { d.contactos.find((c) => c.id === p.id)!.activo = false })
  }
  return (
    <div className="space-y-3">
      {contactos.length === 0 ? <Vacio titulo="Sin contactos">Añade a quién se envían las facturas.</Vacio> : (
        <ul className="divide-y rounded-lg border bg-card">
          {contactos.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
              <span className={p.activo === false ? "text-muted-foreground line-through" : ""}><span className="font-medium">{p.nombre}</span> <span className="text-muted-foreground">· {p.rol}</span></span>
              <span className="flex items-center gap-2 text-muted-foreground">
                {p.email} {p.telefono && `· ${p.telefono}`}
                {!x.anonimizado && <>
                  <Button size="sm" variant="ghost" onClick={() => setEdit(p)}>Editar</Button>
                  {p.activo === false
                    ? <Button size="sm" variant="ghost" onClick={() => cambio(`Contacto ${p.nombre} reactivado`, (d) => { d.contactos.find((c) => c.id === p.id)!.activo = true })}>Reactivar</Button>
                    : <Button size="sm" variant="ghost" onClick={() => desactivar(p)}>Desactivar</Button>}
                </>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {!x.anonimizado && <Button variant="outline" onClick={() => setEdit({ id: "", cliente: x.id, nombre: "", rol: "Facturación", email: "", telefono: "" })}><Plus /> Añadir contacto</Button>}
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>{edit?.id ? "Editar contacto" : "Añadir contacto"}</DialogTitle><DialogDescription>Los contactos con rol «Facturación» reciben las facturas.</DialogDescription></DialogHeader>
          {edit && <form id="ct" className="space-y-3" onSubmit={(e) => {
            e.preventDefault()
            const p = { ...edit, nombre: edit.nombre.trim(), email: edit.email.trim() }
            if (p.id) cambio(`Contacto ${p.nombre} modificado`, (d) => { Object.assign(d.contactos.find((c) => c.id === p.id)!, p) })
            else cambio(`Contacto ${p.nombre} añadido`, (d) => { d.contactos.push({ ...p, id: "p" + Date.now() }) })
            setEdit(null)
          }}>
            <Campo id="ct-n" label="Nombre"><Input id="ct-n" required value={edit.nombre} onChange={(e) => setEdit({ ...edit, nombre: e.target.value })} /></Campo>
            <Campo id="ct-r" label="Rol en la empresa"><Input id="ct-r" list="roles-ct" required value={edit.rol} onChange={(e) => setEdit({ ...edit, rol: e.target.value })} /></Campo>
            <datalist id="roles-ct"><option value="Facturación" /><option value="Gerencia" /><option value="Técnico" /></datalist>
            <Campo id="ct-e" label="Email"><Input id="ct-e" type="email" required value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></Campo>
            <Campo id="ct-t" label="Teléfono"><Input id="ct-t" value={edit.telefono} onChange={(e) => setEdit({ ...edit, telefono: e.target.value })} /></Campo>
          </form>}
          <DialogFooter><Button variant="outline" onClick={() => setEdit(null)}>Cancelar</Button><Button type="submit" form="ct">Guardar</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/* ───────── CU-13 Comentarios internos y adjuntos ───────── */
const ADJUNTO_OK = /\.(pdf|png|jpe?g|docx?|xlsx?)$/i
export function Comentarios({ x }: { x: Cliente }) {
  const { datos, usuario, actualizar } = useStore()
  const [texto, setTexto] = React.useState("")
  const [adjunto, setAdjunto] = React.useState<File | null>(null)
  const ref = React.useRef<HTMLInputElement>(null)
  const nombre = (id: string) => datos.usuarios.find((u) => u.id === id)?.nombre ?? id
  const publicar = (e: React.FormEvent) => {
    e.preventDefault()
    if (adjunto && (!ADJUNTO_OK.test(adjunto.name) || adjunto.size > 5_000_000)) return toast.error("No se puede adjuntar este archivo: solo PDF, imagen, Word o Excel de hasta 5 MB.")
    actualizar((d) => {
      const k = d.clientes.find((c) => c.id === x.id)!
      k.comentarios = [{ fecha: d.config.hoy, usuario: usuario!.id, texto: texto.trim(), adjunto: adjunto?.name }, ...(k.comentarios ?? [])]
    })
    setTexto(""); setAdjunto(null); if (ref.current) ref.current.value = ""
    toast.success("Comentario publicado")
  }
  return (
    <div className="space-y-4">
      <form onSubmit={publicar} className="space-y-2 rounded-lg border bg-card p-4">
        <Label htmlFor="cm">Comentario interno</Label>
        <Textarea id="cm" required placeholder="Escribe una nota para el equipo; usa @nombre para avisar a alguien" value={texto} onChange={(e) => setTexto(e.target.value)} />
        <div className="flex flex-wrap items-center gap-2">
          <Input ref={ref} type="file" aria-label="Adjuntar archivo" className="h-9 max-w-xs" onChange={(e) => setAdjunto(e.target.files?.[0] ?? null)} />
          <Button type="submit" className="ml-auto" disabled={!texto.trim()}>Publicar comentario</Button>
        </div>
        <p className="text-xs text-muted-foreground">Solo lo ve el personal de TurbineH: nunca se envía al cliente.</p>
      </form>
      <ul className="space-y-2">
        {(x.comentarios ?? []).map((c, i) => (
          <li key={i} className="rounded-lg border bg-card px-4 py-3 text-sm">
            <div className="text-xs text-muted-foreground">{nombre(c.usuario)} · {fecha(c.fecha)}</div>
            <p className="mt-1 whitespace-pre-wrap">{c.texto}</p>
            {c.adjunto && <p className="mt-1 text-xs text-primary">📎 {c.adjunto}</p>}
          </li>
        ))}
        {!x.comentarios?.length && <li className="text-sm text-muted-foreground">Todavía no hay comentarios.</li>}
      </ul>
    </div>
  )
}

/* ───────── UI-07: CU-17 Registrar baja y CU-54 Anonimizar ───────── */
export function AccionesCliente({ x }: { x: Cliente }) {
  const { datos, esAdmin } = useStore()
  const c = useCartera()
  const cambio = useCambioCliente(x)
  const [acc, setAcc] = React.useState<"baja" | "anon" | null>(null)
  const [fechaBaja, setFechaBaja] = React.useState(""); const [motivo, setMotivo] = React.useState("")
  const [solicitud, setSolicitud] = React.useState(""); const [entiendo, setEntiendo] = React.useState(false)
  const pendientes = c.facturas.filter((f) => f.cliente === x.id && pendiente(f) > 0)
  const puedeBaja = x.estado === "ACTIVO" || x.estado === "PENDIENTE_VALIDACION"
  if (!puedeBaja && (!esAdmin || x.anonimizado)) return null
  const abrir = (k: "baja" | "anon") => { setAcc(k); setFechaBaja(""); setMotivo(""); setSolicitud(""); setEntiendo(false) }
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label="Más acciones del cliente"><MoreHorizontal /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {puedeBaja && <DropdownMenuItem onSelect={() => abrir("baja")}>Registrar baja</DropdownMenuItem>}
          {esAdmin && !x.anonimizado && <DropdownMenuItem className="text-mal" onSelect={() => abrir("anon")}>Anonimizar datos personales</DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={!!acc} onOpenChange={(o) => !o && setAcc(null)}>
        <DialogContent>
          {acc === "baja" ? <>
            <DialogHeader><DialogTitle>Registrar baja de {x.nombre}</DialogTitle>
              <DialogDescription>Desde la fecha efectiva no se generan mensualidades nuevas. Las facturas pendientes siguen en cobro.</DialogDescription></DialogHeader>
            <Campo id="bf" label="Fecha efectiva"><Input id="bf" type="date" min={datos.config.hoy} value={fechaBaja} onChange={(e) => setFechaBaja(e.target.value)} /></Campo>
            <Campo id="bm" label="Motivo"><Textarea id="bm" value={motivo} onChange={(e) => setMotivo(e.target.value)} /></Campo>
            <div className="rounded-md bg-muted p-3 text-sm">
              <b>Qué pasará:</b> {pendientes.length ? `seguirán en cobro ${pendientes.length} ${pendientes.length === 1 ? "factura" : "facturas"} (${dinero(pendientes.reduce((s, f) => s + pendiente(f), 0))}). Pasará a Inactivo cuando estén saldadas.` : "no tiene facturas pendientes."}
            </div>
            <DialogFooter><Button variant="outline" onClick={() => setAcc(null)}>Cancelar</Button>
              <Button disabled={!fechaBaja || !motivo.trim()} onClick={() => {
                cambio(`Baja solicitada con fecha efectiva ${fecha(fechaBaja)}`, (_, k) => { k.estado = "BAJA_SOLICITADA"; k.baja = { fecha: fechaBaja, motivo: motivo.trim() }; k.suscripcion = null })
                setAcc(null)
              }}>Confirmar baja</Button></DialogFooter>
          </> : <>
            <DialogHeader><DialogTitle>Anonimizar datos personales</DialogTitle>
              <DialogDescription>Atiende una solicitud de supresión. Es irreversible y no toca los documentos contables.</DialogDescription></DialogHeader>
            <div className="grid gap-3 text-sm sm:grid-cols-2">
              <div className="rounded-md bg-mal/5 p-3"><b>Se anonimiza:</b> nombre, email y teléfono de los contactos.</div>
              <div className="rounded-md bg-muted p-3"><b>Se conserva:</b> facturas, PDF, importes, datos fiscales y auditoría.</div>
            </div>
            {pendientes.length > 0 && <p className="text-sm text-aviso-texto">Hay facturas sin cobrar: el cobro seguirá con los datos mínimos necesarios.</p>}
            <Campo id="as" label="Solicitud documentada (referencia del escrito o correo)"><Input id="as" value={solicitud} onChange={(e) => setSolicitud(e.target.value)} /></Campo>
            <div className="flex items-center gap-2 text-sm"><Checkbox id="ae" checked={entiendo} onCheckedChange={(v) => setEntiendo(!!v)} /><Label htmlFor="ae">Entiendo que la anonimización es irreversible</Label></div>
            <DialogFooter><Button variant="outline" onClick={() => setAcc(null)}>Cancelar</Button>
              <Button variant="destructive" disabled={!solicitud.trim() || !entiendo} onClick={() => {
                cambio("Datos personales anonimizados", (d, k) => {
                  k.anonimizado = true
                  d.contactos.filter((p) => p.cliente === x.id).forEach((p, i) => Object.assign(p, { nombre: `Contacto anonimizado ${i + 1}`, email: "—", telefono: "" }))
                }, `Solicitud ${solicitud.trim()}`)
                setAcc(null)
              }}>Anonimizar</Button></DialogFooter>
          </>}
        </DialogContent>
      </Dialog>
    </>
  )
}
