import * as React from "react"
import { useNavigate, useSearchParams } from "react-router"
import { Check, Plus, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { useCartera, useStore } from "@/data/store"
import { base, dinero, impuestos, redondear, sumarDias, total } from "@/lib/negocio"
import { emitirOAprobar } from "@/lib/acciones"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Alert, AlertDescription } from "@/components/ui/alert"
import type { Linea } from "@/data/types"

const PASOS = ["Cliente", "Conceptos", "Revisar"]
const vacia = (): Linea => ({ concepto: "", cantidad: 1, precio: 0, iva: 21 })

function Pasos({ actual, ir }: { actual: number; ir: (i: number) => void }) {
  return (
    <ol className="mb-8 flex items-center gap-2 text-sm" aria-label="Pasos">
      {PASOS.map((p, i) => (
        <li key={p} className="flex items-center gap-2">
          <button type="button" disabled={i > actual} onClick={() => ir(i)} aria-current={i === actual ? "step" : undefined}
            className={cn("flex items-center gap-2 rounded-full py-1 pr-3 pl-1", i === actual ? "bg-accent font-semibold text-primary" : "text-muted-foreground disabled:opacity-60")}>
            <span className={cn("flex size-6 items-center justify-center rounded-full border text-xs", i < actual && "border-primary bg-primary text-primary-foreground", i === actual && "border-primary")}>
              {i < actual ? <Check className="size-3.5" /> : i + 1}
            </span>
            {p}
          </button>
          {i < PASOS.length - 1 && <span className="h-px w-6 bg-border" aria-hidden />}
        </li>
      ))}
    </ol>
  )
}

export function NuevaFactura() {
  const { datos, usuario, actualizar } = useStore()
  const c = useCartera()
  const [sp] = useSearchParams()
  const ir = useNavigate()
  const borrador = c.facturas.find((f) => f.id === sp.get("id") && f.estado === "BORRADOR")
  const [paso, setPaso] = React.useState(borrador || sp.get("cliente") ? 1 : 0)
  const [cliente, setCliente] = React.useState(borrador?.cliente ?? sp.get("cliente") ?? "")
  const [lineas, setLineas] = React.useState<Linea[]>(borrador?.lineas ?? [vacia()])
  const [filtro, setFiltro] = React.useState("")

  const cli = datos.clientes.find((x) => x.id === cliente)
  const facturables = c.clientes.filter((x) => x.estado === "ACTIVO" && x.direccion)
  const validas = lineas.filter((l) => l.concepto.trim() && l.cantidad > 0)
  const t = total({ lineas: validas })
  const atipico = cli && cli.importeHabitual > 0 && Math.abs(t - cli.importeHabitual * 1.21) / (cli.importeHabitual * 1.21) > 0.5
  const necesitaAprobacion = t > datos.config.umbralAprobacion
  const setL = (i: number, k: keyof Linea, v: string) =>
    setLineas(lineas.map((l, j) => (j === i ? { ...l, [k]: k === "concepto" ? v : Number(v.replace(",", ".")) || 0 } : l)))

  const guardar = (emitirYa: boolean) => {
    let id = borrador?.id ?? ""
    let r = ""
    actualizar((d) => {
      if (borrador) Object.assign(d.facturas.find((f) => f.id === id)!, { cliente, lineas: validas })
      else {
        id = "f" + Date.now()
        d.facturas.push({ id, numero: null, cliente, estado: "BORRADOR", entrega: null, emision: null, vencimiento: null, lineas: validas, cobrado: 0, creadaPor: usuario!.id })
      }
      if (emitirYa) r = emitirOAprobar(d, id, usuario!.id)
    })
    toast.success(!emitirYa ? "Borrador guardado" : r === "aprobacion" ? "Enviada a aprobación: supera el umbral" : "Factura emitida y enviada")
    ir(`/facturas/${id}`)
  }

  return (
    <div className="max-w-5xl">
      <h1 className="mb-4 text-[28px] leading-tight font-semibold tracking-tight">{borrador ? "Editar borrador" : "Nueva factura"}</h1>
      <Pasos actual={paso} ir={setPaso} />

      {paso === 0 && (
        <div className="max-w-xl space-y-3">
          <Label htmlFor="buscar-cliente">¿A quién facturas?</Label>
          <Input id="buscar-cliente" autoFocus placeholder="Busca por nombre o NIF" value={filtro} onChange={(e) => setFiltro(e.target.value)} />
          <ul className="divide-y rounded-lg border bg-card">
            {facturables.filter((x) => `${x.nombre} ${x.cif}`.toLowerCase().includes(filtro.toLowerCase())).map((x) => (
              <li key={x.id}>
                <button className={cn("flex w-full items-center justify-between px-4 py-3 text-left hover:bg-muted/60", x.id === cliente && "bg-accent")}
                  onClick={() => { setCliente(x.id); setPaso(1) }}>
                  <span><span className="font-medium">{x.nombre}</span><span className="block text-sm text-muted-foreground">{x.cif} · {x.provincia}, {x.pais}</span></span>
                  {x.suscripcion && <span className="text-sm text-muted-foreground">{x.suscripcion.plan}</span>}
                </button>
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted-foreground">Solo aparecen clientes activos con dirección fiscal: a los demás no se les puede facturar.</p>
        </div>
      )}

      {paso >= 1 && cli && (
        <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
          <div>
            {paso === 1 ? (
              <>
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-lg font-semibold">Conceptos</h2>
                  {cli.suscripcion && (
                    <Button variant="ghost" size="sm" onClick={() => setLineas([...lineas.filter((l) => l.concepto), { concepto: `${cli.suscripcion!.plan} · ${new Date(datos.config.hoy).toLocaleDateString("es-ES", { month: "long" })}`, cantidad: 1, precio: cli.suscripcion!.cuota, iva: 21 }])}>
                      Añadir cuota de suscripción
                    </Button>
                  )}
                </div>
                <div className="hidden grid-cols-[1fr_5rem_7rem_5rem_6rem_2rem] gap-2 px-1 pb-1 text-xs text-muted-foreground sm:grid">
                  <span>Concepto</span><span className="text-right">Cantidad</span><span className="text-right">Precio</span><span className="text-right">IVA %</span><span className="text-right">Importe</span><span />
                </div>
                <ul className="space-y-2">
                  {lineas.map((l, i) => (
                    <li key={i} className="grid grid-cols-[1fr_auto] gap-2 rounded-lg border bg-card p-2 sm:grid-cols-[1fr_5rem_7rem_5rem_6rem_2rem] sm:items-center sm:border-0 sm:bg-transparent sm:p-0">
                      <Input aria-label={`Concepto línea ${i + 1}`} placeholder="Descripción del servicio" value={l.concepto} onChange={(e) => setL(i, "concepto", e.target.value)} className="col-span-2 sm:col-span-1" />
                      <Input aria-label="Cantidad" inputMode="decimal" className="num text-right" value={l.cantidad} onChange={(e) => setL(i, "cantidad", e.target.value)} />
                      <Input aria-label="Precio unitario" inputMode="decimal" className="num text-right" value={l.precio} onChange={(e) => setL(i, "precio", e.target.value)} />
                      <Input aria-label="IVA" inputMode="decimal" className="num text-right" value={l.iva} onChange={(e) => setL(i, "iva", e.target.value)} />
                      <span className="num self-center text-right font-medium">{dinero(redondear(l.cantidad * l.precio), cli.divisa)}</span>
                      <Button variant="ghost" size="icon" aria-label={`Quitar línea ${i + 1}`} disabled={lineas.length === 1} onClick={() => setLineas(lineas.filter((_, j) => j !== i))}><Trash2 /></Button>
                    </li>
                  ))}
                </ul>
                <Button variant="outline" size="sm" className="mt-3" onClick={() => setLineas([...lineas, vacia()])}><Plus /> Añadir línea</Button>
                <div className="mt-8 flex flex-wrap gap-2">
                  <Button variant="outline" onClick={() => setPaso(0)}>Cambiar cliente</Button>
                  <Button disabled={!validas.length} onClick={() => setPaso(2)}>Revisar</Button>
                </div>
              </>
            ) : (
              <div className="space-y-4">
                <h2 className="text-lg font-semibold">Revisa antes de emitir</h2>
                <dl className="divide-y rounded-lg border bg-card px-4 text-sm">
                  {[["Cliente", cli.razonSocial], ["NIF", cli.cif], ["Dirección", cli.direccion], ["Vencimiento", `${cli.plazo} días (${sumarDias(datos.config.hoy, cli.plazo).split("-").reverse().join("/")})`], ["Se envía a", datos.contactos.filter((p) => p.cliente === cli.id && p.rol.startsWith("Factur")).map((p) => p.email).join(", ") || "Sin contacto de facturación"]].map(([k, v]) => (
                    <div key={k} className="grid grid-cols-[8rem_1fr] gap-3 py-2"><dt className="text-muted-foreground">{k}</dt><dd>{v}</dd></div>
                  ))}
                </dl>
                {atipico && <Alert className="border-aviso/30 bg-aviso/5"><AlertDescription>El importe es muy distinto de lo que suele facturarse a este cliente ({dinero(cli.importeHabitual * 1.21)}). Comprueba que es correcto.</AlertDescription></Alert>}
                {necesitaAprobacion && <Alert className="border-aviso/30 bg-aviso/5"><AlertDescription>Supera {dinero(datos.config.umbralAprobacion)}: al emitirla irá primero a un administrador para que la apruebe.</AlertDescription></Alert>}
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" onClick={() => setPaso(1)}>Volver a conceptos</Button>
                  <Button variant="outline" onClick={() => guardar(false)}>Guardar borrador</Button>
                  <Button onClick={() => guardar(true)}>{necesitaAprobacion ? "Enviar a aprobación" : "Emitir y enviar"}</Button>
                </div>
              </div>
            )}
          </div>

          {/* Vista previa en directo */}
          <aside className="h-fit rounded-lg border bg-card p-5 text-sm shadow-[0_1px_0_var(--border)] lg:sticky lg:top-20" aria-label="Vista previa">
            <div className="mb-4 flex justify-between"><span className="font-semibold">Factura</span><span className="text-muted-foreground">{borrador?.numero ?? "Sin número"}</span></div>
            <p className="font-medium">{cli.razonSocial}</p>
            <p className="text-muted-foreground">{cli.cif}</p>
            <p className="mb-4 text-muted-foreground">{cli.direccion}</p>
            <ul className="mb-4 space-y-1 border-y py-3">
              {validas.length ? validas.map((l, i) => (
                <li key={i} className="flex justify-between gap-3"><span className="truncate">{l.concepto}</span><span className="num">{dinero(l.cantidad * l.precio, cli.divisa)}</span></li>
              )) : <li className="text-muted-foreground">Añade conceptos para ver el total.</li>}
            </ul>
            <div className="flex justify-between text-muted-foreground"><span>Base</span><span className="num">{dinero(base(validas), cli.divisa)}</span></div>
            <div className="flex justify-between text-muted-foreground"><span>Impuestos</span><span className="num">{dinero(impuestos(validas), cli.divisa)}</span></div>
            <div className="mt-2 flex justify-between text-lg font-semibold"><span>Total</span><span className="num">{dinero(t, cli.divisa)}</span></div>
          </aside>
        </div>
      )}
    </div>
  )
}
