import * as React from "react"
import { useNavigate } from "react-router"
import { Area, CartesianGrid, ComposedChart, Line, XAxis, YAxis } from "recharts"
import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { dinero, redondear, sumarDias, total } from "@/lib/negocio"
import type { Factura } from "@/data/types"

// Cobrado: línea fuerte en el color de acento. Facturado: línea discontinua neutra como referencia.
const config = {
  facturado: { label: "Facturado", color: "var(--graf-facturado)" },
  cobrado: { label: "Cobrado", color: "var(--graf-cobrado)" },
} satisfies ChartConfig

const compacto = new Intl.NumberFormat("es-ES", { notation: "compact", maximumFractionDigits: 1 })
const cuenta = (f: Factura) => !!f.numero && !["ANULADA", "RECTIFICADA"].includes(f.estado)

interface Tramo { etiqueta: string; desde: string; hasta: string; facturado: number; cobrado: number }

function tramos(facturas: Factura[], hoy: string, modo: "meses" | "semanas"): Tramo[] {
  const res: Tramo[] = []
  if (modo === "meses") {
    const [a, m] = hoy.split("-").map(Number)
    for (let i = 5; i >= 0; i--) {
      const d = new Date(Date.UTC(a, m - 1 - i, 1))
      const desde = d.toISOString().slice(0, 10)
      const hasta = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10)
      res.push({ etiqueta: d.toLocaleDateString("es-ES", { month: "short", timeZone: "UTC" }).replace(".", ""), desde, hasta, facturado: 0, cobrado: 0 })
    }
  } else {
    const dow = (new Date(hoy + "T00:00:00Z").getUTCDay() + 6) % 7 // 0 = lunes
    const lunes = sumarDias(hoy, -dow)
    for (let i = 11; i >= 0; i--) {
      const desde = sumarDias(lunes, -7 * i)
      res.push({ etiqueta: desde.slice(8, 10) + "/" + desde.slice(5, 7), desde, hasta: sumarDias(desde, 6), facturado: 0, cobrado: 0 })
    }
  }
  for (const f of facturas.filter(cuenta)) {
    const t = res.find((r) => f.emision! >= r.desde && f.emision! <= r.hasta)
    if (t) { t.facturado = redondear(t.facturado + total(f)); t.cobrado = redondear(t.cobrado + f.cobrado) }
  }
  return res
}

function Leyenda() {
  return (
    <ul className="flex gap-4 text-sm text-muted-foreground">
      {Object.entries(config).map(([k, v]) => (
        <li key={k} className="flex items-center gap-2">
          <svg width="18" height="4" aria-hidden><line x1="0" y1="2" x2="18" y2="2" stroke={v.color} strokeWidth={k === "cobrado" ? 2.5 : 1.75} strokeDasharray={k === "facturado" ? "4 3" : undefined} /></svg>
          {v.label}
        </li>
      ))}
    </ul>
  )
}

/** Facturado frente a cobrado por periodo. Pulsar una barra abre esas facturas (FR-88). */
export function GraficaFacturacion({ facturas, hoy }: { facturas: Factura[]; hoy: string }) {
  const [modo, setModo] = React.useState<"meses" | "semanas">("meses")
  const ir = useNavigate()
  const datos = tramos(facturas, hoy, modo)
  const abrir = (t: Tramo) => ir(`/facturas?periodo=rango&desde=${t.desde}&hasta=${t.hasta}`)

  return (
    <section className="rounded-lg border bg-card">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
        <div>
          <h2 className="font-semibold">Facturado y cobrado</h2>
          <p className="text-sm text-muted-foreground">Lo cobrado de lo facturado en cada periodo. Pulsa un punto para ver sus facturas.</p>
        </div>
        <ToggleGroup type="single" size="sm" variant="outline" value={modo} onValueChange={(v) => v && setModo(v as typeof modo)} aria-label="Periodo de la gráfica">
          <ToggleGroupItem value="meses">6 meses</ToggleGroupItem>
          <ToggleGroupItem value="semanas">12 semanas</ToggleGroupItem>
        </ToggleGroup>
      </header>
      <div className="px-2 pt-4 sm:px-4">
        <ChartContainer config={config} className="aspect-auto h-60 w-full">
          <ComposedChart data={datos} margin={{ top: 8, right: 12, left: 0, bottom: 0 }} className="cursor-pointer"
            onClick={(e) => { const i = Number(e?.activeTooltipIndex); if (!Number.isNaN(i) && datos[i]) abrir(datos[i]) }}>
            <defs>
              <linearGradient id="relleno-cobrado" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--color-cobrado)" style={{ stopOpacity: "var(--graf-relleno)" }} />
                <stop offset="100%" stopColor="var(--color-cobrado)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} strokeDasharray="2 4" strokeOpacity={0.6} />
            <XAxis dataKey="etiqueta" tickLine={false} axisLine={false} tickMargin={10} />
            <YAxis tickLine={false} axisLine={false} width={64} tickFormatter={(v: number) => compacto.format(v) + " €"} />
            <ChartTooltip cursor={{ stroke: "var(--border)", strokeWidth: 1 }} content={({ active, payload }) => {
              const t = payload?.[0]?.payload as Tramo | undefined
              if (!active || !t) return null
              return (
                <div className="num grid min-w-44 gap-1 rounded-md border bg-popover px-3 py-2 text-xs shadow-md">
                  <span className="font-medium">{modo === "meses" ? new Date(t.desde + "T00:00:00Z").toLocaleDateString("es-ES", { month: "long", year: "numeric", timeZone: "UTC" }) : `Semana del ${t.etiqueta}`}</span>
                  {(["cobrado", "facturado"] as const).map((k) => (
                    <span key={k} className="flex items-center justify-between gap-4">
                      <span className="text-muted-foreground">{config[k].label}</span>
                      {dinero(t[k])}
                    </span>
                  ))}
                  <span className="flex justify-between gap-4 border-t pt-1"><span className="text-muted-foreground">Sin cobrar</span>{dinero(redondear(t.facturado - t.cobrado))}</span>
                </div>
              )
            }} />
            <Line dataKey="facturado" type="monotone" stroke="var(--color-facturado)" strokeWidth={1.75} strokeDasharray="6 5" dot={false}
              activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }} animationDuration={600} />
            <Area dataKey="cobrado" type="monotone" stroke="var(--color-cobrado)" strokeWidth={2.5} fill="url(#relleno-cobrado)"
              activeDot={{ r: 5, strokeWidth: 2, stroke: "var(--card)" }} animationDuration={600} />
          </ComposedChart>
        </ChartContainer>
      </div>
      <div className="flex items-center justify-between gap-3 px-4 pt-1 pb-4">
        <Leyenda />
      </div>
    </section>
  )
}
