// UI-20 Dashboard financiero (CU-41, CU-42): solo administradores; el bloque «Sistema» solo para el superadministrador.
import * as React from "react"
import { Link, useNavigate, useSearchParams } from "react-router"
import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, LabelList, XAxis, YAxis } from "recharts"
import { ArrowRight, Download } from "lucide-react"
import { toast } from "sonner"
import { useStore } from "@/data/store"
import { dinero, diasEntre, descargarCSV, faseDe, FASES, fecha, pendiente, redondear, sumarDias, total } from "@/lib/negocio"
import { auditar } from "@/lib/acciones"
import { Cabecera, Estado } from "@/components/comun"
import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import type { Datos, Factura } from "@/data/types"

/* ═════════════════════════ Cálculo ═════════════════════════ */

const compacto = new Intl.NumberFormat("es-ES", { notation: "compact", maximumFractionDigits: 1 })
const eur = (v: number) => compacto.format(v) + " €"
const mesCorto = (iso: string) => new Date(iso + "T00:00:00Z").toLocaleDateString("es-ES", { month: "short", timeZone: "UTC" }).replace(".", "")
const mesLargo = (iso: string) => new Date(iso + "T00:00:00Z").toLocaleDateString("es-ES", { month: "long", year: "numeric", timeZone: "UTC" })
const cuenta = (f: Factura) => !!f.numero && !["ANULADA", "RECTIFICADA"].includes(f.estado)
const media = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0)
const finDeMes = (iso: string) => { const [a, m] = iso.split("-").map(Number); return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10) }
const mesesAtras = (hoy: string, n: number) => {
  const [a, m] = hoy.split("-").map(Number)
  return Array.from({ length: n }, (_, i) => new Date(Date.UTC(a, m - n + i, 1)).toISOString().slice(0, 10))
}

interface Filtros { responsable: string; sector: string }

function analizar(d: Datos, fl: Filtros) {
  const hoy = d.config.hoy
  const clientes = d.clientes.filter((c) => (!fl.responsable || c.responsable === fl.responsable) && (!fl.sector || c.sector === fl.sector))
  const ids = new Set(clientes.map((c) => c.id))
  const cli = (id: string) => d.clientes.find((c) => c.id === id)!
  // Solo euros: lo que está en otra divisa no se suma sin tipo de cambio.
  const facturas = d.facturas.filter((f) => ids.has(f.cliente) && cuenta(f))
  const enEur = facturas.filter((f) => cli(f.cliente).divisa === "EUR")
  const otraDivisa = facturas.length - enEur.length
  const objetivo = d.objetivos.find((o) => o.tipo === "FACTURACION" && o.periodo === "MENSUAL")?.importe ?? 0
  const objetivoCobro = d.objetivos.find((o) => o.tipo === "COBRO" && o.periodo === "MENSUAL")?.importe ?? 0

  // 1. Evolución de 12 meses, con el mismo mes del año anterior.
  const meses = mesesAtras(hoy, 12).map((desde) => {
    const hasta = finDeMes(desde)
    const prev = `${Number(desde.slice(0, 4)) - 1}${desde.slice(4)}`
    const del = (a: string, b: string) => enEur.filter((f) => f.emision! >= a && f.emision! <= b)
    const fs = del(desde, hasta)
    return {
      desde, hasta, etiqueta: mesCorto(desde),
      facturado: redondear(fs.reduce((s, f) => s + total(f), 0)),
      cobrado: redondear(fs.reduce((s, f) => s + f.cobrado, 0)),
      anterior: redondear(del(prev, finDeMes(prev)).reduce((s, f) => s + total(f), 0)),
      objetivo,
    }
  })
  const actual = meses[meses.length - 1]
  const año = { facturado: redondear(meses.reduce((s, m) => s + m.facturado, 0)), cobrado: redondear(meses.reduce((s, m) => s + m.cobrado, 0)), anterior: redondear(meses.reduce((s, m) => s + m.anterior, 0)) }

  // Días de cobro: emisión → pago, por cliente (para la previsión) y por mes (tendencia).
  const pagadas = enEur.filter((f) => f.pagadaEl && f.emision! >= meses[0].desde)
  const diasPago = (f: Factura) => diasEntre(f.emision!, f.pagadaEl!)
  const dso = Math.round(media(pagadas.map(diasPago)))
  const dsoMes = meses.map((m) => ({ etiqueta: m.etiqueta, dias: Math.round(media(pagadas.filter((f) => f.emision! >= m.desde && f.emision! <= m.hasta).map(diasPago))) || null }))
  const plazoMedio = Math.round(media(clientes.map((c) => c.plazo)))
  const porCliente = clientes.map((c) => {
    const ps = pagadas.filter((f) => f.cliente === c.id)
    const vencido = enEur.filter((f) => f.cliente === c.id && f.estado === "VENCIDA").reduce((s, f) => s + pendiente(f), 0)
    return { id: c.id, nombre: c.nombre, dias: ps.length ? Math.round(media(ps.map(diasPago))) : null, plazo: c.plazo, vencido: redondear(vencido) }
  })
  const lentos = porCliente.filter((c) => c.dias !== null).sort((a, b) => b.dias! - a.dias!).slice(0, 5)

  // 2. Antigüedad de la deuda: días desde el vencimiento.
  const abiertas = enEur.filter((f) => pendiente(f) > 0)
  const TRAMOS = [
    { k: "sin", t: "No vencido", min: -Infinity, max: 0, color: "var(--graf-cobrado)" },
    { k: "30", t: "1–30 días", min: 1, max: 30, color: "var(--aviso)" },
    { k: "60", t: "31–60 días", min: 31, max: 60, color: "color-mix(in oklab, var(--aviso) 50%, var(--mal))" },
    { k: "mas", t: "Más de 60 días", min: 61, max: Infinity, color: "var(--mal)" },
  ]
  const antiguedad = TRAMOS.map((t) => {
    const fs = abiertas.filter((f) => { const x = diasEntre(f.vencimiento!, hoy); return x >= t.min && x <= t.max })
    return { ...t, importe: redondear(fs.reduce((s, f) => s + pendiente(f), 0)), n: fs.length }
  })
  const deuda = redondear(abiertas.reduce((s, f) => s + pendiente(f), 0))
  const vencida = redondear(antiguedad.slice(1).reduce((s, t) => s + t.importe, 0))

  // 3. Previsión de cobro: fecha esperada = emisión + días medios del cliente (o su plazo si no hay historial).
  const esperado = (f: Factura) => {
    const c = porCliente.find((x) => x.id === f.cliente)
    const fechaEsperada = sumarDias(f.emision!, c?.dias ?? cli(f.cliente).plazo)
    return Math.max(0, diasEntre(hoy, fechaEsperada))
  }
  const prevision = [
    { k: "30", t: "0–30 días", min: 0, max: 30 },
    { k: "60", t: "31–60 días", min: 31, max: 60 },
    { k: "90", t: "61–90 días", min: 61, max: 90 },
  ].map((p) => {
    const fs = abiertas.filter((f) => f.estado !== "VENCIDA" || esperado(f) > 0).filter((f) => { const x = esperado(f); return x >= p.min && x <= p.max })
    return { ...p, importe: redondear(fs.reduce((s, f) => s + pendiente(f), 0)), n: fs.length }
  })
  const enRiesgo = redondear(abiertas.filter((f) => f.estado === "VENCIDA" && esperado(f) === 0).reduce((s, f) => s + pendiente(f), 0))

  // 4. Ingresos recurrentes (cuotas de suscripción): evolución y movimientos del mes.
  const subs = clientes.filter((c) => c.suscripcion)
  const mrrEn = (iso: string) => redondear(subs.filter((c) => c.suscripcion!.desde <= iso && c.suscripcion!.estado === "ACTIVA" && c.estado !== "BAJA_SOLICITADA").reduce((s, c) => s + c.suscripcion!.cuota, 0))
  const inicioMes = actual.desde
  const mrrInicio = redondear(subs.filter((c) => c.suscripcion!.desde < inicioMes).reduce((s, c) => s + c.suscripcion!.cuota, 0))
  const altas = redondear(subs.filter((c) => c.suscripcion!.desde >= inicioMes).reduce((s, c) => s + c.suscripcion!.cuota, 0))
  const pausas = redondear(subs.filter((c) => c.suscripcion!.estado === "PAUSADA" && c.suscripcion!.desde < inicioMes).reduce((s, c) => s + c.suscripcion!.cuota, 0))
  const bajas = redondear(subs.filter((c) => c.estado === "BAJA_SOLICITADA" && c.suscripcion!.estado === "ACTIVA").reduce((s, c) => s + c.suscripcion!.cuota, 0))
  const mrrFin = redondear(mrrInicio + altas - pausas - bajas)
  const cascada = [
    { t: "Inicio", base: 0, valor: mrrInicio, tipo: "total" },
    { t: "Altas", base: mrrInicio, valor: altas, tipo: "sube" },
    { t: "Pausas", base: mrrInicio + altas - pausas, valor: pausas, tipo: "baja" },
    { t: "Bajas", base: mrrFin, valor: bajas, tipo: "baja" },
    { t: "Cierre", base: 0, valor: mrrFin, tipo: "total" },
  ]
  const mrrSerie = meses.map((m) => ({ etiqueta: m.etiqueta, mrr: mrrEn(m.hasta) }))

  // 5. Rendimiento por responsable (12 meses).
  const responsables = d.usuarios.filter((u) => d.clientes.some((c) => c.responsable === u.id)).map((u) => {
    const suyos = new Set(d.clientes.filter((c) => c.responsable === u.id && (!fl.sector || c.sector === fl.sector)).map((c) => c.id))
    const fs = enEur.filter((f) => suyos.has(f.cliente) && f.emision! >= meses[0].desde)
    const fac = redondear(fs.reduce((s, f) => s + total(f), 0)); const cob = redondear(fs.reduce((s, f) => s + f.cobrado, 0))
    const venc = redondear(enEur.filter((f) => suyos.has(f.cliente) && f.estado === "VENCIDA").reduce((s, f) => s + pendiente(f), 0))
    return { id: u.id, nombre: u.nombre, clientes: suyos.size, facturado: fac, cobrado: cob, vencido: venc, ratio: fac ? cob / fac : 0, activo: u.activo !== false }
  }).sort((a, b) => b.facturado - a.facturado)

  // 6. Embudo: dónde está cada factura del periodo actual (incluye borradores y aprobaciones).
  const delPeriodo = d.facturas.filter((f) => ids.has(f.cliente) && !["ANULADA", "RECTIFICADA"].includes(f.estado) && (f.emision ?? hoy) >= sumarDias(hoy, -90))
  const embudo = FASES.map((fase, i) => {
    const n = delPeriodo.filter((f) => faseDe(f).indice >= i).length
    const aqui = delPeriodo.filter((f) => faseDe(f).indice === i)
    return { fase, n, aqui: aqui.length, atascadas: aqui.filter((f) => faseDe(f).problema).length }
  })

  // 7. Pendiente de actuar.
  const acciones = [
    { t: "Aprobaciones pendientes", n: d.aprobaciones.filter((a) => a.estado === "PENDIENTE").length, a: "/aprobaciones" },
    { t: "Cobros sin conciliar", n: d.cobros.filter((c) => c.estado === "CON_DISCREPANCIA").length, a: "/cobros" },
    { t: "Envíos con incidencia", n: d.facturas.filter((f) => ids.has(f.cliente) && (f.entrega === "FALLIDA" || f.entrega === "PARCIAL")).length, a: "/facturas" },
    { t: "Incidencias abiertas", n: d.incidencias.filter((i) => ids.has(i.cliente) && (i.estado === "ABIERTA" || i.estado === "EN_REVISION")).length, a: "/incidencias" },
  ]

  return { hoy, meses, actual, año, objetivo, objetivoCobro, otraDivisa, dso, dsoMes, plazoMedio, lentos, antiguedad, deuda, vencida, prevision, enRiesgo, cascada, mrrFin, mrrInicio, mrrSerie, responsables, embudo, acciones, clientes: clientes.length }
}
type Analitica = ReturnType<typeof analizar>

/* ═════════════════════════ Piezas ═════════════════════════ */

function Panel({ titulo, sub, accion, children, className }: { titulo: string; sub?: React.ReactNode; accion?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("flex min-w-0 flex-col rounded-lg border bg-card", className)}>
      <header className="flex items-start justify-between gap-3 px-4 pt-4">
        <div className="min-w-0">
          <h2 className="font-semibold">{titulo}</h2>
          {sub && <p className="mt-0.5 text-sm text-muted-foreground">{sub}</p>}
        </div>
        {accion}
      </header>
      <div className="flex-1 px-4 pt-3 pb-4">{children}</div>
    </section>
  )
}

function Tip({ titulo, filas }: { titulo: string; filas: [string, React.ReactNode][] }) {
  return (
    <div className="num grid min-w-44 gap-1 rounded-md border bg-popover px-3 py-2 text-xs shadow-md">
      <span className="font-medium">{titulo}</span>
      {filas.map(([k, v]) => <span key={k} className="flex justify-between gap-4"><span className="text-muted-foreground">{k}</span>{v}</span>)}
    </div>
  )
}

const cfgEvol = {
  facturado: { label: "Facturado", color: "var(--graf-facturado)" },
  cobrado: { label: "Cobrado", color: "var(--graf-cobrado)" },
  anterior: { label: "Año anterior", color: "var(--muted-foreground)" },
  objetivo: { label: "Objetivo", color: "var(--aviso)" },
} satisfies ChartConfig

/** Facturado (barras) y cobrado (línea) por mes, con el año anterior y el objetivo de referencia. Pulsar abre las facturas del mes. */
function Evolucion({ a, alto = "h-72" }: { a: Analitica; alto?: string }) {
  const ir = useNavigate()
  return (
    <>
      <ChartContainer config={cfgEvol} className={cn("aspect-auto w-full", alto)}>
        <ComposedChart data={a.meses} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} className="cursor-pointer"
          onClick={(e) => { const m = a.meses[Number(e?.activeTooltipIndex)]; if (m) ir(`/facturas?periodo=rango&desde=${m.desde}&hasta=${m.hasta}`) }}>
          <CartesianGrid vertical={false} strokeDasharray="2 4" strokeOpacity={0.6} />
          <XAxis dataKey="etiqueta" tickLine={false} axisLine={false} tickMargin={8} />
          <YAxis tickLine={false} axisLine={false} width={56} tickFormatter={eur} />
          <ChartTooltip cursor={{ fill: "var(--muted)", opacity: 0.5 }} content={({ active, payload }) => {
            const m = payload?.[0]?.payload as Analitica["meses"][number] | undefined
            if (!active || !m) return null
            const dif = m.anterior ? Math.round(((m.facturado - m.anterior) / m.anterior) * 100) : null
            return <Tip titulo={mesLargo(m.desde)} filas={[["Facturado", dinero(m.facturado)], ["Cobrado", dinero(m.cobrado)], ["Año anterior", <>{dinero(m.anterior)}{dif !== null && <span className={dif >= 0 ? "text-bien" : "text-mal"}> {dif >= 0 ? "+" : ""}{dif} %</span>}</>], ["Objetivo", dinero(m.objetivo)]]} />
          }} />
          <Bar dataKey="facturado" fill="var(--color-facturado)" fillOpacity={0.22} radius={[3, 3, 0, 0]} maxBarSize={28} animationDuration={500} />
          <Line dataKey="anterior" type="monotone" stroke="var(--color-anterior)" strokeOpacity={0.55} strokeWidth={1.5} strokeDasharray="2 4" dot={false} animationDuration={500} />
          <Line dataKey="objetivo" type="stepAfter" stroke="var(--color-objetivo)" strokeWidth={1.5} strokeDasharray="6 4" dot={false} animationDuration={500} />
          <Line dataKey="cobrado" type="monotone" stroke="var(--color-cobrado)" strokeWidth={2.5} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }} animationDuration={500} />
        </ComposedChart>
      </ChartContainer>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <li className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-[var(--graf-facturado)] opacity-40" />Facturado</li>
        <li className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded bg-[var(--graf-cobrado)]" />Cobrado</li>
        <li className="flex items-center gap-1.5"><span className="w-4 border-t border-dashed border-[var(--aviso)]" />Objetivo</li>
        <li className="flex items-center gap-1.5"><span className="w-4 border-t border-dotted border-muted-foreground" />Año anterior</li>
      </ul>
    </>
  )
}

/** Antigüedad de la deuda como una sola barra apilada + desglose; cada tramo enlaza a las facturas vencidas. */
function Antiguedad({ a }: { a: Analitica }) {
  return (
    <div>
      <div className="flex h-3 overflow-hidden rounded-full bg-muted" role="img" aria-label="Reparto de la deuda por antigüedad">
        {a.antiguedad.map((t) => t.importe > 0 && <span key={t.k} style={{ width: `${(t.importe / (a.deuda || 1)) * 100}%`, background: t.color }} title={`${t.t}: ${dinero(t.importe)}`} />)}
      </div>
      <ul className="mt-3 divide-y text-sm">
        {a.antiguedad.map((t) => (
          <li key={t.k}>
            <Link to={t.k === "sin" ? "/facturas?cobro=pendiente" : "/facturas?cobro=vencida"} className="flex items-center gap-3 py-2 hover:text-primary">
              <span className="size-2.5 shrink-0 rounded-full" style={{ background: t.color }} />
              <span className="flex-1">{t.t}</span>
              <span className="text-xs text-muted-foreground">{t.n} fact.</span>
              <span className="num w-24 text-right font-medium">{dinero(t.importe)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Previsión de cobro en filas: cada tramo enseña su importe aunque sea 0 €, para que la ausencia también se lea. */
function Prevision({ a }: { a: Analitica }) {
  const max = Math.max(...a.prevision.map((p) => p.importe), 1)
  return (
    <div>
      <ul className="space-y-3">
        {a.prevision.map((p) => (
          <li key={p.k} className="grid grid-cols-[7.5rem_1fr_6.5rem] items-center gap-3 text-sm">
            <span className="text-muted-foreground">{p.t}</span>
            <span className="h-4 rounded bg-muted"><span className="block h-full rounded bg-[var(--graf-cobrado)] transition-[width] duration-500" style={{ width: `${(p.importe / max) * 100}%` }} /></span>
            <span className={cn("num text-right", p.importe ? "font-medium" : "text-muted-foreground")}>{dinero(p.importe)}<span className="block text-xs font-normal text-muted-foreground">{p.n} fact.</span></span>
          </li>
        ))}
      </ul>
      {a.enRiesgo > 0 && <p className="mt-3 text-sm text-muted-foreground">Se excluyen <Link to="/facturas?cobro=vencida" className="num font-medium text-mal hover:underline">{dinero(a.enRiesgo)}</Link> vencidos que superan el periodo medio de pago del cliente.</p>}
    </div>
  )
}

function Lentos({ a }: { a: Analitica }) {
  const max = Math.max(...a.lentos.map((c) => c.dias!), 1)
  return (
    <ol className="space-y-2 text-sm">
      {a.lentos.map((c) => (
        <li key={c.id}>
          <Link to={`/clientes/${c.id}`} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 hover:text-primary">
            <span className="truncate">{c.nombre}</span>
            <span className={cn("num text-right text-xs", c.dias! > c.plazo ? "text-mal" : "text-muted-foreground")}>{c.dias} días (plazo {c.plazo})</span>
            <span className="col-span-2 h-1.5 rounded-full bg-muted"><span className={cn("block h-full rounded-full", c.dias! > c.plazo ? "bg-mal" : "bg-primary")} style={{ width: `${(c.dias! / max) * 100}%` }} /></span>
          </Link>
        </li>
      ))}
    </ol>
  )
}

function Responsables({ a, compacto: comp = false }: { a: Analitica; compacto?: boolean }) {
  const max = Math.max(...a.responsables.map((r) => r.facturado), 1)
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="text-left text-muted-foreground">
          <th className="pb-2 font-medium">Responsable</th>
          {!comp && <th className="pb-2 text-right font-medium">Clientes</th>}
          <th className="pb-2 pl-4 font-medium">Cobrado sobre facturado (12 meses)</th>
          <th className="pb-2 text-right font-medium">Saldo vencido</th>
        </tr></thead>
        <tbody>
          {a.responsables.map((r) => (
            <tr key={r.id} className="border-t">
              <td className="py-2.5 pr-3 whitespace-nowrap">{r.nombre}{!r.activo && <span className="ml-1.5 text-xs text-muted-foreground">(inactivo)</span>}</td>
              {!comp && <td className="num py-2.5 text-right">{r.clientes}</td>}
              <td className="w-full min-w-48 py-2.5 pl-4">
                <div className="relative h-2.5 rounded-full bg-muted" title={`${dinero(r.cobrado)} de ${dinero(r.facturado)}`}>
                  <span className="absolute inset-y-0 left-0 rounded-full bg-[var(--graf-facturado)] opacity-30" style={{ width: `${(r.facturado / max) * 100}%` }} />
                  <span className="absolute inset-y-0 left-0 rounded-full bg-[var(--graf-cobrado)]" style={{ width: `${(r.cobrado / max) * 100}%` }} />
                </div>
                <span className="num mt-1 block text-xs text-muted-foreground">{Math.round(r.ratio * 100)} % cobrado · {dinero(r.cobrado)} de {dinero(r.facturado)}</span>
              </td>
              <td className={cn("num py-2.5 pl-3 text-right whitespace-nowrap", r.vencido > 0 && "text-mal")}>{dinero(r.vencido)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Embudo: barra = facturas que llegaron al menos a esa fase; a la derecha, las que siguen en ella. */
function Embudo({ a }: { a: Analitica }) {
  const max = Math.max(a.embudo[0]?.n ?? 1, 1)
  return (
    <div>
      <ol className="space-y-2">
        {a.embudo.map((e) => (
          <li key={e.fase} className="grid grid-cols-[6.5rem_1fr_11rem] items-center gap-3 text-sm">
            <span className="text-muted-foreground">{e.fase}</span>
            <span className="h-6 rounded bg-muted">
              <span className="flex h-full items-center rounded bg-primary/80 px-2 text-xs font-medium text-primary-foreground transition-[width] duration-500" style={{ width: `${Math.max((e.n / max) * 100, 8)}%` }}>{e.n}</span>
            </span>
            <span className="text-right text-xs">
              {e.aqui > 0 && e.fase !== "Cobrada" ? <span className={e.atascadas ? "text-mal" : "text-muted-foreground"}>{e.aqui} en curso{e.atascadas ? ` · ${e.atascadas} con incidencia` : ""}</span> : null}
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-xs text-muted-foreground">Cada barra indica las facturas que han alcanzado la fase; a la derecha, las que permanecen en ella.</p>
    </div>
  )
}

const cfgMrr = { valor: { label: "Cuotas" } } satisfies ChartConfig
function Recurrentes({ a, alto = "h-48" }: { a: Analitica; alto?: string }) {
  const color = (t: string) => (t === "sube" ? "var(--bien)" : t === "baja" ? "var(--mal)" : "var(--graf-facturado)")
  return (
    <div>
      <div className="mb-2 flex items-baseline gap-2">
        <span className="num text-2xl font-semibold tracking-tight">{dinero(a.mrrFin)}</span>
        <span className="text-sm text-muted-foreground">mensuales · variación {a.mrrFin >= a.mrrInicio ? "+" : ""}{dinero(a.mrrFin - a.mrrInicio)}</span>
      </div>
      <p className="mb-1 text-xs text-muted-foreground">Escala no iniciada en cero.</p>
      <ChartContainer config={cfgMrr} className={cn("aspect-auto w-full", alto)}>
        <BarChart data={a.cascada} margin={{ top: 16, right: 4, left: 0, bottom: 0 }}>
          <XAxis dataKey="t" tickLine={false} axisLine={false} tickMargin={8} fontSize={12} />
          <YAxis hide allowDataOverflow domain={[Math.floor(Math.min(...a.cascada.filter((c) => c.tipo === "total").map((c) => c.valor)) * 0.85 / 100) * 100, "auto"]} />
          <ChartTooltip cursor={false} content={({ active, payload }) => {
            const p = payload?.[0]?.payload as Analitica["cascada"][number] | undefined
            return active && p ? <Tip titulo={p.t} filas={[[p.tipo === "total" ? "Cuotas" : p.tipo === "sube" ? "Suma" : "Resta", dinero(p.valor)]]} /> : null
          }} />
          <Bar dataKey="base" stackId="c" fill="transparent" isAnimationActive={false} />
          <Bar dataKey="valor" stackId="c" radius={3} animationDuration={500}>
            {a.cascada.map((c) => <Cell key={c.t} fill={color(c.tipo)} fillOpacity={c.tipo === "total" ? 0.85 : 0.9} />)}
            <LabelList dataKey="valor" position="top" className="num fill-foreground text-xs" formatter={(v: unknown) => dinero(Number(v))} />
          </Bar>
        </BarChart>
      </ChartContainer>
    </div>
  )
}

function Actuar({ a, fila = false }: { a: Analitica; fila?: boolean }) {
  return (
    <ul className={cn(fila ? "grid gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-4" : "divide-y")}>
      {a.acciones.map((x) => (
        <li key={x.t} className={cn(fila && "bg-card")}>
          <Link to={x.a} className={cn("group flex items-center gap-3 text-sm hover:text-primary", fila ? "px-4 py-3" : "py-2.5")}>
            <span className={cn("num min-w-7 text-lg font-semibold", x.n > 0 ? "text-foreground" : "text-muted-foreground")}>{x.n}</span>
            <span className="flex-1 text-muted-foreground group-hover:text-primary">{x.t}</span>
            <ArrowRight className="size-4 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  )
}

/** Solo superadministrador: última copia, ejecuciones con errores y auditoría reciente. */
function Sistema() {
  const { datos } = useStore()
  const copia = datos.copias.find((c) => c.estado === "VERIFICADA")
  const errores = datos.ejecuciones.filter((e) => e.resultado === "CON_ERRORES")
  const nombre = (id: string) => datos.usuarios.find((u) => u.id === id)?.nombre ?? (id === "sistema" ? "Sistema" : id)
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr]">
      <dl className="space-y-3 text-sm">
        <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Última copia verificada</dt><dd>{fecha(copia?.fecha ?? null)}</dd></div>
        <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Copias con fallo de integridad</dt><dd className={cn("num", datos.copias.some((c) => c.estado === "DANADA") && "text-mal")}>{datos.copias.filter((c) => c.estado === "DANADA").length}</dd></div>
        <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Ejecuciones con errores</dt><dd className={cn("num", errores.length && "text-mal")}>{errores.length}</dd></div>
        {errores.map((e) => <p key={e.id} className="text-xs text-muted-foreground">{e.tarea} · {fecha(e.fecha)}: {e.motivo}</p>)}
        <Link to="/salud" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">Ver salud del sistema <ArrowRight className="size-3.5" /></Link>
      </dl>
      <div>
        <h3 className="mb-2 text-sm text-muted-foreground">Últimos registros de auditoría</h3>
        <ol className="space-y-2 text-sm">
          {datos.auditoria.slice(0, 5).map((x) => (
            <li key={x.id} className="grid grid-cols-[7.5rem_1fr] gap-3">
              <span className="num text-xs text-muted-foreground">{x.fecha}</span>
              <span className="min-w-0 truncate"><span className="font-medium">{nombre(x.usuario)}</span> · {x.accion} · <span className="text-muted-foreground">{x.entidad}</span></span>
            </li>
          ))}
        </ol>
        <Link to="/auditoria" className="mt-2 inline-flex items-center gap-1 text-sm text-primary hover:underline">Ver auditoría completa <ArrowRight className="size-3.5" /></Link>
      </div>
    </div>
  )
}

/** Objetivos mensuales editables (CU-42) con su historial. */
function Objetivos() {
  const { datos, usuario, actualizar } = useStore()
  return (
    <ul className="space-y-3">
      {datos.objetivos.map((o) => (
        <li key={o.id} className="grid grid-cols-[1fr_8rem] items-center gap-3 text-sm">
          <span>Objetivo de {o.tipo === "FACTURACION" ? "facturación" : "cobro"} mensual
            {o.historial.length > 0 && <span className="block text-xs text-muted-foreground">Anterior: {o.historial.map((h) => `${dinero(h.importe)} (${fecha(h.fecha)})`).join(" · ")}</span>}
          </span>
          <Input aria-label={`Objetivo de ${o.tipo === "FACTURACION" ? "facturación" : "cobro"} mensual`} type="number" min={100} step={100} className="num h-8 text-right" defaultValue={o.importe} onBlur={(e) => {
            const v = Number(e.target.value)
            if (!(v > 0)) { e.target.value = String(o.importe); toast.error("El objetivo debe ser mayor que 0"); return }
            if (v === o.importe) return
            actualizar((d) => { const x = d.objetivos.find((y) => y.id === o.id)!; x.historial.push({ fecha: d.config.hoy, usuario: usuario!.id, importe: x.importe }); x.importe = v; auditar(d, usuario!.id, "Objetivo modificado", o.tipo, "—", String(o.importe), String(v)) })
            toast.success("Objetivo actualizado")
          }} />
        </li>
      ))}
    </ul>
  )
}

/** Barra de filtros común: afecta a todo el dashboard y se guarda en la URL. */
function useFiltros() {
  const [sp, setSp] = useSearchParams()
  const fl: Filtros = { responsable: sp.get("responsable") ?? "", sector: sp.get("sector") ?? "" }
  const poner = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); setSp(n, { replace: true }) }
  return { fl, poner, sp, setSp }
}

function BarraFiltros({ a, fl, poner }: { a: Analitica; fl: Filtros; poner: (k: string, v: string) => void }) {
  const { datos } = useStore()
  const sectores = [...new Set(datos.clientes.map((c) => c.sector).filter(Boolean))].sort()
  const exportar = () => descargarCSV("dashboard.csv", [["Mes", "Facturado", "Cobrado", "Año anterior", "Objetivo"], ...a.meses.map((m) => [mesLargo(m.desde), m.facturado, m.cobrado, m.anterior, m.objetivo])])
  const sel = "h-8 rounded-md border bg-card px-2 text-sm"
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select aria-label="Responsable" className={sel} value={fl.responsable} onChange={(e) => poner("responsable", e.target.value)}>
        <option value="">Todos los responsables</option>
        {datos.usuarios.filter((u) => datos.clientes.some((c) => c.responsable === u.id)).map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
      </select>
      <select aria-label="Sector" className={sel} value={fl.sector} onChange={(e) => poner("sector", e.target.value)}>
        <option value="">Todos los sectores</option>
        {sectores.map((s) => <option key={s}>{s}</option>)}
      </select>
      <Button size="sm" variant="outline" onClick={exportar}><Download /> Exportar CSV</Button>
    </div>
  )
}

/* ═════════════════════════ Composición ═════════════════════════
   Todo a la vista en una pantalla ancha: franja de indicadores tipo tabla y rejilla de 12 columnas. */
function Panel_({ a }: { a: Analitica }) {
  const { esSuper } = useStore()
  const cifras: [string, string, string, string?][] = [
    ["Facturación del mes", dinero(a.actual.facturado), `${a.objetivo ? Math.round((a.actual.facturado / a.objetivo) * 100) : 0} % del objetivo (${dinero(a.objetivo)})`],
    ["Cobros del mes", dinero(a.actual.cobrado), `${a.objetivoCobro ? Math.round((a.actual.cobrado / a.objetivoCobro) * 100) : 0} % del objetivo (${dinero(a.objetivoCobro)})`],
    ["Saldo pendiente", dinero(a.deuda), `de ello, ${dinero(a.vencida)} vencido`, a.vencida > 0 ? "mal" : undefined],
    ["Periodo medio de cobro", `${a.dso} días`, `plazo medio pactado: ${a.plazoMedio} días`, a.dso > a.plazoMedio ? "aviso" : undefined],
    ["Ingresos recurrentes (MRR)", dinero(a.mrrFin), `variación mensual: ${a.mrrFin - a.mrrInicio >= 0 ? "+" : ""}${dinero(a.mrrFin - a.mrrInicio)}`],
  ]
  return (
    <div className="space-y-4">
      <dl className="grid gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-3 xl:grid-cols-5">
        {cifras.map(([k, v, s, tono]) => (
          <div key={k} className="bg-card px-4 py-3">
            <dt className="text-xs text-muted-foreground">{k}</dt>
            <dd className={cn("num mt-0.5 text-xl font-semibold tracking-tight", tono === "mal" && "text-mal", tono === "aviso" && "text-aviso-texto")}>{v}</dd>
            <dd className="num text-xs text-muted-foreground">{s}</dd>
          </div>
        ))}
      </dl>
      <div className="grid gap-4 xl:grid-cols-12">
        <Panel className="xl:col-span-8" titulo="Facturación y cobros" sub="Últimos 12 meses frente al objetivo y al ejercicio anterior."><Evolucion a={a} alto="h-64" /></Panel>
        <Panel className="xl:col-span-4" titulo="Tareas pendientes"><Actuar a={a} /></Panel>
        <Panel className="xl:col-span-4" titulo="Antigüedad del saldo pendiente"><Antiguedad a={a} /></Panel>
        <Panel className="xl:col-span-4" titulo="Previsión de cobros" sub="Según el periodo medio de pago de cada cliente."><Prevision a={a} /></Panel>
        <Panel className="xl:col-span-4" titulo="Ingresos recurrentes"><Recurrentes a={a} alto="h-36" /></Panel>
        <Panel className="xl:col-span-7" titulo="Rendimiento por responsable"><Responsables a={a} compacto /></Panel>
        <Panel className="xl:col-span-5" titulo="Periodo medio de cobro por cliente" sub="Los cinco clientes con mayor plazo real de pago."><Lentos a={a} /></Panel>
        <Panel className="xl:col-span-7" titulo="Ciclo de facturación" sub="Facturas de los últimos 90 días."><Embudo a={a} /></Panel>
        <Panel className="xl:col-span-5" titulo="Objetivos mensuales"><Objetivos /></Panel>
        {esSuper && <Panel className="xl:col-span-12" titulo="Sistema"><Sistema /></Panel>}
      </div>
    </div>
  )
}

/* ═════════════════════════ Página ═════════════════════════ */

export function Dashboard() {
  const { datos } = useStore()
  const { fl, poner } = useFiltros()
  const a = React.useMemo(() => analizar(datos, fl), [datos, fl.responsable, fl.sector]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div>
      <Cabecera titulo="Dashboard" sub={a.otraDivisa > 0 ? <span className="text-aviso-texto">{a.otraDivisa} facturas en divisa distinta del euro excluidas de los totales</span> : undefined}>
        <BarraFiltros a={a} fl={fl} poner={poner} />
      </Cabecera>
      {a.clientes === 0 ? <Estado texto="Ningún cliente con estos filtros" tono="neutro" /> : <Panel_ a={a} />}
    </div>
  )
}
