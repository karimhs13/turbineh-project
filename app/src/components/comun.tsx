import * as React from "react"
import { Check, ChevronDown, Download, X } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { FASES, descargarCSV, faseDe } from "@/lib/negocio"
import type { Factura } from "@/data/types"
import { useStore } from "@/data/store"

type Tono = "neutro" | "acento" | "bien" | "aviso" | "mal"
const TONOS: Record<Tono, string> = {
  neutro: "bg-muted text-muted-foreground",
  acento: "bg-accent text-accent-foreground",
  bien: "bg-bien/12 text-bien",
  aviso: "bg-aviso/14 text-aviso-texto",
  mal: "bg-mal/12 text-mal",
}

export function Estado({ texto, tono }: { texto: string; tono: Tono }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap", TONOS[tono])}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      {texto}
    </span>
  )
}

/** Cabecera de página: título, subtítulo y la acción principal a la derecha. */
export function Cabecera({ titulo, sub, children }: { titulo: string; sub?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-[28px] leading-tight font-semibold tracking-tight">{titulo}</h1>
        {sub && <p className="mt-1 text-muted-foreground">{sub}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  )
}

/**
 * Línea de vida de la factura: el elemento distintivo de la interfaz.
 * `mini` es la versión de una fila de tabla (solo trazo); la grande lleva etiquetas.
 */
export function LineaDeVida({ factura, mini }: { factura: Factura; mini?: boolean }) {
  const { indice, problema, cerrada } = faseDe(factura)
  const color = cerrada ? "bg-muted-foreground" : problema ? "bg-mal" : indice === 4 ? "bg-bien" : "bg-primary"
  if (mini)
    return (
      <div className="flex w-24 items-center gap-0.5" aria-label={`Fase: ${FASES[indice]}`} title={FASES[indice]}>
        {FASES.map((_, i) => (
          <span key={i} className={cn("h-1.5 flex-1 rounded-full", i <= indice ? color : "bg-border")} />
        ))}
      </div>
    )
  return (
    <ol className="grid grid-cols-5 gap-1" aria-label="Línea de vida de la factura">
      {FASES.map((f, i) => (
        <li key={f} className="min-w-0">
          <span className="block h-2 overflow-hidden rounded-full bg-border">
            {i <= indice && <span className={cn("llenar block h-full rounded-full", color)} style={{ animationDelay: `${i * 90}ms` }} />}
          </span>
          <span className={cn("mt-2 block truncate text-xs", i === indice ? "font-semibold text-foreground" : "text-muted-foreground")}
            aria-current={i === indice ? "step" : undefined}>
            {f}
          </span>
        </li>
      ))}
    </ol>
  )
}

/** Filtro por facetas (chips): varios valores de una misma propiedad. */
export function Faceta({ titulo, opciones, valor, onChange }: {
  titulo: string; opciones: { valor: string; texto: string; n?: number }[]; valor: string[]; onChange: (v: string[]) => void
}) {
  const activo = valor.length > 0
  const etiqueta = activo
    ? valor.length === 1 ? opciones.find((o) => o.valor === valor[0])?.texto ?? valor[0] : `${valor.length} seleccionados`
    : null
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className={cn("h-8 gap-1.5 border-dashed", activo && "border-solid border-primary/40 bg-accent")}>
          {titulo}
          {etiqueta && <span className="font-semibold text-primary">: {etiqueta}</span>}
          <ChevronDown className="size-3.5 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-60 p-0" align="start">
        <Command>
          {opciones.length > 6 && <CommandInput placeholder={`Buscar ${titulo.toLowerCase()}`} />}
          <CommandList>
            <CommandEmpty>Sin resultados</CommandEmpty>
            <CommandGroup>
              {opciones.map((o) => {
                const sel = valor.includes(o.valor)
                return (
                  <CommandItem key={o.valor} onSelect={() => onChange(sel ? valor.filter((v) => v !== o.valor) : [...valor, o.valor])}>
                    <span className={cn("flex size-4 items-center justify-center rounded-sm border", sel && "border-primary bg-primary text-primary-foreground")}>
                      {sel && <Check className="size-3" />}
                    </span>
                    <span className="flex-1">{o.texto}</span>
                    {o.n !== undefined && <span className="num text-xs text-muted-foreground">{o.n}</span>}
                  </CommandItem>
                )
              })}
            </CommandGroup>
            {activo && (
              <button className="w-full border-t px-3 py-2 text-left text-sm text-muted-foreground hover:text-foreground" onClick={() => onChange([])}>
                Quitar filtro
              </button>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

export function QuitarFiltros({ onClick }: { onClick: () => void }) {
  return (
    <Button variant="ghost" size="sm" className="h-8 text-muted-foreground" onClick={onClick}>
      <X /> Quitar filtros
    </Button>
  )
}

/** Exportar lo que se ve (NFR-42: solo filas visibles para el usuario) y dejar rastro (FR-80). */
export function Exportar({ pantalla, filas }: { pantalla: string; filas: () => (string | number)[][] }) {
  const { actualizar, usuario, datos } = useStore()
  const registrar = (formato: string, n: number) =>
    actualizar((d) => { d.exportaciones.push({ usuario: usuario!.id, fecha: datos.config.hoy, pantalla, filas: n, formato }) })
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline"><Download /> Exportar</Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => {
          const f = filas()
          descargarCSV(`turbine-${pantalla.toLowerCase()}-${datos.config.hoy}.csv`, f)
          registrar("CSV", f.length - 1)
          toast.success(`Exportadas ${f.length - 1} filas a CSV`)
        }}>CSV (Excel)</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => { registrar("PDF", filas().length - 1); setTimeout(() => window.print(), 50) }}>
          PDF (imprimir)
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Estado vacío: dice qué pasa y qué hacer. */
export function Vacio({ titulo, children }: { titulo: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed px-6 py-12 text-center">
      <p className="font-medium">{titulo}</p>
      {children && <div className="mt-1 text-sm text-muted-foreground">{children}</div>}
    </div>
  )
}
