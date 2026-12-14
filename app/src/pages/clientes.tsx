import * as React from "react"
import { Link, useNavigate, useSearchParams } from "react-router"
import { Plus, Star, Bookmark } from "lucide-react"
import { toast } from "sonner"
import { useCartera, useStore } from "@/data/store"
import { ESTADO_CLIENTE, dinero, pendiente, sumarDias } from "@/lib/negocio"
import { Cabecera, Estado, Exportar, Faceta, QuitarFiltros, Vacio } from "@/components/comun"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Checkbox } from "@/components/ui/checkbox"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { NuevoCliente } from "./nuevo-cliente"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import type { EstadoCliente } from "@/data/types"

const FACETAS = ["pais", "provincia", "sector", "estado", "resp"] as const

function contar<T>(xs: T[], k: (x: T) => string) {
  const m = new Map<string, number>()
  xs.forEach((x) => m.set(k(x), (m.get(k(x)) ?? 0) + 1))
  return [...m].sort((a, b) => a[0].localeCompare(b[0])).map(([valor, n]) => ({ valor, texto: valor, n }))
}

export function Clientes() {
  const { datos, usuario, esAdmin, actualizar } = useStore()
  const c = useCartera()
  const [sp, setSp] = useSearchParams()
  const ir = useNavigate()
  const [sel, setSel] = React.useState<string[]>([])
  const [nuevo, setNuevo] = React.useState(false)
  const [deleg, setDeleg] = React.useState<{ usuario: string; hasta: string } | null>(null)

  // El filtro vive en la URL: se puede guardar como vista y compartir el enlace.
  const lista = (k: string) => sp.get(k)?.split(",").filter(Boolean) ?? []
  const poner = (k: string, v: string[] | string) => {
    const n = new URLSearchParams(sp)
    const s = Array.isArray(v) ? v.join(",") : v
    if (s) n.set(k, s); else n.delete(k)
    if (k === "pais") n.delete("provincia")
    setSp(n, { replace: true })
  }
  const q = sp.get("q") ?? ""
  const grupo = sp.get("grupo") ?? "todos"
  const hoy = datos.config.hoy
  const deuda = (id: string) => c.facturas.filter((f) => f.cliente === id).reduce((s, f) => s + pendiente(f), 0)
  const nombreUsuario = (id: string) => datos.usuarios.find((u) => u.id === id)?.nombre ?? id

  const filtrados = c.clientes.filter((x) => {
    const texto = `${x.nombre} ${x.razonSocial} ${x.cif}`.toLowerCase()
    if (q && !texto.includes(q.toLowerCase())) return false
    if (grupo === "favoritos" && !x.favorito) return false
    if (grupo === "recientes" && x.creado < sumarDias(hoy, -30)) return false
    if (grupo === "deuda" && deuda(x.id) <= 0) return false
    const vals: Record<(typeof FACETAS)[number], string> = { pais: x.pais, provincia: x.provincia, sector: x.sector, estado: x.estado, resp: x.responsable }
    return FACETAS.every((k) => !lista(k).length || lista(k).includes(vals[k]))
  })
  const hayFiltros = q || grupo !== "todos" || FACETAS.some((k) => lista(k).length)
  const paises = lista("pais")
  const misVistas = datos.vistas.filter((v) => v.usuario === usuario!.id && v.pantalla === "clientes")

  const [nombreVista, setNombreVista] = React.useState<string | null>(null)
  const guardarVista = (nombre: string) => {
    setNombreVista(null)
    actualizar((d) => { d.vistas.push({ id: crypto.randomUUID(), usuario: usuario!.id, pantalla: "clientes", nombre, query: sp.toString() }) })
    toast.success(`Vista «${nombre}» guardada`)
  }
  const todosSel = filtrados.length > 0 && filtrados.every((x) => sel.includes(x.id))

  return (
    <div>
      <Cabecera titulo="Clientes" sub={`${filtrados.length} de ${c.clientes.length} ${esAdmin ? "clientes" : "clientes de tu cartera"}`}>
        <Exportar pantalla="Clientes" filas={() => [
          ["Nombre", "NIF", "País", "Provincia", "Sector", "Estado", "Responsable", "Pendiente"],
          ...filtrados.map((x) => [x.nombre, x.cif, x.pais, x.provincia, x.sector, ESTADO_CLIENTE[x.estado].texto, nombreUsuario(x.responsable), deuda(x.id)]),
        ]} />
        <Button onClick={() => setNuevo(true)}><Plus /> Nuevo cliente</Button>
      </Cabecera>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <ToggleGroup type="single" variant="outline" size="sm" value={grupo} onValueChange={(v) => v && poner("grupo", v === "todos" ? "" : v)}>
          <ToggleGroupItem value="todos">Todos</ToggleGroupItem>
          <ToggleGroupItem value="favoritos">Favoritos</ToggleGroupItem>
          <ToggleGroupItem value="recientes">Recientes</ToggleGroupItem>
          <ToggleGroupItem value="deuda">Con deuda</ToggleGroupItem>
        </ToggleGroup>
        {(misVistas.length > 0 || hayFiltros) && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="ghost" size="sm" className="h-8"><Bookmark /> Vistas</Button></DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {misVistas.length > 0 && <DropdownMenuLabel className="text-muted-foreground">Tus vistas guardadas</DropdownMenuLabel>}
              {misVistas.map((v) => <DropdownMenuItem key={v.id} onSelect={() => setSp(new URLSearchParams(v.query))}>{v.nombre}</DropdownMenuItem>)}
              {misVistas.length > 0 && hayFiltros && <DropdownMenuSeparator />}
              {hayFiltros && <DropdownMenuItem onSelect={() => setNombreVista("")}>Guardar estos filtros como vista</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Input className="h-8 w-full sm:w-60" placeholder="Filtrar por nombre o NIF" value={q} onChange={(e) => poner("q", e.target.value)} />
        <Faceta titulo="País" opciones={contar(c.clientes, (x) => x.pais)} valor={paises} onChange={(v) => poner("pais", v)} />
        <Faceta titulo="Provincia" valor={lista("provincia")} onChange={(v) => poner("provincia", v)}
          opciones={contar(c.clientes.filter((x) => !paises.length || paises.includes(x.pais)), (x) => x.provincia)} />
        <Faceta titulo="Sector" opciones={contar(c.clientes, (x) => x.sector)} valor={lista("sector")} onChange={(v) => poner("sector", v)} />
        <Faceta titulo="Estado" valor={lista("estado")} onChange={(v) => poner("estado", v)}
          opciones={contar(c.clientes, (x) => x.estado).map((o) => ({ ...o, texto: ESTADO_CLIENTE[o.valor as EstadoCliente].texto }))} />
        {esAdmin && <Faceta titulo="Responsable" valor={lista("resp")} onChange={(v) => poner("resp", v)}
          opciones={contar(c.clientes, (x) => x.responsable).map((o) => ({ ...o, texto: nombreUsuario(o.valor) }))} />}
        {hayFiltros && <QuitarFiltros onClick={() => setSp(new URLSearchParams(), { replace: true })} />}
      </div>

      {sel.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-md bg-accent px-3 py-2 text-sm">
          <span className="font-medium">{sel.length} seleccionados</span>
          <Button size="sm" variant="ghost" onClick={() => { actualizar((d) => d.clientes.forEach((x) => { if (sel.includes(x.id)) x.favorito = true })); toast.success("Marcados como favoritos"); setSel([]) }}>
            <Star /> Marcar favoritos
          </Button>
          {esAdmin && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button size="sm" variant="ghost">Cambiar responsable</Button></DropdownMenuTrigger>
              <DropdownMenuContent>
                {datos.usuarios.map((u) => (
                  <DropdownMenuItem key={u.id} onSelect={() => {
                    actualizar((d) => d.clientes.forEach((x) => { if (sel.includes(x.id)) { x.responsable = u.id; d.historial.push({ cliente: x.id, fecha: hoy, texto: `Responsable cambiado a ${u.nombre}` }) } }))
                    toast.success(`${sel.length} clientes asignados a ${u.nombre}`); setSel([])
                  }}>{u.nombre}</DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {esAdmin && <Button size="sm" variant="ghost" onClick={() => setDeleg({ usuario: "", hasta: "" })}>Delegar temporalmente</Button>}
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setSel([])}>Cancelar</Button>
        </div>
      )}

      {filtrados.length === 0 ? (
        <Vacio titulo="Ningún cliente cumple estos filtros">Quita algún filtro o busca por otro nombre.</Vacio>
      ) : (
        <>
          <div className="hidden rounded-lg border bg-card md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10"><Checkbox aria-label="Seleccionar todos" checked={todosSel} onCheckedChange={(v) => setSel(v ? filtrados.map((x) => x.id) : [])} /></TableHead>
                  <TableHead>Cliente</TableHead>
                  <TableHead>Ubicación</TableHead>
                  <TableHead>Sector</TableHead>
                  {esAdmin && <TableHead>Responsable</TableHead>}
                  <TableHead>Estado</TableHead>
                  <TableHead className="text-right">Pendiente</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtrados.map((x) => (
                  <TableRow key={x.id} className="cursor-pointer" data-state={sel.includes(x.id) ? "selected" : undefined} onClick={() => ir(`/clientes/${x.id}`)}>
                    <TableCell onClick={(e) => e.stopPropagation()}>
                      <Checkbox aria-label={`Seleccionar ${x.nombre}`} checked={sel.includes(x.id)} onCheckedChange={(v) => setSel(v ? [...sel, x.id] : sel.filter((s) => s !== x.id))} />
                    </TableCell>
                    <TableCell>
                      <Link to={`/clientes/${x.id}`} className="font-medium hover:underline" onClick={(e) => e.stopPropagation()}>{x.nombre}</Link>
                      {x.favorito && <Star className="ml-1.5 inline size-3.5 fill-aviso text-aviso" aria-label="Favorito" />}
                      <div className="text-xs text-muted-foreground">{x.cif}</div>
                    </TableCell>
                    <TableCell>{x.provincia}<div className="text-xs text-muted-foreground">{x.pais}</div></TableCell>
                    <TableCell className="text-muted-foreground">{x.sector}</TableCell>
                    {esAdmin && <TableCell>{nombreUsuario(x.responsable)}</TableCell>}
                    <TableCell><Estado {...ESTADO_CLIENTE[x.estado]} /></TableCell>
                    <TableCell className="num text-right font-medium">{deuda(x.id) ? dinero(deuda(x.id)) : <span className="text-muted-foreground">—</span>}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <ul className="space-y-2 md:hidden">
            {filtrados.map((x) => (
              <li key={x.id}>
                <Link to={`/clientes/${x.id}`} className="block rounded-lg border bg-card p-4">
                  <div className="flex items-start justify-between gap-3">
                    <span className="font-medium">{x.nombre}</span>
                    <Estado {...ESTADO_CLIENTE[x.estado]} />
                  </div>
                  <div className="mt-1 flex justify-between text-sm text-muted-foreground">
                    <span>{x.provincia}, {x.pais}</span>
                    <span className="num font-medium text-foreground">{deuda(x.id) ? dinero(deuda(x.id)) : ""}</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
      <Dialog open={nombreVista !== null} onOpenChange={(o) => !o && setNombreVista(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>Guardar vista</DialogTitle><DialogDescription>Guarda estos filtros para volver a ellos con un clic.</DialogDescription></DialogHeader>
          <form id="vista" onSubmit={(e) => { e.preventDefault(); if (nombreVista?.trim()) guardarVista(nombreVista.trim()) }}>
            <Input autoFocus aria-label="Nombre de la vista" placeholder="Por ejemplo: Salud en La Rioja" value={nombreVista ?? ""} onChange={(e) => setNombreVista(e.target.value)} />
          </form>
          <DialogFooter><Button variant="outline" onClick={() => setNombreVista(null)}>Cancelar</Button><Button type="submit" form="vista" disabled={!nombreVista?.trim()}>Guardar vista</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!deleg} onOpenChange={(o) => !o && setDeleg(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>Delegar {sel.length} clientes</DialogTitle><DialogDescription>El responsable no cambia; la otra persona los ve hasta la fecha de fin.</DialogDescription></DialogHeader>
          {deleg && <div className="space-y-3">
            <select aria-label="Delegar en" className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={deleg.usuario} onChange={(e) => setDeleg({ ...deleg, usuario: e.target.value })}>
              <option value="">Delegar en…</option>
              {datos.usuarios.filter((u) => u.activo !== false).map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
            </select>
            <Input type="date" aria-label="Hasta" min={hoy} value={deleg.hasta} onChange={(e) => setDeleg({ ...deleg, hasta: e.target.value })} />
          </div>}
          <DialogFooter><Button variant="outline" onClick={() => setDeleg(null)}>Cancelar</Button>
            <Button disabled={!deleg?.usuario || !deleg.hasta} onClick={() => {
              const u = nombreUsuario(deleg!.usuario)
              actualizar((d) => d.clientes.forEach((x) => { if (sel.includes(x.id)) { x.delegado = { ...deleg! }; d.historial.push({ cliente: x.id, fecha: hoy, texto: `Delegado a ${u} hasta ${deleg!.hasta}` }) } }))
              toast.success(`${sel.length} clientes delegados a ${u}`); setSel([]); setDeleg(null)
            }}>Delegar</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <NuevoCliente abierto={nuevo} onCerrar={() => setNuevo(false)} />
    </div>
  )
}
