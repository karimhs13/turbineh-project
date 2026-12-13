// Pantallas operativas nuevas: UI-19 Presupuestos, UI-21 Informes, UI-17 Más acciones de factura, suscripción de UI-06 y UI-14 Fusionar.
import * as React from "react"
import { Link, useNavigate } from "react-router"
import { MoreHorizontal } from "lucide-react"
import { toast } from "sonner"
import { useCartera, useStore } from "@/data/store"
import { dinero, descargarCSV, diasEntre, fecha, pendiente, redondear, total } from "@/lib/negocio"
import { auditar, periodoCerrado, solicitar } from "@/lib/acciones"
import { BotonDescarga, Cabecera, Estado } from "@/components/comun"
import { Tabla, Campo, Selector } from "@/pages/admin"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import type { Cliente, Factura, TipoAprobacion } from "@/data/types"

/* ───────── UI-19 Presupuestos (CU-31) ───────── */
const EST_PRE = { PENDIENTE: { texto: "Pendiente", tono: "aviso" }, ACEPTADO: { texto: "Aceptado", tono: "bien" }, RECHAZADO: { texto: "Rechazado", tono: "neutro" } } as const
export function Presupuestos() {
  const { datos, actualizar, usuario } = useStore()
  const c = useCartera()
  const ir = useNavigate()
  const [nuevo, setNuevo] = React.useState(false)
  const [cli, setCli] = React.useState(""); const [concepto, setConcepto] = React.useState(""); const [importe, setImporte] = React.useState("")
  const [resp, setResp] = React.useState<{ id: string; ok: boolean } | null>(null); const [evid, setEvid] = React.useState("")
  const lista = datos.presupuestos.filter((p) => c.ids.has(p.cliente))
  return (
    <div>
      <Cabecera titulo="Presupuestos" sub="Solo un presupuesto aceptado se convierte en factura."><Button onClick={() => setNuevo(true)}>Nuevo presupuesto</Button></Cabecera>
      <Tabla vacio="No hay presupuestos en tu cartera" cab={["Fecha", "Cliente", "Concepto", "Importe", "Estado", ""]} filas={lista.map((p) => [
        fecha(p.fecha), datos.clientes.find((x) => x.id === p.cliente)?.nombre, p.lineas[0]?.concepto, dinero(total(p)), <Estado {...EST_PRE[p.estado]} />,
        <div className="flex flex-wrap gap-2">
          {p.estado === "PENDIENTE" && <>
            <Button size="sm" variant="outline" onClick={() => { setResp({ id: p.id, ok: true }); setEvid("") }}>Registrar aceptación</Button>
            <Button size="sm" variant="outline" onClick={() => { setResp({ id: p.id, ok: false }); setEvid("") }}>Registrar rechazo</Button></>}
          {p.estado === "ACEPTADO" && !p.factura && <Button size="sm" onClick={() => {
            const id = "f" + Date.now()
            actualizar((d) => { d.facturas.push({ id, numero: null, cliente: p.cliente, estado: "BORRADOR", entrega: null, emision: null, vencimiento: null, lineas: structuredClone(p.lineas), cobrado: 0, creadaPor: usuario!.id, presupuesto: p.id }); d.presupuestos.find((x) => x.id === p.id)!.factura = id })
            toast.success("Borrador creado a partir del presupuesto"); ir(`/facturas/${id}`)
          }}>Convertir en factura puntual</Button>}
          {p.factura && <Link className="text-sm text-primary hover:underline" to={`/facturas/${p.factura}`}>Ver factura</Link>}
        </div>])} />
      <Dialog open={nuevo} onOpenChange={setNuevo}>
        <DialogContent>
          <DialogHeader><DialogTitle>Nuevo presupuesto</DialogTitle><DialogDescription>Queda pendiente hasta que registres la respuesta del cliente.</DialogDescription></DialogHeader>
          <Campo id="pc" label="Cliente"><Selector id="pc" value={cli} onChange={(e) => setCli(e.target.value)}><option value="">Elige…</option>{c.clientes.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</Selector></Campo>
          <Campo id="pco" label="Concepto"><Input id="pco" value={concepto} onChange={(e) => setConcepto(e.target.value)} /></Campo>
          <Campo id="pim" label="Importe sin IVA (€)"><Input id="pim" type="number" value={importe} onChange={(e) => setImporte(e.target.value)} /></Campo>
          <DialogFooter><Button disabled={!cli || !concepto.trim() || !(Number(importe) > 0)} onClick={() => {
            actualizar((d) => { d.presupuestos.unshift({ id: "pr" + Date.now(), cliente: cli, fecha: d.config.hoy, estado: "PENDIENTE", lineas: [{ concepto: concepto.trim(), cantidad: 1, precio: Number(importe), iva: 21 }] }) })
            toast.success("Presupuesto registrado"); setNuevo(false); setCli(""); setConcepto(""); setImporte("")
          }}>Guardar</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!resp} onOpenChange={(o) => !o && setResp(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{resp?.ok ? "Registrar aceptación" : "Registrar rechazo"}</DialogTitle><DialogDescription>Adjunta la evidencia de la respuesta del cliente.</DialogDescription></DialogHeader>
          <Campo id="ev" label="Evidencia (nombre del documento o correo)"><Input id="ev" value={evid} onChange={(e) => setEvid(e.target.value)} /></Campo>
          <DialogFooter><Button disabled={!evid.trim()} onClick={() => {
            actualizar((d) => { const p = d.presupuestos.find((x) => x.id === resp!.id)!; p.estado = resp!.ok ? "ACEPTADO" : "RECHAZADO"; p.evidencia = evid.trim() })
            toast.success(resp!.ok ? "Aceptación registrada" : "Rechazo registrado"); setResp(null)
          }}>Guardar</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/* ───────── UI-21 Informes y paquete para la gestoría (CU-43, CU-45) ───────── */
export function Informes() {
  const { datos, usuario, esAdmin, actualizar } = useStore()
  const c = useCartera()
  const [tipo, setTipo] = React.useState("pendientes"); const [periodo, setPeriodo] = React.useState(datos.periodos.find((p) => p.estado === "CERRADO")?.id ?? "")
  const mias = datos.exportaciones.filter((e) => e.usuario === usuario!.id)
  const generar = () => {
    const nombre = (x: Factura) => datos.clientes.find((k) => k.id === x.cliente)?.nombre ?? ""
    const filas: (string | number)[][] = tipo === "pendientes"
      ? [["Factura", "Cliente", "Vence", "Pendiente"], ...c.facturas.filter((f) => pendiente(f) > 0).map((f) => [f.numero!, nombre(f), f.vencimiento ?? "", pendiente(f)])]
      : [["Cliente", "NIF", "Estado", "Responsable"], ...c.clientes.map((k) => [k.nombre, k.cif, k.estado, datos.usuarios.find((u) => u.id === k.responsable)?.nombre ?? ""])]
    descargarCSV(`informe-${tipo}.csv`, filas)
    actualizar((d) => { d.exportaciones.unshift({ usuario: usuario!.id, fecha: d.config.hoy, pantalla: `Informe ${tipo}`, filas: filas.length - 1, formato: "CSV" }); auditar(d, usuario!.id, "Exportación", `Informe ${tipo}`, `${filas.length - 1} filas`) })
    toast.success("Informe generado")
  }
  const delPeriodo = datos.facturas.filter((f) => f.emision?.startsWith(periodo))
  return (
    <div>
      <Cabecera titulo="Informes" sub="Solo se exportan los datos de tu cartera; cada exportación queda registrada." />
      <section className="mb-6 grid max-w-2xl gap-3 rounded-lg border bg-card p-4 sm:grid-cols-[1fr_auto] sm:items-end">
        <Campo id="it" label="Informe"><Selector id="it" value={tipo} onChange={(e) => setTipo(e.target.value)}><option value="pendientes">Facturas pendientes de cobro</option><option value="clientes">Clientes</option></Selector></Campo>
        <BotonDescarga onClick={generar}>Generar CSV</BotonDescarga>
      </section>
      <h2 className="mb-3 font-semibold">Mis exportaciones</h2>
      <Tabla vacio="Todavía no has exportado nada" cab={["Fecha", "Informe", "Filas", "Formato", "Estado"]} filas={mias.map((e) => [fecha(e.fecha), e.pantalla, e.filas, e.formato, <Estado texto="Completado" tono="bien" />])} />
      {esAdmin && (
        <section className="mt-8 rounded-lg border bg-card p-4">
          <h2 className="font-semibold">Paquete para la gestoría (CU-45)</h2>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <Campo id="gp" label="Periodo"><Selector id="gp" value={periodo} onChange={(e) => setPeriodo(e.target.value)} style={{ width: "14rem" }}>{datos.periodos.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</Selector></Campo>
            <BotonDescarga disabled={!delPeriodo.length} hecho="Paquete generado" onClick={() => {
              const nom = datos.periodos.find((p) => p.id === periodo)!.nombre
              descargarCSV(`gestoria-${periodo}.csv`, [["Factura", "Fecha", "Cliente", "NIF", "Base", "Total", "Estado"], ...delPeriodo.map((f) => { const k = datos.clientes.find((x) => x.id === f.cliente)!; return [f.numero!, f.emision!, k.razonSocial, k.cif, redondear(total(f) / 1.21), total(f), f.estado] })])
              actualizar((d) => { const v = d.paquetes.filter((p) => p.periodo === nom).length + 1; d.paquetes.unshift({ id: "pk" + Date.now(), periodo: nom, version: v, fecha: d.config.hoy }); auditar(d, usuario!.id, "Paquete de gestoría generado", nom, `versión ${v}`) })
              toast.success("Paquete generado")
            }}>Generar paquete</BotonDescarga>
          </div>
          {!delPeriodo.length && <p className="mt-2 text-sm text-muted-foreground">Un periodo sin facturas no genera paquete.</p>}
          <ul className="mt-3 text-sm text-muted-foreground">{datos.paquetes.map((p) => <li key={p.id}>{p.periodo} · versión {p.version} · {fecha(p.fecha)}</li>)}</ul>
        </section>
      )}
    </div>
  )
}

/* ───────── UI-17 Más acciones de una factura emitida (CU-28, CU-34, CU-37) ───────── */
const ACCION: Record<string, { t: string; tipo?: TipoAprobacion }> = {
  rect: { t: "Rectificar", tipo: "RECTIFICACION" }, anular: { t: "Anular", tipo: "ANULACION" }, incob: { t: "Declarar incobrable", tipo: "INCOBRABLE" }, pausa: { t: "Pausar recordatorios" },
}
export function MasAcciones({ f }: { f: Factura }) {
  const { datos, usuario, esAdmin, actualizar } = useStore()
  const [acc, setAcc] = React.useState<string | null>(null)
  const [motivo, setMotivo] = React.useState(""); const [importe, setImporte] = React.useState(""); const [revision, setRevision] = React.useState(""); const [tipoPausa, setTipoPausa] = React.useState<"EN_DISPUTA" | "SEGUIMIENTO_PAUSADO">("EN_DISPUTA")
  const cerrado = periodoCerrado(datos, f.emision)
  const yaPedida = datos.aprobaciones.some((a) => a.factura === f.id && a.estado === "PENDIENTE")
  const permisoPausa = esAdmin || datos.usuarios.find((u) => u.id === usuario!.id)?.pausarRecordatorios
  if (!f.numero || !["EMITIDA", "VENCIDA"].includes(f.estado)) return null
  const abrir = (k: string) => { setAcc(k); setMotivo(""); setImporte(String(total(f))); setRevision("") }
  const enviar = () => {
    if (acc === "pausa") {
      actualizar((d) => { d.facturas.find((x) => x.id === f.id)!.recordatorios = { estado: tipoPausa, motivo, revision }; auditar(d, usuario!.id, "Recordatorios pausados", f.numero!, motivo) })
      toast.success("Recordatorios pausados")
    } else {
      actualizar((d) => solicitar(d, { tipo: ACCION[acc!].tipo, factura: f.id, solicitante: usuario!.id, motivo: `${ACCION[acc!].t} ${f.numero}: ${motivo}`, importe: acc === "rect" ? Number(importe) : undefined }))
      toast.success("Solicitud enviada: la resuelve otro administrador")
    }
    setAcc(null)
  }
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button variant="outline"><MoreHorizontal /> Más acciones</Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {f.recordatorios
            ? <DropdownMenuItem onSelect={() => { actualizar((d) => { delete d.facturas.find((x) => x.id === f.id)!.recordatorios; auditar(d, usuario!.id, "Recordatorios reanudados", f.numero!) }); toast.success("Recordatorios reanudados") }}>Reanudar recordatorios</DropdownMenuItem>
            : <DropdownMenuItem disabled={!permisoPausa} onSelect={() => abrir("pausa")}>Pausar recordatorios{!permisoPausa && " (sin permiso)"}</DropdownMenuItem>}
          {esAdmin && (["rect", "anular", "incob"] as const).map((k) => (
            <DropdownMenuItem key={k} disabled={cerrado || yaPedida || (k === "incob" && f.estado !== "VENCIDA")} onSelect={() => abrir(k)}>{ACCION[k].t}</DropdownMenuItem>))}
          {esAdmin && (cerrado || yaPedida) && <p className="px-2 py-1.5 text-xs text-muted-foreground">{cerrado ? "El periodo está cerrado: solo el superadministrador puede reabrirlo." : "Ya hay una solicitud pendiente."}</p>}
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={!!acc} onOpenChange={(o) => !o && setAcc(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{acc && ACCION[acc].t} {f.numero}</DialogTitle>
            <DialogDescription>{acc === "pausa" ? "Las alertas internas siguen activas; la factura conserva su saldo pendiente." : "Necesita la autorización de otro administrador. La factura original nunca se modifica."}</DialogDescription></DialogHeader>
          {acc === "pausa" && <Campo id="tp" label="Tipo"><Selector id="tp" value={tipoPausa} onChange={(e) => setTipoPausa(e.target.value as typeof tipoPausa)}><option value="EN_DISPUTA">En disputa</option><option value="SEGUIMIENTO_PAUSADO">Seguimiento pausado</option></Selector></Campo>}
          {acc === "rect" && <Campo id="ri" label="Nuevo total correcto (€)"><Input id="ri" type="number" value={importe} onChange={(e) => setImporte(e.target.value)} /></Campo>}
          <Campo id="am" label="Motivo (obligatorio)"><Textarea id="am" value={motivo} onChange={(e) => setMotivo(e.target.value)} /></Campo>
          {acc === "pausa" && <Campo id="rv" label="Fecha de revisión"><Input id="rv" type="date" value={revision} onChange={(e) => setRevision(e.target.value)} /></Campo>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setAcc(null)}>Cancelar</Button>
            <Button disabled={!motivo.trim() || (acc === "pausa" && !revision) || (acc === "rect" && !(Number(importe) >= 0))} onClick={enviar}>{acc === "pausa" ? "Pausar" : "Solicitar autorización"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

/* ───────── UI-06 Suscripción: configurar, prorrateo, pausar y reanudar (CU-14, CU-15, CU-16) ───────── */
export function Suscripcion({ x }: { x: Cliente }) {
  const { datos, usuario, actualizar } = useStore()
  const tramo = datos.tramos.find((t) => t.nombre === x.tramo) ?? datos.tramos[0]
  const [plan, setPlan] = React.useState(x.suscripcion?.plan ?? "Mantenimiento mensual")
  const [cuota, setCuota] = React.useState(String(x.suscripcion?.cuota ?? tramo.cuota))
  const [inicio, setInicio] = React.useState(datos.config.hoy)
  const [pMotivo, setPMotivo] = React.useState(""); const [pHasta, setPHasta] = React.useState("")
  const facturacion = datos.contactos.some((p) => p.cliente === x.id && /factur/i.test(p.rol))
  const bloqueo = !x.direccion ? "Falta la dirección fiscal" : !facturacion ? "Falta un contacto de facturación" : ""
  // Prorrateo (FR-28): días desde el inicio hasta fin de mes sobre los días del mes.
  const [a, m] = inicio.split("-").map(Number); const diasMes = new Date(a, m, 0).getDate()
  const dias = diasEntre(inicio, `${inicio.slice(0, 7)}-${String(diasMes).padStart(2, "0")}`) + 1
  const primera = redondear((Number(cuota) * dias) / diasMes)
  const fueraUmbral = Number(cuota) < tramo.cuota * 0.8
  const cambiar = (fn: (k: Cliente) => void, msg: string) => { actualizar((d) => { fn(d.clientes.find((k) => k.id === x.id)!); d.historial.push({ cliente: x.id, fecha: d.config.hoy, texto: msg }); auditar(d, usuario!.id, msg, x.nombre) }); toast.success(msg) }
  const s = x.suscripcion
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="space-y-3 rounded-lg border bg-card p-4">
        <h3 className="font-semibold">{s ? "Modificar suscripción" : "Configurar suscripción"}</h3>
        <Campo id="sp" label="Plan"><Input id="sp" value={plan} onChange={(e) => setPlan(e.target.value)} /></Campo>
        <Campo id="sc" label={`Cuota mensual (€) · sugerida por el tramo ${tramo.nombre}: ${dinero(tramo.cuota)}`}><Input id="sc" type="number" value={cuota} onChange={(e) => setCuota(e.target.value)} /></Campo>
        <Campo id="si" label="Fecha de inicio"><Input id="si" type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} /></Campo>
        <p className="rounded-md bg-muted p-3 text-sm">Primera cuota: {dias} de {diasMes} días × {dinero(Number(cuota))} / {diasMes} = <b className="num">{dinero(primera)}</b></p>
        {bloqueo && <p className="text-sm text-mal">No se puede activar la suscripción: {bloqueo}.</p>}
        {fueraUmbral && <p className="text-sm text-aviso-texto">Descuento superior al 20 % de la tarifa: quedará pendiente de aprobación.</p>}
        <Button disabled={!!bloqueo || !plan.trim() || !(Number(cuota) > 0)} onClick={() => {
          if (fueraUmbral) { actualizar((d) => solicitar(d, { tipo: "CAMBIO_TARIFA", factura: "", cliente: x.id, importe: Number(cuota), solicitante: usuario!.id, motivo: `Cuota de ${x.nombre} a ${dinero(Number(cuota))} (tarifa ${dinero(tramo.cuota)})` })); toast.success("Enviada a aprobación"); return }
          cambiar((k) => { k.suscripcion = { plan: plan.trim(), cuota: Number(cuota), estado: "ACTIVA", desde: inicio }}, `Suscripción ${s ? "modificada" : "configurada"}: ${plan.trim()} ${dinero(Number(cuota))}/mes`)
        }}>Confirmar suscripción</Button>
      </section>
      {s && (
        <section className="space-y-3 rounded-lg border bg-card p-4">
          <h3 className="font-semibold">{s.estado === "PAUSADA" ? "Suscripción pausada" : "Pausar suscripción"}</h3>
          {s.estado === "PAUSADA" ? <>
            <p className="text-sm text-muted-foreground">{s.pausa ? `${s.pausa.motivo} · hasta ${fecha(s.pausa.hasta)}. ` : ""}Durante la pausa no se generan mensualidades; las facturas emitidas siguen su cobro.</p>
            <Button onClick={() => cambiar((k) => { k.suscripcion!.estado = "ACTIVA"; delete k.suscripcion!.pausa }, "Suscripción reanudada")}>Reanudar</Button>
          </> : <>
            <Campo id="pm" label="Motivo"><Input id="pm" value={pMotivo} onChange={(e) => setPMotivo(e.target.value)} /></Campo>
            <Campo id="ph" label="Fecha prevista de reanudación"><Input id="ph" type="date" value={pHasta} onChange={(e) => setPHasta(e.target.value)} /></Campo>
            <Button variant="outline" disabled={!pMotivo.trim() || !pHasta || pHasta <= datos.config.hoy} onClick={() => cambiar((k) => { k.suscripcion!.estado = "PAUSADA"; k.suscripcion!.pausa = { motivo: pMotivo.trim(), desde: datos.config.hoy, hasta: pHasta } }, `Suscripción pausada: ${pMotivo.trim()}`)}>Pausar</Button>
          </>}
        </section>
      )}
    </div>
  )
}

/* ───────── UI-14 Fusionar o reactivar un duplicado (CU-07) ───────── */
export function Duplicados({ x }: { x: Cliente }) {
  const { datos, usuario, actualizar } = useStore()
  const ir = useNavigate()
  const [otro, setOtro] = React.useState("")
  const candidatos = datos.clientes.filter((k) => k.id !== x.id && (k.cif === x.cif || k.nombre.split(" ")[0] === x.nombre.split(" ")[0]))
  const fusionar = () => {
    const o = datos.clientes.find((k) => k.id === otro)!
    actualizar((d) => {
      d.facturas.filter((f) => f.cliente === o.id).forEach((f) => { f.cliente = x.id })
      d.contactos.filter((p) => p.cliente === o.id).forEach((p) => { p.cliente = x.id })
      d.historial.filter((h) => h.cliente === o.id).forEach((h) => { h.cliente = x.id })
      d.clientes = d.clientes.filter((k) => k.id !== o.id)
      d.historial.push({ cliente: x.id, fecha: d.config.hoy, texto: `Fusionado con ${o.nombre} (${o.cif})` })
      auditar(d, usuario!.id, "Fusión de clientes", x.nombre, `Absorbe ${o.nombre}`)
    })
    toast.success("Fichas fusionadas: las facturas emitidas no cambian"); ir(`/clientes/${x.id}`)
  }
  return (
    <section className="space-y-3 rounded-lg border bg-card p-4">
      <p className="text-sm text-muted-foreground">Une otra ficha a esta (que se conserva como principal). Se mueven sus facturas, contactos e historial.</p>
      <Campo id="dup" label="Ficha que se absorbe"><Selector id="dup" value={otro} onChange={(e) => setOtro(e.target.value)}><option value="">Elige…</option>
        {(candidatos.length ? candidatos : datos.clientes.filter((k) => k.id !== x.id)).map((k) => <option key={k.id} value={k.id}>{k.nombre} · {k.cif}</option>)}</Selector></Campo>
      <Button disabled={!otro} onClick={fusionar}>Confirmar fusión</Button>
      {x.estado === "INACTIVO" && <Button variant="outline" onClick={() => { actualizar((d) => { d.clientes.find((k) => k.id === x.id)!.estado = "ACTIVO"; auditar(d, usuario!.id, "Cliente reactivado", x.nombre) }); toast.success("Cliente reactivado") }}>Reactivar esta ficha</Button>}
    </section>
  )
}
