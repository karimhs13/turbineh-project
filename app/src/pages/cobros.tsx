import * as React from "react"
import { Link, useNavigate, useParams } from "react-router"
import { ArrowLeft } from "lucide-react"
import { toast } from "sonner"
import { useCartera, useStore } from "@/data/store"
import { dinero, fecha, pendiente, redondear } from "@/lib/negocio"
import { Cabecera, Estado, Vacio } from "@/components/comun"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable"
import { useIsMobile } from "@/hooks/use-mobile"
import type { Cobro } from "@/data/types"

function Detalle({ m }: { m: Cobro }) {
  const { datos, usuario, actualizar } = useStore()
  const c = useCartera()
  const [elegida, setElegida] = React.useState(m.candidatas.length === 1 ? m.candidatas[0] : "")
  React.useEffect(() => setElegida(m.candidatas.length === 1 ? m.candidatas[0] : ""), [m.id, m.candidatas])
  const fac = (id: string) => datos.facturas.find((f) => f.id === id)!
  const nombre = (id: string) => datos.clientes.find((x) => x.id === id)?.nombre
  const otras = c.facturas.filter((f) => f.numero && pendiente(f) > 0 && !m.candidatas.includes(f.id))

  const asignar = () => {
    const f = fac(elegida)
    const dif = redondear(m.importe - pendiente(f))
    actualizar((d) => {
      const x = d.facturas.find((y) => y.id === f.id)!
      const mm = d.cobros.find((y) => y.id === m.id)!
      x.cobrado = redondear(x.cobrado + m.importe)
      if (dif >= 0) x.estado = "PAGADA"
      mm.estado = "CONCILIADO"; mm.factura = f.id; mm.motivo = ""
      d.historial.push({ cliente: f.cliente, fecha: d.config.hoy, texto: `Cobro de ${dinero(m.importe)} asignado a ${f.numero} por ${usuario!.nombre}` })
      // Pago parcial o de más: queda constancia como incidencia para revisarlo.
      if (dif !== 0) d.incidencias.push({
        id: "i" + Date.now(), tipo: dif < 0 ? "Pago parcial" : "Pago de más", cliente: f.cliente, factura: f.id, prioridad: "MEDIA", estado: "ABIERTA", fecha: d.config.hoy,
        descripcion: dif < 0 ? `Faltan ${dinero(-dif)} para saldar ${f.numero}.` : `Se han cobrado ${dinero(dif)} de más en ${f.numero}. Decide si se devuelven o quedan a cuenta.`,
      })
    })
    toast.success(dif === 0 ? `${f.numero} cobrada` : `Cobro asignado. Se ha abierto una incidencia por la diferencia de ${dinero(Math.abs(dif))}.`)
  }

  const Opcion = ({ id }: { id: string }) => {
    const f = fac(id)
    const dif = redondear(m.importe - pendiente(f))
    return (
      <label htmlFor={`c-${id}`} className={cn("flex cursor-pointer items-center gap-3 rounded-lg border bg-card px-4 py-3 transition-[border-color,box-shadow] duration-150 ease-out", elegida === id && "border-primary ring-1 ring-primary")}>
        <RadioGroupItem id={`c-${id}`} value={id} />
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{f.numero}</span>
          <span className="block truncate text-sm text-muted-foreground">{nombre(f.cliente)} · vence {fecha(f.vencimiento)}</span>
        </span>
        <span className="num text-right text-sm">
          <span className="block font-medium">{dinero(pendiente(f))}</span>
          <span className={cn("block text-xs", dif === 0 ? "text-bien" : "text-aviso-texto")}>{dif === 0 ? "Importe exacto" : dif > 0 ? `${dinero(dif)} de más` : `Faltan ${dinero(-dif)}`}</span>
        </span>
      </label>
    )
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm text-muted-foreground">{fecha(m.fecha)} · {m.referencia || "Sin referencia"}</p>
        <p className="num mt-1 text-3xl font-semibold tracking-tight">{dinero(m.importe)}</p>
        <p className="mt-1">{m.ordenante}</p>
      </div>
      {m.estado === "CONCILIADO" ? (
        <p className="rounded-lg bg-bien/10 px-4 py-3 text-sm">Conciliado con <Link className="font-medium underline" to={`/facturas/${m.factura}`}>{fac(m.factura!).numero}</Link>.</p>
      ) : (
        <>
          <p className="rounded-lg bg-aviso/10 px-4 py-3 text-sm"><span className="font-medium">Por qué está retenido:</span> {m.motivo}</p>
          <div>
            <h3 className="mb-2 font-semibold">¿A qué factura corresponde?</h3>
            <RadioGroup value={elegida} onValueChange={setElegida} className="gap-2">
              {m.candidatas.map((id) => <Opcion key={id} id={id} />)}
              {otras.length > 0 && <>
                <p className="mt-3 text-sm text-muted-foreground">Otras facturas pendientes</p>
                {otras.map((f) => <Opcion key={f.id} id={f.id} />)}
              </>}
            </RadioGroup>
          </div>
          <Button disabled={!elegida} onClick={asignar}>Asignar cobro{elegida && ` a ${fac(elegida).numero}`}</Button>
        </>
      )}
    </div>
  )
}

export function Cobros() {
  const { id } = useParams()
  const c = useCartera()
  const ir = useNavigate()
  const movil = useIsMobile()
  const lista = [...c.cobros].sort((a, b) => (a.estado === b.estado ? b.fecha.localeCompare(a.fecha) : a.estado === "CON_DISCREPANCIA" ? -1 : 1))
  const actual = lista.find((m) => m.id === id) ?? (movil ? undefined : lista[0])
  const retenidos = lista.filter((m) => m.estado === "CON_DISCREPANCIA").length

  const Lista = (
    <ul className="divide-y">
      {lista.map((m) => (
        <li key={m.id}>
          <button onClick={() => ir(`/cobros/${m.id}`)} aria-current={actual?.id === m.id}
            className={cn("flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-muted/60", actual?.id === m.id && "bg-accent")}>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{m.ordenante}</span>
              <span className="block text-sm text-muted-foreground">{fecha(m.fecha)}</span>
            </span>
            <span className="text-right">
              <span className="num block font-medium">{dinero(m.importe)}</span>
              <Estado {...(m.estado === "CONCILIADO" ? { texto: "Conciliado", tono: "bien" as const } : { texto: "Retenido", tono: "aviso" as const })} />
            </span>
          </button>
        </li>
      ))}
    </ul>
  )

  if (!lista.length) return <><Cabecera titulo="Cobros" /><Vacio titulo="No hay cobros recibidos" /></>

  if (movil)
    return actual ? (
      <div>
        <Link to="/cobros" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground"><ArrowLeft className="size-4" /> Cobros</Link>
        <Detalle m={actual} />
      </div>
    ) : (
      <div><Cabecera titulo="Cobros" sub={retenidos === 1 ? "1 cobro retenido esperando que lo asignes" : `${retenidos} cobros retenidos esperando que los asignes`} /><div className="rounded-lg border bg-card">{Lista}</div></div>
    )

  return (
    <div>
      <Cabecera titulo="Cobros" sub={retenidos === 1 ? "1 cobro retenido esperando que lo asignes" : `${retenidos} cobros retenidos esperando que los asignes`} />
      <ResizablePanelGroup orientation="horizontal" className="min-h-[32rem] rounded-lg border bg-card">
        <ResizablePanel defaultSize="38%" minSize="25%">{Lista}</ResizablePanel>
        <ResizableHandle withHandle />
        <ResizablePanel defaultSize="62%"><div className="p-6">{actual && <div key={actual.id} className="entrar-rapido"><Detalle m={actual} /></div>}</div></ResizablePanel>
      </ResizablePanelGroup>
    </div>
  )
}
