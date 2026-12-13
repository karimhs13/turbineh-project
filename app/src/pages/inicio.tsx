import { Link } from "react-router"
import { ArrowRight, ChevronRight } from "lucide-react"
import { useCartera, useStore } from "@/data/store"
import { dinero, pendiente, total } from "@/lib/negocio"
import { cn } from "@/lib/utils"
import { useTareas } from "./hoy"
import { GraficaFacturacion } from "@/components/graficas"

/** Ventana del panel: cifra que pide actuar + enlace a la lista ya filtrada. */
function Ventana({ a, titulo, cifra, detalle, tono, grande }: {
  a: string; titulo: string; cifra: string; detalle: string; tono?: "mal" | "aviso" | "bien"; grande?: boolean
}) {
  return (
    <Link to={a} className={cn("group flex flex-col justify-between rounded-lg border bg-card p-4 sm:p-5 transition-colors hover:border-primary/40 focus-visible:border-primary", grande && "col-span-2")}>
      <span className="flex items-center justify-between text-sm text-muted-foreground">
        {titulo}
        <ArrowRight className="size-4 -translate-x-1 opacity-0 transition-[opacity,transform] duration-150 ease-out group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100" aria-hidden />
      </span>
      <span className={cn("num mt-3 block font-semibold tracking-tight", grande ? "text-3xl sm:text-4xl" : "text-2xl",
        tono === "mal" && "text-mal", tono === "aviso" && "text-aviso-texto", tono === "bien" && "text-bien")}>{cifra}</span>
      <span className="mt-1 block text-sm text-muted-foreground">{detalle}</span>
    </Link>
  )
}

export function Inicio() {
  const { datos, usuario, esAdmin } = useStore()
  const c = useCartera()
  const tareas = useTareas()
  const hoy = datos.config.hoy
  const mes = hoy.slice(0, 7)

  const porCobrar = c.facturas.reduce((s, f) => s + pendiente(f), 0)
  const vencidas = c.facturas.filter((f) => f.estado === "VENCIDA")
  const vencido = vencidas.reduce((s, f) => s + pendiente(f), 0)
  const delMes = c.facturas.filter((f) => f.emision?.startsWith(mes) && !["ANULADA", "RECTIFICADA"].includes(f.estado))
  const facturadoMes = delMes.reduce((s, f) => s + total(f), 0)
  const cobradoMes = delMes.reduce((s, f) => s + f.cobrado, 0)
  const retenidos = c.cobros.filter((m) => m.estado === "CON_DISCREPANCIA")
  const abiertas = c.incidencias.filter((i) => i.estado === "ABIERTA" || i.estado === "EN_REVISION")
  const urgentes = abiertas.filter((i) => i.prioridad === "ALTA").length
  const aprobaciones = datos.aprobaciones.filter((a) => a.estado === "PENDIENTE").length
  const porValidar = c.clientes.filter((x) => x.estado === "PENDIENTE_VALIDACION").length
  const borradores = c.facturas.filter((f) => f.estado === "BORRADOR").length

  const deudaDe = (id: string) => c.facturas.filter((f) => f.cliente === id).reduce((s, f) => s + pendiente(f), 0)
  const mayorDeuda = c.clientes.map((x) => ({ x, d: deudaDe(x.id) })).filter((r) => r.d > 0).sort((a, b) => b.d - a.d).slice(0, 4)
  const paises = Object.entries(c.clientes.reduce<Record<string, number>>((m, x) => ({ ...m, [x.pais]: (m[x.pais] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1])
  const maxPais = Math.max(...paises.map((p) => p[1]), 1)
  const pct = facturadoMes ? Math.round((cobradoMes / facturadoMes) * 100) : 0

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-[28px] leading-tight font-semibold tracking-tight">Hola, {usuario!.nombre.split(" ")[0]}</h1>
        <p className="mt-1 text-muted-foreground">{esAdmin ? "Resumen de todos los clientes." : "Resumen de tu cartera."}</p>
      </div>

      <section aria-label="Resumen" className="grid grid-cols-2 gap-3 lg:grid-cols-4 [&>*]:min-w-0">
        <Ventana grande a="/facturas?cobro=pendiente,vencida" titulo="Por cobrar" cifra={dinero(porCobrar)}
          detalle={vencido ? `${dinero(vencido)} vencidos en ${vencidas.length} ${vencidas.length === 1 ? "factura" : "facturas"}` : "Nada vencido"} />
        <Ventana a="/cobros" titulo="Cobros sin asignar" cifra={String(retenidos.length)} tono={retenidos.length ? "aviso" : undefined}
          detalle={retenidos.length ? `${dinero(retenidos.reduce((s, m) => s + m.importe, 0))} esperando factura` : "Todo conciliado"} />
        <Ventana a="/incidencias" titulo="Incidencias abiertas" cifra={String(abiertas.length)} tono={urgentes ? "mal" : undefined}
          detalle={urgentes ? `${urgentes} de prioridad alta` : "Ninguna urgente"} />
        <Ventana grande a="/facturas?periodo=mes" titulo="Facturado este mes" cifra={dinero(facturadoMes)} detalle={`${pct} % cobrado · ${dinero(cobradoMes)}`} />
        <Ventana a="/clientes" titulo="Clientes" cifra={String(c.clientes.length)}
          detalle={porValidar ? `${porValidar} por validar` : "Todos validados"} />
        {esAdmin
          ? <Ventana a="/aprobaciones" titulo="Aprobaciones" cifra={String(aprobaciones)} tono={aprobaciones ? "aviso" : undefined} detalle={aprobaciones ? "Facturas esperando tu visto bueno" : "Nada pendiente"} />
          : <Ventana a="/facturas?estado=BORRADOR" titulo="Borradores" cifra={String(borradores)} detalle={borradores ? "Sin emitir todavía" : "Ninguno"} />}
      </section>

      {esAdmin && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
          <GraficaFacturacion facturas={c.facturas} hoy={hoy} />
        </div>
      )}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <section className="rounded-lg border bg-card">
          <header className="flex items-center justify-between border-b px-4 py-3">
            <h2 className="font-semibold">Lo más urgente</h2>
            <Link to="/hoy" className="text-sm text-primary hover:underline">Ver las {tareas.length} tareas</Link>
          </header>
          {tareas.length === 0 ? <p className="px-4 py-8 text-center text-muted-foreground">Nada pendiente. Buen trabajo.</p> : (
            <ul className="divide-y">
              {tareas.slice(0, 4).map((t, i) => (
                <li key={i}>
                  <Link to={t.a} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/60">
                    <span className={cn("h-8 w-1 shrink-0 rounded-full", t.urgencia === 2 ? "bg-mal" : t.urgencia === 1 ? "bg-aviso" : "bg-border")} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{t.titulo}</span>
                      <span className="block truncate text-xs text-muted-foreground">{t.detalle}</span>
                    </span>
                    {t.importe !== undefined && <span className="num text-sm font-medium">{dinero(t.importe)}</span>}
                    <ChevronRight className="size-4 text-muted-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="space-y-6">
          <section className="rounded-lg border bg-card">
            <header className="border-b px-4 py-3"><h2 className="font-semibold">Quién debe más</h2></header>
            <ul className="divide-y">
              {mayorDeuda.map(({ x, d }) => (
                <li key={x.id}>
                  <Link to={`/clientes/${x.id}`} className="flex justify-between gap-3 px-4 py-2.5 text-sm hover:bg-muted/60">
                    <span className="truncate">{x.nombre}</span><span className="num font-medium">{dinero(d)}</span>
                  </Link>
                </li>
              ))}
              {mayorDeuda.length === 0 && <li className="px-4 py-4 text-sm text-muted-foreground">Nadie debe nada.</li>}
            </ul>
          </section>
          <section className="rounded-lg border bg-card">
            <header className="border-b px-4 py-3"><h2 className="font-semibold">Clientes por país</h2></header>
            <ul className="space-y-1 p-2">
              {paises.map(([p, n]) => (
                <li key={p}>
                  <Link to={`/clientes?pais=${encodeURIComponent(p)}`} className="grid grid-cols-[6rem_1fr_2rem] items-center gap-3 rounded-md px-2 py-1.5 text-sm hover:bg-muted/60">
                    <span className="truncate">{p}</span>
                    <span className="llenar h-2 rounded-full bg-primary/80" style={{ width: `${(n / maxPais) * 100}%` }} aria-hidden />
                    <span className="num text-right text-muted-foreground">{n}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  )
}
