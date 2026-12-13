import { Link, useNavigate, useSearchParams } from "react-router"
import { Plus } from "lucide-react"
import { useCartera, useStore } from "@/data/store"
import { ESTADO_FACTURA, dinero, fecha, pendiente, sumarDias, total } from "@/lib/negocio"
import { Cabecera, Estado, Exportar, Faceta, LineaDeVida, QuitarFiltros, Vacio } from "@/components/comun"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import type { EstadoFactura, Factura } from "@/data/types"

const COBRO = { cobrada: "Cobrada", pendiente: "Pendiente", vencida: "Vencida" } as const
const estadoCobro = (f: Factura) => (f.estado === "PAGADA" ? "cobrada" : f.estado === "VENCIDA" ? "vencida" : "pendiente")

export function Facturas() {
  const { datos } = useStore()
  const c = useCartera()
  const [sp, setSp] = useSearchParams()
  const ir = useNavigate()
  const hoy = datos.config.hoy
  const lista = (k: string) => sp.get(k)?.split(",").filter(Boolean) ?? []
  const poner = (k: string, v: string[] | string) => {
    const n = new URLSearchParams(sp); const s = Array.isArray(v) ? v.join(",") : v
    if (s) n.set(k, s); else n.delete(k); setSp(n, { replace: true })
  }
  const periodo = sp.get("periodo") ?? "todo"
  const desde = periodo === "semana" ? sumarDias(hoy, -7) : periodo === "mes" ? hoy.slice(0, 8) + "01" : periodo === "año" ? hoy.slice(0, 5) + "01-01" : sp.get("desde") ?? ""
  const hasta = periodo === "rango" ? sp.get("hasta") ?? "" : ""
  const cliente = (id: string) => datos.clientes.find((x) => x.id === id)!
  const q = (sp.get("q") ?? "").toLowerCase()

  const filtradas = c.facturas.filter((f) => {
    const ref = f.emision ?? hoy // los borradores cuentan como de hoy
    if (desde && ref < desde) return false
    if (hasta && ref > hasta) return false
    if (q && !`${f.numero ?? ""} ${cliente(f.cliente).nombre} ${f.lineas.map((l) => l.concepto).join(" ")}`.toLowerCase().includes(q)) return false
    if (lista("estado").length && !lista("estado").includes(f.estado)) return false
    if (lista("cobro").length && (!f.numero || !lista("cobro").includes(estadoCobro(f)))) return false
    if (lista("pais").length && !lista("pais").includes(cliente(f.cliente).pais)) return false
    return true
  }).sort((a, b) => (b.emision ?? "9").localeCompare(a.emision ?? "9"))

  const emitidas = filtradas.filter((f) => f.numero && !["ANULADA", "RECTIFICADA"].includes(f.estado))
  const facturado = emitidas.reduce((s, f) => s + total(f), 0)
  const cobrado = emitidas.reduce((s, f) => s + f.cobrado, 0)
  const porCobrar = emitidas.reduce((s, f) => s + pendiente(f), 0)
  const hayFiltros = periodo !== "todo" || q || ["estado", "cobro", "pais"].some((k) => lista(k).length)
  const contar = (k: (f: Factura) => string) => [...new Set(c.facturas.map(k))].map((v) => ({ valor: v, texto: v, n: c.facturas.filter((f) => k(f) === v).length }))

  return (
    <div>
      <Cabecera titulo="Facturas" sub={`${filtradas.length} facturas`}>
        <Exportar pantalla="Facturas" filas={() => [
          ["Número", "Cliente", "País", "Emisión", "Vencimiento", "Estado", "Total", "Cobrado", "Pendiente"],
          ...filtradas.map((f) => [f.numero ?? "Borrador", cliente(f.cliente).nombre, cliente(f.cliente).pais, f.emision ?? "", f.vencimiento ?? "", ESTADO_FACTURA[f.estado].texto, total(f), f.cobrado, pendiente(f)]),
        ]} />
        <Button onClick={() => ir("/facturas/nueva")}><Plus /> Nueva factura</Button>
      </Cabecera>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <ToggleGroup type="single" variant="outline" size="sm" value={periodo} onValueChange={(v) => v && poner("periodo", v === "todo" ? "" : v)} aria-label="Periodo">
          <ToggleGroupItem value="semana">Semana</ToggleGroupItem>
          <ToggleGroupItem value="mes">Mes</ToggleGroupItem>
          <ToggleGroupItem value="año">Año</ToggleGroupItem>
          <ToggleGroupItem value="rango">Fechas</ToggleGroupItem>
          <ToggleGroupItem value="todo">Todo</ToggleGroupItem>
        </ToggleGroup>
        {periodo === "rango" && (
          <span className="flex items-center gap-1.5 text-sm">
            <Input type="date" className="h-8 w-auto" aria-label="Desde" value={sp.get("desde") ?? ""} onChange={(e) => poner("desde", e.target.value)} />
            –
            <Input type="date" className="h-8 w-auto" aria-label="Hasta" value={sp.get("hasta") ?? ""} onChange={(e) => poner("hasta", e.target.value)} />
          </span>
        )}
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Input className="h-8 w-full sm:w-60" placeholder="Número, cliente o concepto" value={sp.get("q") ?? ""} onChange={(e) => poner("q", e.target.value)} />
        <Faceta titulo="Estado" valor={lista("estado")} onChange={(v) => poner("estado", v)}
          opciones={contar((f) => f.estado).map((o) => ({ ...o, texto: ESTADO_FACTURA[o.valor as EstadoFactura].texto }))} />
        <Faceta titulo="Cobro" valor={lista("cobro")} onChange={(v) => poner("cobro", v)}
          opciones={Object.entries(COBRO).map(([valor, texto]) => ({ valor, texto }))} />
        <Faceta titulo="País" valor={lista("pais")} onChange={(v) => poner("pais", v)} opciones={contar((f) => cliente(f.cliente).pais)} />
        {hayFiltros && <QuitarFiltros onClick={() => setSp(new URLSearchParams(), { replace: true })} />}
      </div>

      <dl className="mb-4 flex flex-wrap gap-x-8 gap-y-1 text-sm">
        <div><dt className="inline text-muted-foreground">Facturado </dt><dd className="num inline font-semibold">{dinero(facturado)}</dd></div>
        <div><dt className="inline text-muted-foreground">Cobrado </dt><dd className="num inline font-semibold text-bien">{dinero(cobrado)}</dd></div>
        <div><dt className="inline text-muted-foreground">Por cobrar </dt><dd className="num inline font-semibold text-aviso-texto">{dinero(porCobrar)}</dd></div>
      </dl>

      {filtradas.length === 0 ? <Vacio titulo="No hay facturas en este periodo con estos filtros">Prueba con «Todo» o quita algún filtro.</Vacio> : (
        <>
          <div className="hidden rounded-lg border bg-card md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Factura</TableHead>
                  <TableHead>Cliente</TableHead>
                  <TableHead>Recorrido</TableHead>
                  <TableHead>Vence</TableHead>
                  <TableHead>Estado</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead className="text-right">Pendiente</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtradas.map((f) => (
                  <TableRow key={f.id} className="cursor-pointer" onClick={() => ir(`/facturas/${f.id}`)}>
                    <TableCell><Link to={`/facturas/${f.id}`} className="font-medium hover:underline" onClick={(e) => e.stopPropagation()}>{f.numero ?? "Borrador"}</Link>
                      <div className="text-xs text-muted-foreground">{fecha(f.emision)}</div></TableCell>
                    <TableCell className="max-w-48 truncate">{cliente(f.cliente).nombre}</TableCell>
                    <TableCell><LineaDeVida factura={f} mini /></TableCell>
                    <TableCell className={f.estado === "VENCIDA" ? "text-mal" : "text-muted-foreground"}>{fecha(f.vencimiento)}</TableCell>
                    <TableCell><Estado {...ESTADO_FACTURA[f.estado]} /></TableCell>
                    <TableCell className="num text-right">{dinero(total(f), cliente(f.cliente).divisa)}</TableCell>
                    <TableCell className="num text-right font-medium">{pendiente(f) && f.numero ? dinero(pendiente(f)) : <span className="text-muted-foreground">—</span>}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={5}>Total del periodo</TableCell>
                  <TableCell className="num text-right">{dinero(facturado)}</TableCell>
                  <TableCell className="num text-right">{dinero(porCobrar)}</TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </div>
          <ul className="space-y-2 md:hidden">
            {filtradas.map((f) => (
              <li key={f.id}>
                <Link to={`/facturas/${f.id}`} className="block space-y-2 rounded-lg border bg-card p-4">
                  <div className="flex justify-between gap-3"><span className="font-medium">{f.numero ?? "Borrador"}</span><span className="num font-medium">{dinero(total(f))}</span></div>
                  <div className="flex justify-between gap-3 text-sm text-muted-foreground"><span className="truncate">{cliente(f.cliente).nombre}</span><Estado {...ESTADO_FACTURA[f.estado]} /></div>
                  <LineaDeVida factura={f} mini />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
