// Pantallas de administración: UI-13, UI-15, UI-16, UI-18, UI-20, UI-22, UI-23, UI-24, UI-25 y UI-26 del diseño de la interfaz.
import * as React from "react"
import { Link } from "react-router"
import { toast } from "sonner"
import { useStore } from "@/data/store"
import { dinero, fecha } from "@/lib/negocio"
import { auditar, solicitar } from "@/lib/acciones"
import { BotonMantener, Cabecera, Estado, Vacio } from "@/components/comun"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import type { Datos, Rol } from "@/data/types"

/** Tabla sencilla común a las pantallas de administración. */
export function Tabla({ cab, filas, vacio = "No hay nada que mostrar" }: { cab: string[]; filas: React.ReactNode[][]; vacio?: string }) {
  if (!filas.length) return <Vacio titulo={vacio} />
  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <table className="w-full text-sm">
        <thead><tr className="border-b text-left text-muted-foreground">{cab.map((c) => <th key={c} className="px-4 py-2.5 font-medium">{c}</th>)}</tr></thead>
        <tbody>{filas.map((f, i) => <tr key={i} className="border-b last:border-0">{f.map((c, j) => <td key={j} className="px-4 py-2.5 align-top">{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  )
}

export const Campo = ({ id, label, children }: { id: string; label: string; children: React.ReactNode }) =>
  <div className="space-y-1.5"><Label htmlFor={id}>{label}</Label>{children}</div>

export const Selector = (p: React.SelectHTMLAttributes<HTMLSelectElement>) =>
  <select {...p} className="h-9 w-full rounded-md border bg-background px-2 text-sm" />

/** Hook común: aplica un cambio, lo audita y avisa. */
function useCambio() {
  const { actualizar, usuario } = useStore()
  return (accion: string, entidad: string, fn: (d: Parameters<Parameters<typeof actualizar>[0]>[0]) => void, motivo = "—", antes?: string, despues?: string) => {
    actualizar((d) => { fn(d); auditar(d, usuario!.id, accion, entidad, motivo, antes, despues) })
    toast.success(accion)
  }
}

/* ───────── UI-13 Usuarios (CU-03) ───────── */
export function Usuarios() {
  const { datos, esSuper } = useStore()
  const cambio = useCambio()
  const [email, setEmail] = React.useState(""); const [rol, setRol] = React.useState<Rol>("Responsable")
  const [baja, setBaja] = React.useState<string | null>(null); const [destino, setDestino] = React.useState("")
  const valido = /^[^@\s]+@turbineh\.com$/i.test(email.trim())
  const existe = datos.usuarios.some((u) => u.email === email.trim().toLowerCase())
  const activos = datos.usuarios.filter((u) => u.activo !== false)
  const crear = () => cambio("Usuario creado", email, (d) => {
    const e = email.trim().toLowerCase()
    d.usuarios.push({ id: e.split("@")[0] + Date.now().toString(36), nombre: e.split("@")[0], email: e, rol, activo: true })
  }, "Alta de usuario", undefined, rol)
  return (
    <div>
      <Cabecera titulo="Usuarios" sub="Altas, roles y bajas del personal" />
      <section className="mb-6 grid gap-3 rounded-lg border bg-card p-4 sm:grid-cols-[1fr_12rem_auto] sm:items-end">
        <Campo id="ue" label="Correo corporativo"><Input id="ue" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nombre@turbineh.com" /></Campo>
        <Campo id="ur" label="Rol">
          <Selector id="ur" value={rol} onChange={(e) => setRol(e.target.value as Rol)}>
            <option>Responsable</option><option>Administrador</option>{esSuper && <option>Superadministrador</option>}
          </Selector>
        </Campo>
        <Button disabled={!valido || existe} onClick={() => { crear(); setEmail("") }}>Crear y enviar enlace</Button>
        {email && !valido && <p className="text-sm text-mal sm:col-span-3">Solo se admiten cuentas @turbineh.com.</p>}
        {existe && <p className="text-sm text-mal sm:col-span-3">Ese correo ya está registrado.</p>}
      </section>
      <Tabla cab={["Nombre", "Correo", "Rol", "Estado", "Clientes", ""]} filas={datos.usuarios.map((u) => [
        u.nombre, u.email,
        u.rol === "Superadministrador" && !esSuper ? u.rol : (
          <Selector aria-label={`Rol de ${u.nombre}`} value={u.rol} onChange={(e) => cambio("Rol cambiado", u.email, (d) => { d.usuarios.find((x) => x.id === u.id)!.rol = e.target.value as Rol }, "—", u.rol, e.target.value)}>
            <option>Responsable</option><option>Administrador</option>{esSuper && <option>Superadministrador</option>}
          </Selector>),
        <Estado texto={u.activo === false ? "Inactivo" : "Activo"} tono={u.activo === false ? "neutro" : "bien"} />,
        datos.clientes.filter((c) => c.responsable === u.id).length,
        u.activo === false
          ? <Button size="sm" variant="outline" onClick={() => cambio("Usuario reactivado", u.email, (d) => { d.usuarios.find((x) => x.id === u.id)!.activo = true })}>Reactivar</Button>
          : <Button size="sm" variant="outline" onClick={() => { setBaja(u.id); setDestino("") }}>Desactivar</Button>,
      ])} />
      <Dialog open={!!baja} onOpenChange={(o) => !o && setBaja(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Desactivar usuario</DialogTitle><DialogDescription>No podrá entrar, pero su historial se conserva. Reasigna sus clientes a otra persona.</DialogDescription></DialogHeader>
          <Campo id="dest" label="Reasignar sus clientes a">
            <Selector id="dest" value={destino} onChange={(e) => setDestino(e.target.value)}>
              <option value="">Elige…</option>{activos.filter((u) => u.id !== baja).map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
            </Selector>
          </Campo>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBaja(null)}>Cancelar</Button>
            <BotonMantener disabled={!destino} onConfirmar={() => { cambio("Usuario desactivado", baja!, (d) => { d.usuarios.find((x) => x.id === baja)!.activo = false; d.clientes.filter((c) => c.responsable === baja).forEach((c) => { c.responsable = destino }) }, `Clientes reasignados a ${destino}`); setBaja(null) }}>Mantén pulsado para desactivar</BotonMantener>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/* ───────── UI-16 Tramos y revisión anual (CU-18, CU-19) ───────── */
export function Tramos() {
  const { datos, esSuper, usuario } = useStore()
  const cambio = useCambio()
  const [tabla, setTabla] = React.useState(datos.tramos)
  const [rev, setRev] = React.useState<string | null>(null)
  const [fact, setFact] = React.useState(""); const [fuente, setFuente] = React.useState("")
  const solape = tabla.findIndex((t, i) => i > 0 && t.desde < (tabla[i - 1].hasta ?? Infinity))
  const tramoDe = (n: number) => tabla.find((t) => n >= t.desde && (t.hasta === null || n < t.hasta))
  const r = datos.revisiones.find((x) => x.id === rev)
  const cli = r && datos.clientes.find((c) => c.id === r.cliente)
  const propuesto = fact ? tramoDe(Number(fact)) : undefined
  return (
    <div>
      <Cabecera titulo="Tramos y tarifas" sub="La cuota depende de la facturación anual del cliente. Los cambios solo afectan a lo futuro." />
      <Tabs defaultValue="tramos">
        <TabsList><TabsTrigger value="tramos">Tabla de tramos</TabsTrigger><TabsTrigger value="rev">Revisiones anuales ({datos.revisiones.filter((x) => x.estado === "PENDIENTE").length})</TabsTrigger></TabsList>
        <TabsContent value="tramos" className="mt-4 space-y-3">
          <Tabla cab={["Tramo", "Desde (€/año)", "Hasta (€/año)", "Cuota mensual"]} filas={tabla.map((t, i) => [
            t.nombre,
            ...(["desde", "hasta", "cuota"] as const).map((k) => esSuper
              ? <Input aria-label={`${k} tramo ${t.nombre}`} type="number" className="w-32" value={t[k] ?? ""} placeholder="sin límite"
                  onChange={(e) => setTabla(tabla.map((x, j) => j === i ? { ...x, [k]: e.target.value === "" ? null : Number(e.target.value) } : x))} />
              : (t[k] === null ? "sin límite" : dinero(t[k]!))),
          ])} />
          {solape > 0 && <p className="text-sm text-mal">El tramo {tabla[solape].nombre} se solapa con el {tabla[solape - 1].nombre}: ajusta los límites.</p>}
          {esSuper ? <Button disabled={solape > 0} onClick={() => cambio("Tabla de tramos guardada", "Tramos", (d) => { d.tramos = tabla }, "Efecto desde el próximo mes")}>Guardar tabla</Button>
            : <p className="text-sm text-muted-foreground">Solo el superadministrador modifica la tabla.</p>}
        </TabsContent>
        <TabsContent value="rev" className="mt-4">
          <Tabla cab={["Cliente", "Tramo actual", "Estado", ""]} filas={datos.revisiones.map((x) => {
            const c = datos.clientes.find((k) => k.id === x.cliente)!
            return [c.nombre, c.tramo ?? "—", <Estado texto={x.estado === "PENDIENTE" ? "Pendiente" : x.estado === "APROBADA" ? "Aprobada" : "Rechazada"} tono={x.estado === "PENDIENTE" ? "aviso" : "neutro"} />,
              x.estado === "PENDIENTE" && <Button size="sm" onClick={() => { setRev(x.id); setFact(""); setFuente("") }}>Revisar</Button>]
          })} />
        </TabsContent>
      </Tabs>
      <Dialog open={!!rev} onOpenChange={(o) => !o && setRev(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Revisión anual · {cli?.nombre}</DialogTitle><DialogDescription>Introduce la facturación verificada; el sistema propone el tramo.</DialogDescription></DialogHeader>
          <Campo id="rf" label="Facturación anual verificada (€)"><Input id="rf" type="number" value={fact} onChange={(e) => setFact(e.target.value)} /></Campo>
          <Campo id="rs" label="Fuente"><Input id="rs" value={fuente} onChange={(e) => setFuente(e.target.value)} placeholder="Cuentas anuales 2025" /></Campo>
          {propuesto && <p className="text-sm">Propuesta: tramo <b>{propuesto.nombre}</b>, cuota {dinero(propuesto.cuota)}/mes (actual {dinero(cli?.suscripcion?.cuota ?? 0)}).</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => { cambio("Revisión rechazada", cli!.nombre, (d) => { d.revisiones.find((x) => x.id === rev)!.estado = "RECHAZADA" }); setRev(null) }}>Rechazar</Button>
            <Button disabled={!propuesto || !fuente.trim()} onClick={() => {
              const grande = Math.abs(propuesto!.cuota - (cli!.suscripcion?.cuota ?? 0)) > (cli!.suscripcion?.cuota ?? 0) * 0.5
              cambio(grande ? "Ajuste enviado a aprobación" : "Tramo actualizado", cli!.nombre, (d) => {
                const x = d.revisiones.find((y) => y.id === rev)!; x.estado = "APROBADA"; x.facturacion = Number(fact); x.fuente = fuente
                const c = d.clientes.find((k) => k.id === cli!.id)!
                if (grande) solicitar(d, { tipo: "CAMBIO_TARIFA", factura: "", cliente: c.id, importe: propuesto!.cuota, solicitante: usuario!.id, motivo: `Cambio de tarifa de ${c.nombre} a ${dinero(propuesto!.cuota)} (tramo ${propuesto!.nombre})` })
                else { c.tramo = propuesto!.nombre; if (c.suscripcion) c.suscripcion.cuota = propuesto!.cuota }
              }, fuente, cli!.tramo, propuesto!.nombre)
              setRev(null)
            }}>Aprobar actualización</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/* ───────── UI-18 Catálogo (CU-30) ───────── */
export function Catalogo() {
  const { datos } = useStore()
  const cambio = useCambio()
  const [desc, setDesc] = React.useState(""); const [precio, setPrecio] = React.useState(""); const [cat, setCat] = React.useState("")
  return (
    <div>
      <Cabecera titulo="Catálogo" sub="Conceptos facturables y categorías. Desactivar no altera las facturas emitidas." />
      <section className="mb-4 grid gap-3 rounded-lg border bg-card p-4 sm:grid-cols-[1fr_9rem_auto] sm:items-end">
        <Campo id="cd" label="Nuevo concepto"><Input id="cd" value={desc} onChange={(e) => setDesc(e.target.value)} /></Campo>
        <Campo id="cp" label="Precio (€)"><Input id="cp" type="number" value={precio} onChange={(e) => setPrecio(e.target.value)} /></Campo>
        <Button disabled={!desc.trim() || !(Number(precio) > 0) || datos.conceptos.some((k) => k.descripcion.toLowerCase() === desc.trim().toLowerCase())}
          onClick={() => { cambio("Concepto creado", desc, (d) => { d.conceptos.push({ id: "k" + Date.now(), descripcion: desc.trim(), precio: Number(precio), iva: 21, activo: true }) }); setDesc(""); setPrecio("") }}>Añadir</Button>
      </section>
      <Tabla cab={["Concepto", "Precio", "IVA", "Activo"]} filas={datos.conceptos.map((k) => [k.descripcion, dinero(k.precio), `${k.iva} %`,
        <Switch aria-label={`Activo ${k.descripcion}`} checked={k.activo} onCheckedChange={(v) => cambio(v ? "Concepto activado" : "Concepto desactivado", k.descripcion, (d) => { d.conceptos.find((x) => x.id === k.id)!.activo = v })} />])} />
      <h2 className="mt-8 mb-3 font-semibold">Categorías</h2>
      <div className="mb-3 flex gap-2"><Input aria-label="Nueva categoría" value={cat} onChange={(e) => setCat(e.target.value)} className="max-w-xs" />
        <Button variant="outline" disabled={!cat.trim()} onClick={() => { cambio("Categoría creada", cat, (d) => { d.categorias.push({ id: "g" + Date.now(), nombre: cat.trim(), activa: true }) }); setCat("") }}>Añadir categoría</Button></div>
      <Tabla cab={["Categoría", "Activa"]} filas={datos.categorias.map((g) => [g.nombre,
        <Switch aria-label={`Activa ${g.nombre}`} checked={g.activa} onCheckedChange={(v) => cambio(v ? "Categoría activada" : "Categoría desactivada", g.nombre, (d) => { d.categorias.find((x) => x.id === g.id)!.activa = v })} />])} />
    </div>
  )
}

/* ───────── UI-15 Importaciones (CU-10, CU-32) ───────── */
export function Importaciones() {
  const { datos, usuario, esAdmin } = useStore()
  const cambio = useCambio()
  const [filas, setFilas] = React.useState<{ nombre: string; cif: string; error?: string }[] | null>(null)
  const leer = async (file: File) => {
    const texto = await file.text()
    const lineas = texto.replace(/^\uFEFF/, "").split(/\r?\n/).filter(Boolean)
    const cab = lineas.shift()?.toLowerCase().split(/[;,]/) ?? []
    const iN = cab.indexOf("nombre"), iC = cab.indexOf("nif")
    if (iN < 0 || iC < 0) { toast.error("No se puede leer el fichero: necesita las columnas «nombre» y «nif»"); return }
    const vistos = new Set<string>()
    setFilas(lineas.map((l) => {
      const v = l.split(/[;,]/); const nombre = v[iN]?.trim() ?? ""; const cif = v[iC]?.trim().toUpperCase() ?? ""
      const error = !nombre ? "Falta el nombre" : !/^[A-Z0-9]{8,15}$/.test(cif) ? "NIF no válido" : datos.clientes.some((c) => c.cif === cif) || vistos.has(cif) ? "Duplicado" : undefined
      vistos.add(cif); return { nombre, cif, error }
    }))
  }
  const validas = filas?.filter((f) => !f.error) ?? []
  return (
    <div>
      <Cabecera titulo="Importaciones" sub="Alta masiva de clientes desde CSV (columnas nombre;nif). Las facturas históricas las importa un administrador." />
      <section className="mb-6 rounded-lg border bg-card p-4">
        <Campo id="csv" label="Fichero CSV (UTF-8)"><Input id="csv" type="file" accept=".csv,text/csv" onChange={(e) => e.target.files?.[0] && leer(e.target.files[0])} /></Campo>
      </section>
      {filas && <>
        <Tabla cab={["Nombre", "NIF", "Resultado"]} filas={filas.map((f) => [f.nombre, f.cif, f.error ? <span className="text-mal">{f.error}</span> : <span className="text-bien">Válida</span>])} />
        <Button className="mt-3" disabled={!validas.length} onClick={() => {
          cambio(`Importados ${validas.length} clientes; ${filas.length - validas.length} rechazados`, "Importación CSV", (d) => validas.forEach((f, i) => d.clientes.push({
            id: "c" + Date.now() + i, nombre: f.nombre, cif: f.cif, sector: "", pais: "España", provincia: "", responsable: usuario!.id, estado: "PENDIENTE_VALIDACION",
            etiquetas: [], favorito: false, divisa: "EUR", plazo: d.config.plazoPago, razonSocial: f.nombre, direccion: "", importeHabitual: 0, suscripcion: null, creado: d.config.hoy })))
          setFilas(null)
        }}>Importar solo las válidas ({validas.length})</Button>
      </>}
      {esAdmin && (
        <section className="mt-8 rounded-lg border bg-card p-4">
          <h2 className="font-semibold">Facturas históricas (CU-32)</h2>
          <p className="mt-1 text-sm text-muted-foreground">Se marcan como migradas, conservan su numeración original y no se reenvían a los clientes.</p>
          <Button className="mt-3" variant="outline" onClick={() => cambio("Factura histórica importada", "F-2019-0001", (d) => {
            d.facturas.push({ id: "hist" + Date.now(), numero: "F-2019-" + String(d.facturas.filter((f) => f.migrada).length + 1).padStart(4, "0"), cliente: "c1", estado: "PAGADA", entrega: "ENTREGADA", emision: "2019-03-01", vencimiento: "2019-03-31", lineas: [{ concepto: "Factura migrada", cantidad: 1, precio: 900, iva: 21 }], cobrado: 1089, creadaPor: usuario!.id, migrada: true })
          })}>Importar ejemplo de factura histórica</Button>
        </section>
      )}
    </div>
  )
}

/* ───────── UI-22 Periodos (CU-44) ───────── */
export function Periodos() {
  const { datos, esSuper, usuario } = useStore()
  const cambio = useCambio()
  const [motivo, setMotivo] = React.useState(""); const [reabrir, setReabrir] = React.useState<string | null>(null)
  return (
    <div>
      <Cabecera titulo="Periodos contables" sub="Un periodo cerrado no admite facturas, rectificativas ni cobros con fecha en él." />
      <Tabla cab={["Periodo", "Estado", ""]} filas={datos.periodos.map((p) => {
        const enCurso = datos.facturas.filter((f) => (f.estado === "BORRADOR" || f.estado === "PENDIENTE_APROBACION") && (f.emision ?? datos.config.hoy).startsWith(p.id)).length
        return [p.nombre, <Estado texto={p.estado === "ABIERTO" ? "Abierto" : p.reapertura ? "Cerrado · reapertura pedida" : "Cerrado"} tono={p.estado === "ABIERTO" ? "bien" : "neutro"} />,
          p.estado === "ABIERTO"
            ? <Button size="sm" variant="outline" disabled={enCurso > 0} title={enCurso ? `${enCurso} borradores o aprobaciones en curso` : ""} onClick={() => cambio("Periodo cerrado", p.nombre, (d) => { const x = d.periodos.find((y) => y.id === p.id)!; x.estado = "CERRADO"; x.cerradoPor = usuario!.id }, "Cierre mensual", "Abierto", "Cerrado")}>{enCurso ? `No se puede cerrar (${enCurso} en curso)` : "Cerrar"}</Button>
            : p.reapertura && esSuper
              ? <Button size="sm" onClick={() => cambio("Periodo reabierto", p.nombre, (d) => { const x = d.periodos.find((y) => y.id === p.id)!; x.estado = "ABIERTO"; delete x.reapertura }, p.reapertura!.motivo, "Cerrado", "Abierto")}>Autorizar reapertura</Button>
              : !p.reapertura && <Button size="sm" variant="outline" onClick={() => { setReabrir(p.id); setMotivo("") }}>Solicitar reapertura</Button>]
      })} />
      <Dialog open={!!reabrir} onOpenChange={(o) => !o && setReabrir(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Solicitar reapertura</DialogTitle><DialogDescription>La autoriza el superadministrador.</DialogDescription></DialogHeader>
          <Campo id="mr" label="Motivo"><Textarea id="mr" value={motivo} onChange={(e) => setMotivo(e.target.value)} /></Campo>
          <DialogFooter><Button disabled={!motivo.trim()} onClick={() => { cambio("Reapertura solicitada", reabrir!, (d) => { d.periodos.find((y) => y.id === reabrir)!.reapertura = { motivo, solicitante: usuario!.id } }, motivo); setReabrir(null) }}>Enviar</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/* ───────── UI-23 Configuración (CU-46, CU-47) ───────── */
export function Configuracion() {
  const { datos, esSuper } = useStore()
  const cambio = useCambio()
  const [p, setP] = React.useState({ ...datos.config, ...datos.emisor })
  const [festivo, setFestivo] = React.useState("")
  const error = !(p.plazoPago >= 1 && p.plazoPago <= 120) ? "El plazo de pago debe estar entre 1 y 120 días" : !(p.umbralAprobacion > 0) ? "El umbral debe ser mayor que 0" : !/^[A-Z]\d{8}$/.test(p.cif) ? "CIF del emisor no válido" : ""
  return (
    <div>
      <Cabecera titulo="Configuración" sub="Los cambios se aplican desde ahora y quedan auditados." />
      <Tabs defaultValue="param">
        <TabsList><TabsTrigger value="param">Parámetros y emisor</TabsTrigger><TabsTrigger value="alertas">Alertas</TabsTrigger><TabsTrigger value="cal">Calendario laboral</TabsTrigger></TabsList>
        <TabsContent value="param" className="mt-4">
          <fieldset disabled={!esSuper} className="grid max-w-2xl gap-4 rounded-lg border bg-card p-4 sm:grid-cols-2">
            <Campo id="pp" label="Plazo de pago por defecto (días)"><Input id="pp" type="number" value={p.plazoPago} onChange={(e) => setP({ ...p, plazoPago: Number(e.target.value) })} /></Campo>
            <Campo id="pu" label="Umbral de aprobación (€)"><Input id="pu" type="number" value={p.umbralAprobacion} onChange={(e) => setP({ ...p, umbralAprobacion: Number(e.target.value) })} /></Campo>
            <div className="sm:col-span-2"><Campo id="prc" label="Calendario de recordatorios"><Input id="prc" value={p.recordatorios} onChange={(e) => setP({ ...p, recordatorios: e.target.value })} /></Campo></div>
            <Campo id="prs" label="Razón social del emisor"><Input id="prs" value={p.razonSocial} onChange={(e) => setP({ ...p, razonSocial: e.target.value })} /></Campo>
            <Campo id="pci" label="CIF del emisor"><Input id="pci" value={p.cif} onChange={(e) => setP({ ...p, cif: e.target.value.toUpperCase() })} /></Campo>
            {error && <p className="text-sm text-mal sm:col-span-2">{error}</p>}
            {esSuper ? <Button className="w-fit" disabled={!!error} onClick={() => cambio("Configuración guardada", "Parámetros", (d) => {
              d.config = { ...d.config, plazoPago: p.plazoPago, umbralAprobacion: p.umbralAprobacion, recordatorios: p.recordatorios }
              d.emisor = { razonSocial: p.razonSocial, cif: p.cif, direccion: p.direccion }
            }, "—", `umbral ${datos.config.umbralAprobacion}`, `umbral ${p.umbralAprobacion}`)}>Revisar y confirmar</Button>
              : <p className="text-sm text-muted-foreground sm:col-span-2">Solo el superadministrador cambia estos parámetros.</p>}
          </fieldset>
        </TabsContent>
        <TabsContent value="alertas" className="mt-4">
          <Tabla cab={["Regla", "Parámetro", "Activa"]} filas={datos.reglas.map((r) => [r.condicion,
            <Input aria-label={`Parámetro ${r.condicion}`} className="w-32" defaultValue={r.parametro} onBlur={(e) => e.target.value !== r.parametro && cambio("Regla modificada", r.condicion, (d) => { d.reglas.find((x) => x.id === r.id)!.parametro = e.target.value }, "—", r.parametro, e.target.value)} />,
            <Switch aria-label={`Activa ${r.condicion}`} checked={r.activa} onCheckedChange={(v) => cambio(v ? "Regla activada" : "Regla desactivada", r.condicion, (d) => { d.reglas.find((x) => x.id === r.id)!.activa = v })} />])} />
        </TabsContent>
        <TabsContent value="cal" className="mt-4">
          <p className="mb-3 text-sm text-muted-foreground">Los envíos que caen en festivo pasan al siguiente día laborable.</p>
          <div className="mb-3 flex gap-2"><Input type="date" aria-label="Festivo" value={festivo} onChange={(e) => setFestivo(e.target.value)} className="w-44" />
            <Button variant="outline" disabled={!festivo || datos.festivos.includes(festivo)} onClick={() => { cambio("Festivo añadido", festivo, (d) => { d.festivos.push(festivo); d.festivos.sort() }); setFestivo("") }}>Añadir festivo</Button></div>
          <ul className="flex flex-wrap gap-2">{datos.festivos.map((f) => <li key={f} className="rounded-full border bg-card px-3 py-1 text-sm">{fecha(f)} <button aria-label={`Quitar ${f}`} className="ml-1 text-muted-foreground" onClick={() => cambio("Festivo quitado", f, (d) => { d.festivos = d.festivos.filter((x) => x !== f) })}>×</button></li>)}</ul>
        </TabsContent>
      </Tabs>
    </div>
  )
}

/* ───────── UI-24 Plantillas (CU-48) ───────── */
const VARIABLES = ["contacto.nombre", "factura.numero", "factura.total", "factura.vencimiento", "cliente.nombre"]
export function Plantillas() {
  const { datos } = useStore()
  const [sel, setSel] = React.useState(datos.plantillas[0]?.id)
  const t = datos.plantillas.find((x) => x.id === sel)!
  return <EditorPlantilla key={`${t.id}-${t.activa}`} t={t} sel={sel} setSel={setSel} />
}
function EditorPlantilla({ t, sel, setSel }: { t: Datos["plantillas"][number]; sel: string; setSel: (s: string) => void }) {
  const { datos, usuario } = useStore()
  const cambio = useCambio()
  const [asunto, setAsunto] = React.useState(t.asunto); const [texto, setTexto] = React.useState(t.texto)
  const malas = [...(asunto + texto).matchAll(/\{\{\s*([^}]+?)\s*\}\}/g)].map((m) => m[1]).filter((v) => !VARIABLES.includes(v))
  return (
    <div>
      <Cabecera titulo="Plantillas de comunicación" sub="Cada activación crea una versión nueva; se puede volver a una anterior." />
      <div className="grid gap-6 lg:grid-cols-[16rem_1fr]">
        <ul className="space-y-1">{datos.plantillas.map((x) => <li key={x.id}><button onClick={() => setSel(x.id)} className={`w-full rounded-md px-3 py-2 text-left text-sm ${x.id === sel ? "bg-accent font-medium" : "hover:bg-muted"}`}>{x.nombre}<span className="block text-xs text-muted-foreground">{x.idioma} · v{x.activa}</span></button></li>)}</ul>
        <section className="space-y-4 rounded-lg border bg-card p-4">
          <Campo id="pa" label="Asunto"><Input id="pa" value={asunto} onChange={(e) => setAsunto(e.target.value)} /></Campo>
          <Campo id="pt" label="Texto"><Textarea id="pt" rows={5} value={texto} onChange={(e) => setTexto(e.target.value)} /></Campo>
          <p className="text-xs text-muted-foreground">Variables: {VARIABLES.map((v) => `{{${v}}}`).join(" ")}</p>
          {malas.length > 0 && <p className="text-sm text-mal">Variable no reconocida: {malas.join(", ")}</p>}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => toast.success(`Prueba enviada a ${usuario!.email}`)}>Enviar prueba a mi correo</Button>
            <Button disabled={malas.length > 0} onClick={() => cambio("Plantilla activada", t.nombre, (d) => {
              const x = d.plantillas.find((y) => y.id === t.id)!; const v = Math.max(...x.versiones.map((y) => y.version)) + 1
              x.versiones.push({ version: v, fecha: d.config.hoy, asunto, texto }); x.activa = v; x.asunto = asunto; x.texto = texto
            }, "—", `v${t.activa}`)}>Activar</Button>
          </div>
          <h3 className="pt-2 text-sm font-semibold">Versiones</h3>
          <ul className="space-y-1 text-sm">{[...t.versiones].reverse().map((v) => <li key={v.version} className="flex items-center justify-between gap-2">
            <span>v{v.version} · {fecha(v.fecha)} {v.version === t.activa && <Estado texto="Activa" tono="bien" />}</span>
            {v.version !== t.activa && <Button size="sm" variant="ghost" onClick={() => cambio("Versión restaurada", t.nombre, (d) => { const x = d.plantillas.find((y) => y.id === t.id)!; x.activa = v.version; x.asunto = v.asunto; x.texto = v.texto }, "—", `v${t.activa}`, `v${v.version}`)}>Restaurar</Button>}
          </li>)}</ul>
        </section>
      </div>
    </div>
  )
}

/* ───────── UI-25 Auditoría (CU-49), solo lectura ───────── */
export function AuditoriaVista() {
  const { datos } = useStore()
  const [q, setQ] = React.useState(""); const [u, setU] = React.useState("")
  const filas = datos.auditoria.filter((a) => (!u || a.usuario === u) && (!q || `${a.accion} ${a.entidad} ${a.motivo}`.toLowerCase().includes(q.toLowerCase())))
  return (
    <div>
      <Cabecera titulo="Auditoría" sub="Registro de solo lectura: nadie puede modificarlo ni borrarlo." />
      <div className="mb-4 flex flex-wrap gap-2">
        <Input aria-label="Buscar acción o entidad" placeholder="Acción, entidad o motivo" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs" />
        <Selector aria-label="Usuario" value={u} onChange={(e) => setU(e.target.value)} style={{ width: "14rem" }}>
          <option value="">Todos los usuarios</option><option value="sistema">Sistema</option>{datos.usuarios.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
        </Selector>
      </div>
      <Tabla vacio="No hay registros con estos filtros" cab={["Fecha", "Usuario", "Acción", "Entidad", "Motivo", "Antes → después"]} filas={filas.map((a) => [
        a.fecha, datos.usuarios.find((x) => x.id === a.usuario)?.nombre ?? a.usuario, a.accion, a.entidad, a.motivo, a.antes || a.despues ? `${a.antes ?? "—"} → ${a.despues ?? "—"}` : "—"])} />
    </div>
  )
}

/* ───────── UI-26 Salud y copias (CU-50, CU-51) ───────── */
export function Salud() {
  const { datos } = useStore()
  const cambio = useCambio()
  const [copia, setCopia] = React.useState<string | null>(null); const [entorno, setEntorno] = React.useState("pruebas")
  const c = datos.copias.find((x) => x.id === copia)
  return (
    <div>
      <Cabecera titulo="Salud y copias" sub="Ejecuciones automáticas, conectores y copias de seguridad" />
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        {[["Cola de envíos", "0 pendientes · 1 fallido"], ["Conector bancario", "Operativo"], ["Pasarela de correo", "Degradado: reintentando"]].map(([k, v]) => (
          <div key={k} className="rounded-lg border bg-card p-4"><div className="text-sm text-muted-foreground">{k}</div><div className="mt-1 font-semibold">{v}</div></div>))}
      </div>
      <h2 className="mb-3 font-semibold">Ejecuciones automáticas</h2>
      <Tabla cab={["Fecha", "Tarea", "Resultado", "Motivo"]} filas={datos.ejecuciones.map((e) => [fecha(e.fecha), e.tarea,
        <Estado texto={e.resultado === "CORRECTA" ? "Correcta" : "Con errores"} tono={e.resultado === "CORRECTA" ? "bien" : "mal"} />,
        e.motivo ? <Link className="text-primary hover:underline" to="/incidencias">{e.motivo}</Link> : "—"])} />
      <h2 className="mt-8 mb-3 font-semibold">Copias de seguridad</h2>
      <Tabla cab={["Fecha", "Integridad", ""]} filas={datos.copias.map((x) => [fecha(x.fecha),
        <Estado texto={x.estado === "VERIFICADA" ? "Verificada" : "No supera la verificación"} tono={x.estado === "VERIFICADA" ? "bien" : "mal"} />,
        <Button size="sm" variant="outline" onClick={() => setCopia(x.id)}>Restaurar</Button>])} />
      <Dialog open={!!copia} onOpenChange={(o) => !o && setCopia(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Restaurar copia del {fecha(c?.fecha ?? null)}</DialogTitle>
            <DialogDescription>{c?.estado === "DANADA" ? "La copia no supera la verificación de integridad: no se ha tocado nada. Elige otra copia." : "Elige dónde restaurarla. La operación queda auditada."}</DialogDescription></DialogHeader>
          {c?.estado === "VERIFICADA" && <Campo id="ent" label="Entorno"><Selector id="ent" value={entorno} onChange={(e) => setEntorno(e.target.value)}><option value="pruebas">Pruebas</option><option value="produccion">Producción</option></Selector></Campo>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setCopia(null)}>Cerrar</Button>
            {c?.estado === "VERIFICADA" && (entorno === "produccion"
              ? <BotonMantener onConfirmar={() => { cambio("Copia restaurada en producción", `Copia ${c.fecha}`, () => {}, "Restauración manual"); setCopia(null) }}>Mantén pulsado para restaurar en producción</BotonMantener>
              : <Button onClick={() => { cambio("Copia restaurada en pruebas", `Copia ${c.fecha}`, () => {}, "Restauración manual"); setCopia(null) }}>Restaurar en pruebas</Button>)}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
