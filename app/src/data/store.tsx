import * as React from "react"
import { SEED } from "./seed"
import type { Datos } from "./types"

// shortcut: todo vive en localStorage (no hay backend); cambiar por llamadas a la API cuando exista.
const CLAVE = "turbine-app-v5" // subir al cambiar la semilla
const SESION = "turbine-sesion"

function cargar(): Datos {
  try {
    const raw = localStorage.getItem(CLAVE)
    if (raw) return JSON.parse(raw)
  } catch { /* datos corruptos: se vuelve a la semilla */ }
  return structuredClone(SEED)
}

interface Store {
  datos: Datos
  usuario: Datos["usuarios"][number] | null
  esAdmin: boolean
  esSuper: boolean
  actualizar: (fn: (d: Datos) => void) => void
  entrar: (id: string) => void
  salir: () => void
  restablecer: () => void
}

const Ctx = React.createContext<Store | null>(null)

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [datos, setDatos] = React.useState<Datos>(cargar)
  const [uid, setUid] = React.useState<string | null>(() => sessionStorage.getItem(SESION))

  React.useEffect(() => { localStorage.setItem(CLAVE, JSON.stringify(datos)) }, [datos])

  const usuario = datos.usuarios.find((u) => u.id === uid) ?? null
  const store: Store = {
    datos,
    usuario,
    esAdmin: usuario?.rol === "Administrador" || usuario?.rol === "Superadministrador", // RB-01: el rol superior hereda
    esSuper: usuario?.rol === "Superadministrador",
    actualizar: (fn) => setDatos((prev) => { const d = structuredClone(prev); fn(d); return d }),
    entrar: (id) => { sessionStorage.setItem(SESION, id); setUid(id) },
    salir: () => { sessionStorage.removeItem(SESION); setUid(null) },
    restablecer: () => setDatos(structuredClone(SEED)),
  }
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>
}

export function useStore() {
  const s = React.useContext(Ctx)
  if (!s) throw new Error("useStore fuera de StoreProvider")
  return s
}

/** Clientes visibles: el administrador ve todos; el responsable, su cartera. */
export function useCartera() {
  const { datos, usuario, esAdmin } = useStore()
  // CU-04: una delegación temporal da acceso hasta su fecha de fin.
  const clientes = esAdmin ? datos.clientes : datos.clientes.filter((c) => c.responsable === usuario?.id || (!!c.delegado && c.delegado.usuario === usuario?.id && c.delegado.hasta >= datos.config.hoy))
  const ids = new Set(clientes.map((c) => c.id))
  return {
    clientes,
    facturas: datos.facturas.filter((f) => ids.has(f.cliente)),
    incidencias: datos.incidencias.filter((i) => ids.has(i.cliente)),
    cobros: datos.cobros.filter((m) => esAdmin || m.candidatas.some((f) => ids.has(datos.facturas.find((x) => x.id === f)?.cliente ?? ""))),
    ids,
  }
}
