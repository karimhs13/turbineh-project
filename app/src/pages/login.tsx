import * as React from "react"
import { useStore } from "@/data/store"
import { Logo, Marca } from "@/components/logo"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

// Demo: cualquier contraseña de 4+ caracteres vale. 5 fallos seguidos bloquean 2 minutos (RNF de seguridad).
export function Login() {
  const { datos, entrar } = useStore()
  const [email, setEmail] = React.useState("")
  const [clave, setClave] = React.useState("")
  const [error, setError] = React.useState("")
  const [fallos, setFallos] = React.useState(0)
  const [bloqueo, setBloqueo] = React.useState(0)
  const [saliendo, setSaliendo] = React.useState(false)
  const [modo, setModo] = React.useState<"entrar" | "recuperar" | "enviado">("entrar")

  const enviar = (e: React.FormEvent) => {
    e.preventDefault()
    if (Date.now() < bloqueo) return setError("Demasiados intentos. Espera dos minutos y vuelve a probar.")
    const u = datos.usuarios.find((x) => x.email === email.trim().toLowerCase())
    if (u && u.activo === false) return setError("Tu cuenta está desactivada. Habla con un administrador.")
    if (u && clave.length >= 4) {
      setSaliendo(true)
      sessionStorage.setItem("turbine-recien", "1")
      // Deja terminar el fundido del formulario antes de montar el panel.
      return setTimeout(() => entrar(u.id), matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 220)
    }
    const f = fallos + 1
    setFallos(f)
    if (f >= 5) { setBloqueo(Date.now() + 120_000); setFallos(0); return setError("Demasiados intentos. Espera dos minutos y vuelve a probar.") }
    setError("El email o la contraseña no son correctos.")
  }

  return (
    <div className={`grid min-h-svh md:grid-cols-[1fr_1.1fr] ${saliendo ? "salir-login" : ""}`}>
      <div className="relative isolate flex flex-col justify-between overflow-hidden bg-sidebar p-8 md:p-12">
        <div className="turbina-fondo" aria-hidden>
          <div className="turbina-arranque">
            <Logo className="turbina-giro" />
          </div>
        </div>
        <Marca grande />
        <div className="max-w-sm">
          <p className="text-[28px] leading-tight font-semibold tracking-tight">Facturas, cobros y clientes de tu cartera, en un solo sitio.</p>
          <p className="mt-3 text-muted-foreground">Sabrás cada mañana qué dinero está esperando a que hagas algo.</p>
        </div>
        <span className="hidden text-xs text-muted-foreground md:block">Prototipo de interfaz · datos ficticios</span>
      </div>
      <div className="flex items-center justify-center p-8">
        {modo === "entrar" && (
          <form onSubmit={enviar} className="w-full max-w-sm space-y-5">
            <h1 className="text-xl font-semibold">Iniciar sesión</h1>
            <div className="space-y-1.5">
              <Label htmlFor="email">Email</Label>
              <Input id="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <div className="flex justify-between">
                <Label htmlFor="clave">Contraseña</Label>
                <button type="button" className="text-sm text-primary hover:underline" onClick={() => setModo("recuperar")}>He olvidado la contraseña</button>
              </div>
              <Input id="clave" type="password" autoComplete="current-password" value={clave} onChange={(e) => setClave(e.target.value)} required />
            </div>
            {error && <p role="alert" className="text-sm text-mal">{error}</p>}
            <Button type="submit" className="w-full" disabled={saliendo}>{saliendo ? "Entrando…" : "Entrar"}</Button>
            <div className="rounded-md bg-muted p-3 text-sm text-muted-foreground">
              Para probar: <button type="button" className="font-medium text-foreground underline" onClick={() => { setEmail("ana@turbineh.com"); setClave("demo") }}>ana@turbineh.com</button> (responsable) o{" "}
              <button type="button" className="font-medium text-foreground underline" onClick={() => { setEmail("pablo@turbineh.com"); setClave("demo") }}>pablo@turbineh.com</button> (administrador),{" "}
              <button type="button" className="font-medium text-foreground underline" onClick={() => { setEmail("sara@turbineh.com"); setClave("demo") }}>sara@turbineh.com</button> (superadministradora), con cualquier contraseña.
            </div>
          </form>
        )}
        {modo === "recuperar" && (
          <form onSubmit={(e) => { e.preventDefault(); setModo("enviado") }} className="w-full max-w-sm space-y-5">
            <h1 className="text-xl font-semibold">Recuperar la contraseña</h1>
            <p className="text-muted-foreground">Te enviaremos un enlace para crear una contraseña nueva. Caduca en 30 minutos.</p>
            <div className="space-y-1.5">
              <Label htmlFor="remail">Email</Label>
              <Input id="remail" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            <Button type="submit" className="w-full">Enviar enlace</Button>
            <button type="button" className="text-sm text-primary hover:underline" onClick={() => setModo("entrar")}>Volver a iniciar sesión</button>
          </form>
        )}
        {modo === "enviado" && (
          <div className="w-full max-w-sm space-y-4">
            <h1 className="text-xl font-semibold">Revisa tu correo</h1>
            {/* No se confirma si la cuenta existe, para no revelar qué emails están dados de alta. */}
            <p className="text-muted-foreground">Si {email} tiene cuenta, recibirá un enlace en unos minutos.</p>
            <Button variant="outline" onClick={() => setModo("entrar")}>Volver a iniciar sesión</Button>
          </div>
        )}
      </div>
    </div>
  )
}
