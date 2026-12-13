import { Link } from "react-router"
import { ChevronRight } from "lucide-react"
import { useCartera, useStore } from "@/data/store"
import { dinero, diasEntre, fecha, pendiente, total } from "@/lib/negocio"
import { Vacio } from "@/components/comun"
import { cn } from "@/lib/utils"

export interface Tarea { a: string; titulo: string; detalle: string; importe?: number; urgencia: 0 | 1 | 2 }

/** Tareas pendientes del usuario, de más a menos urgente. Las usan Hoy e Inicio. */
export function useTareas(): Tarea[] {
  const { datos, esAdmin } = useStore()
  const c = useCartera()
  const hoy = datos.config.hoy
  const nombre = (id: string) => datos.clientes.find((x) => x.id === id)?.nombre ?? ""

  const tareas: Tarea[] = [
    ...c.cobros.filter((m) => m.estado === "CON_DISCREPANCIA").map((m) => ({
      a: `/cobros/${m.id}`, titulo: `Cobro de ${m.ordenante} sin asignar`, detalle: m.motivo, importe: m.importe, urgencia: 2 as const,
    })),
    ...c.incidencias.filter((i) => i.estado === "ABIERTA").map((i) => ({
      a: `/incidencias/${i.id}`, titulo: `${i.tipo} · ${nombre(i.cliente)}`, detalle: i.descripcion, urgencia: (i.prioridad === "ALTA" ? 2 : 1) as 0 | 1 | 2,
    })),
    ...c.facturas.filter((f) => f.estado === "VENCIDA").map((f) => ({
      a: `/facturas/${f.id}`, titulo: `${f.numero} vencida · ${nombre(f.cliente)}`,
      detalle: `Venció hace ${diasEntre(f.vencimiento!, hoy)} días`, importe: pendiente(f), urgencia: 1 as const,
    })),
    ...(esAdmin ? datos.aprobaciones.filter((a) => a.estado === "PENDIENTE").map((a) => {
      const f = datos.facturas.find((x) => x.id === a.factura)!
      return { a: "/aprobaciones", titulo: `Aprobar factura de ${nombre(f.cliente)}`, detalle: a.motivo, importe: total(f), urgencia: 1 as const }
    }) : []),
    ...c.clientes.filter((x) => x.estado === "PENDIENTE_VALIDACION").map((x) => ({
      a: `/clientes/${x.id}`, titulo: `Validar a ${x.nombre}`, detalle: "Alta nueva pendiente de revisar sus datos fiscales", urgencia: 0 as const,
    })),
    ...c.facturas.filter((f) => f.estado === "BORRADOR").map((f) => ({
      a: `/facturas/${f.id}`, titulo: `Borrador para ${nombre(f.cliente)}`, detalle: "Sin emitir todavía", importe: total(f), urgencia: 0 as const,
    })),
  ].sort((a, b) => b.urgencia - a.urgencia)

  return tareas
}

export function Hoy() {
  const { datos, usuario } = useStore()
  const c = useCartera()
  const hoy = datos.config.hoy
  const tareas = useTareas()
  const porCobrar = c.facturas.reduce((s, f) => s + pendiente(f), 0)
  const vencido = c.facturas.filter((f) => f.estado === "VENCIDA").reduce((s, f) => s + pendiente(f), 0)
  const dia = new Date(hoy + "T00:00:00").toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" })

  return (
    <div className="space-y-8">
      <div>
        <p className="text-sm text-muted-foreground first-letter:uppercase">{dia}</p>
        <h1 className="mt-1 text-[28px] leading-tight font-semibold tracking-tight">
          {tareas.length ? `Buenos días, ${usuario!.nombre.split(" ")[0]}. Tienes ${tareas.length} cosas pendientes.` : `Buenos días, ${usuario!.nombre.split(" ")[0]}. Todo al día.`}
        </h1>
        <p className="num mt-2 text-muted-foreground">
          {dinero(porCobrar)} por cobrar{vencido > 0 && <>, de los que <span className="font-medium text-mal">{dinero(vencido)} ya han vencido</span></>}.
        </p>
      </div>

      {tareas.length === 0 ? (
        <Vacio logro titulo="No hay nada esperando por ti">Las facturas nuevas y los cobros que necesiten revisión aparecerán aquí.</Vacio>
      ) : (
        <ul className="divide-y rounded-lg border bg-card">
          {tareas.map((t, i) => (
            <li key={i}>
              <Link to={t.a} className="flex items-center gap-4 px-4 py-3.5 hover:bg-muted/60 focus-visible:bg-muted/60">
                <span className={cn("h-9 w-1 shrink-0 rounded-full", t.urgencia === 2 ? "bg-mal" : t.urgencia === 1 ? "bg-aviso" : "bg-border")}
                  aria-label={["Puede esperar", "Esta semana", "Urgente"][t.urgencia]} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{t.titulo}</span>
                  <span className="block truncate text-sm text-muted-foreground">{t.detalle}</span>
                </span>
                {t.importe !== undefined && <span className="num shrink-0 font-medium">{dinero(t.importe)}</span>}
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">Datos a {fecha(hoy)}.</p>
    </div>
  )
}
