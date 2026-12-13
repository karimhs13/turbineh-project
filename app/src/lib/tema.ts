import * as React from "react"

export type Tema = "claro" | "oscuro"
const CLAVE = "turbine-tema"

// Sin elección guardada, se arranca con el del sistema; a partir de ahí manda el botón.
const inicial = (): Tema =>
  (localStorage.getItem(CLAVE) as Tema) ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "oscuro" : "claro")

export function aplicarTema(t: Tema = inicial()) {
  document.documentElement.classList.toggle("dark", t === "oscuro")
  document.documentElement.style.colorScheme = t === "oscuro" ? "dark" : "light"
}

export function useTema() {
  const [tema, setTema] = React.useState<Tema>(inicial)
  React.useEffect(() => { localStorage.setItem(CLAVE, tema); aplicarTema(tema) }, [tema])
  return [tema, () => setTema((t) => (t === "claro" ? "oscuro" : "claro"))] as const
}
