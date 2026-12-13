import * as React from "react"
import { NavLink, Outlet, useLocation, useNavigate } from "react-router"
import { ListTodo, Bell, CheckSquare, FileText, Home, LogOut, Menu, Search, TriangleAlert, Users, Wallet, FileSignature, BarChart3, LayoutDashboard, UserCog, Layers, Package, Upload, CalendarCheck, Settings, Mail, ScrollText, HeartPulse } from "lucide-react"
import { cn } from "@/lib/utils"
import { Marca } from "@/components/logo"
import { useCartera, useStore } from "@/data/store"
import { Button } from "@/components/ui/button"
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarHeader, SidebarInset, SidebarMenu,
  SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, SidebarProvider, useSidebar,
} from "@/components/ui/sidebar"
import { Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { useTareas } from "@/pages/hoy"
import { useTema } from "@/lib/tema"
import { dinero, pendiente, total } from "@/lib/negocio"

function useContadores() {
  const { datos, usuario, esAdmin } = useStore()
  const c = useCartera()
  return {
    cobros: c.cobros.filter((m) => m.estado === "CON_DISCREPANCIA").length,
    aprobaciones: esAdmin ? datos.aprobaciones.filter((a) => a.estado === "PENDIENTE").length : 0,
    incidencias: c.incidencias.filter((i) => i.estado === "ABIERTA" || i.estado === "EN_REVISION").length,
    avisos: datos.avisos.filter((a) => a.para === usuario?.id && !a.leido).length,
    tareas: useTareas().length,
  }
}

/** El logo lleva a Inicio; en móvil, además, cierra el menú. */
function MarcaInicio({ subtitulo }: { subtitulo: string }) {
  const { setOpenMobile } = useSidebar()
  return (
    <NavLink to="/" onClick={() => setOpenMobile(false)} aria-label="TurbineH, ir a Inicio" className="-m-1 rounded-md p-1 transition-opacity hover:opacity-80">
      <Marca subtitulo={subtitulo} />
    </NavLink>
  )
}

function Navegacion() {
  const { esAdmin, esSuper } = useStore()
  const n = useContadores()
  const { setOpenMobile } = useSidebar()
  const items = [
    { a: "/", t: "Inicio", i: Home },
    { a: "/hoy", t: "Hoy", i: ListTodo, n: n.tareas },
    { a: "/clientes", t: "Clientes", i: Users },
    { a: "/facturas", t: "Facturas", i: FileText },
    { a: "/presupuestos", t: "Presupuestos", i: FileSignature },
    { a: "/cobros", t: "Cobros", i: Wallet, n: n.cobros },
    { a: "/aprobaciones", t: "Aprobaciones", i: CheckSquare, n: n.aprobaciones },
    { a: "/incidencias", t: "Incidencias", i: TriangleAlert, n: n.incidencias },
    { a: "/informes", t: "Informes", i: BarChart3 },
    { a: "/avisos", t: "Avisos", i: Bell, n: n.avisos },
  ]
  // Menú unificado de UI-02: el grupo Administración solo lo ve el administrador (y el superadministrador, que hereda).
  const admin = esAdmin ? [
    { a: "/dashboard", t: "Dashboard", i: LayoutDashboard }, { a: "/usuarios", t: "Usuarios", i: UserCog },
    { a: "/tramos", t: "Tramos y tarifas", i: Layers }, { a: "/catalogo", t: "Catálogo", i: Package },
    { a: "/importaciones", t: "Importaciones", i: Upload }, { a: "/periodos", t: "Periodos", i: CalendarCheck },
    { a: "/configuracion", t: "Configuración", i: Settings }, { a: "/plantillas", t: "Plantillas", i: Mail },
    ...(esSuper ? [{ a: "/auditoria", t: "Auditoría", i: ScrollText }, { a: "/salud", t: "Salud y copias", i: HeartPulse }] : []),
  ] : []
  const { pathname } = useLocation()
  return (
    <SidebarMenu>
      {[...items, ...admin].map((x: { a: string; t: string; i: typeof Home; n?: number }, k) => {
        const activo = x.a === "/" ? pathname === "/" : pathname.startsWith(x.a)
        return (
          <SidebarMenuItem key={x.a}>
            {k === items.length && <div className="mt-4 mb-1 px-2 text-xs font-medium text-muted-foreground">Administración</div>}
            <SidebarMenuButton asChild isActive={activo} className="h-9 data-[active=true]:bg-background data-[active=true]:font-semibold data-[active=true]:text-primary">
              <NavLink to={x.a} onClick={() => setOpenMobile(false)}><x.i /> <span>{x.t}</span></NavLink>
            </SidebarMenuButton>
            {!!x.n && <SidebarMenuBadge className="num">{x.n}</SidebarMenuBadge>}
          </SidebarMenuItem>
        )
      })}
    </SidebarMenu>
  )
}

/** Búsqueda global (FR-69): nombre, razón social, NIF, contacto, email o número de factura. Se abre con "/". */
function Busqueda() {
  const [abierto, setAbierto] = React.useState(false)
  const { datos } = useStore()
  const c = useCartera()
  const ir = useNavigate()
  React.useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if ((e.key === "/" && !/INPUT|TEXTAREA|SELECT/.test(t.tagName)) || (e.key === "k" && (e.metaKey || e.ctrlKey))) { e.preventDefault(); setAbierto(true) }
    }
    window.addEventListener("keydown", h)
    return () => window.removeEventListener("keydown", h)
  }, [])
  const contactos = datos.contactos.filter((p) => c.ids.has(p.cliente))
  const go = (a: string) => { setAbierto(false); ir(a) }
  return (
    <>
      <button onClick={() => setAbierto(true)}
        className="flex h-9 w-full max-w-md items-center gap-2 rounded-md border bg-card px-3 text-sm text-muted-foreground hover:border-input">
        <Search className="size-4" /> <span className="flex-1 truncate text-left"><span className="sm:hidden">Buscar</span><span className="hidden sm:inline">Buscar cliente, NIF, contacto o factura</span></span>
        <kbd className="rounded border bg-muted px-1.5 text-xs">/</kbd>
      </button>
      <CommandDialog open={abierto} onOpenChange={setAbierto} title="Buscar" description="Clientes, contactos y facturas">
        <Command>
        <CommandInput placeholder="Escribe un nombre, NIF, email o número de factura" />
        <CommandList>
          <CommandEmpty>No hay nada con ese texto en tu cartera.</CommandEmpty>
          <CommandGroup heading="Clientes">
            {c.clientes.map((x) => (
              <CommandItem key={x.id} value={`${x.nombre} ${x.razonSocial} ${x.cif}`} onSelect={() => go(`/clientes/${x.id}`)}>
                <span className="flex-1">{x.nombre}</span><span className="text-xs text-muted-foreground">{x.cif}</span>
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandGroup heading="Contactos">
            {contactos.map((p) => (
              <CommandItem key={p.id} value={`${p.nombre} ${p.email}`} onSelect={() => go(`/clientes/${p.cliente}`)}>
                <span className="flex-1">{p.nombre}</span><span className="text-xs text-muted-foreground">{p.email}</span>
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandGroup heading="Facturas">
            {c.facturas.filter((f) => f.numero).map((f) => (
              <CommandItem key={f.id} value={`${f.numero}`} onSelect={() => go(`/facturas/${f.id}`)}>
                <span className="flex-1">{f.numero}</span>
                <span className="num text-xs text-muted-foreground">{dinero(pendiente(f) || total(f))}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
        </Command>
      </CommandDialog>
    </>
  )
}

/** Un disco mitad lleno que gira media vuelta al cambiar de tema: la mitad clara y la oscura se intercambian. */
function BotonTema() {
  const [tema, cambiar] = useTema()
  const oscuro = tema === "oscuro"
  return (
    <Button variant="ghost" size="icon" onClick={cambiar} aria-label={oscuro ? "Cambiar a tema claro" : "Cambiar a tema oscuro"} title={oscuro ? "Tema claro" : "Tema oscuro"}>
      <svg viewBox="0 0 24 24" className="size-5 transition-transform duration-500 ease-[cubic-bezier(0.23,1,0.32,1)]" style={{ transform: `rotate(${oscuro ? 180 : 0}deg)` }} aria-hidden>
        <circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" strokeWidth="1.75" />
        <path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" />
        <circle cx="12" cy="12" r="2.2" fill="var(--background)" className="transition-[r] duration-500" style={{ r: oscuro ? 0 : 2.2 }} />
      </svg>
    </Button>
  )
}

function BarraInferior() {
  const n = useContadores()
  const { setOpenMobile } = useSidebar()
  const items = [
    { a: "/", t: "Inicio", i: Home },
    { a: "/hoy", t: "Hoy", i: ListTodo, n: n.tareas },
    { a: "/clientes", t: "Clientes", i: Users },
    { a: "/cobros", t: "Cobros", i: Wallet, n: n.cobros },
  ]
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t bg-card pb-[env(safe-area-inset-bottom)] md:hidden" aria-label="Navegación principal">
      {items.map((x) => (
        <NavLink key={x.a} to={x.a} end={x.a === "/"}
          className={({ isActive }) => cn("relative flex flex-col items-center gap-0.5 py-2 text-[11px]", isActive ? "font-semibold text-primary" : "text-muted-foreground")}>
          <x.i className="size-5" />{x.t}
          {!!x.n && <span className="num absolute top-1 right-[calc(50%-18px)] rounded-full bg-mal px-1 text-[10px] text-white">{x.n}</span>}
        </NavLink>
      ))}
      <button className="flex flex-col items-center gap-0.5 py-2 text-[11px] text-muted-foreground" onClick={() => setOpenMobile(true)}>
        <Menu className="size-5" />Más
      </button>
    </nav>
  )
}

export function Marco() {
  const { usuario, esAdmin, salir, restablecer } = useStore()
  const { pathname } = useLocation()
  // Solo la primera vez tras el login; se quita enseguida para no frenar los cambios de pantalla.
  const [recien, setRecien] = React.useState(() => sessionStorage.getItem("turbine-recien") === "1")
  React.useEffect(() => {
    sessionStorage.removeItem("turbine-recien")
    const t = setTimeout(() => setRecien(false), 700)
    return () => clearTimeout(t)
  }, [])
  const ir = useNavigate()
  const n = useContadores()
  const iniciales = usuario!.nombre.split(" ").map((p) => p[0]).join("")
  return (
    <SidebarProvider className={recien ? "recien" : undefined}>
      <Sidebar collapsible="offcanvas">
        <SidebarHeader className="px-4 pt-5 pb-3">
          <MarcaInicio subtitulo={esAdmin ? "Todos los clientes" : "Tu cartera"} />
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup><Navegacion /></SidebarGroup>
        </SidebarContent>
        <SidebarFooter className="p-3">
          <DropdownMenu>
            <DropdownMenuTrigger className="flex items-center gap-2.5 rounded-md p-2 text-left hover:bg-sidebar-accent">
              <span className="flex size-8 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">{iniciales}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{usuario!.nombre}</span>
                <span className="block text-xs text-muted-foreground">{usuario!.rol}</span>
              </span>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="start" className="w-56">
              <DropdownMenuLabel className="font-normal text-muted-foreground">{usuario!.email}</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={restablecer}>Restablecer datos de ejemplo</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => { salir(); ir("/") }}><LogOut /> Cerrar sesión</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </SidebarFooter>
      </Sidebar>
      <SidebarInset className="bg-background">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b bg-background/95 px-4 backdrop-blur md:px-8">
          <Busqueda />
          <div className="flex-1" />
          <BotonTema />
          <Button variant="ghost" size="icon" className="relative" onClick={() => ir("/avisos")} aria-label={`Avisos, ${n.avisos} sin leer`}>
            <Bell />
            {!!n.avisos && <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-mal" />}
          </Button>
        </header>
        <div id="contenido" className="mx-auto w-full max-w-6xl px-4 pt-6 pb-24 md:px-8 md:pb-12">
          {/* Una sola entrada suave al cambiar de pantalla; los filtros (query) no la repiten. */}
          <div key={pathname.startsWith("/cobros") ? "/cobros" : pathname} className="entrar"><Outlet /></div>
        </div>
        <BarraInferior />
      </SidebarInset>
    </SidebarProvider>
  )
}
