import { Link, useNavigate, useParams } from "react-router"
import { ArrowLeft, Plus, Star } from "lucide-react"
import { toast } from "sonner"
import { useCartera, useStore } from "@/data/store"
import { ESTADO_CLIENTE, ESTADO_FACTURA, dinero, fecha, pendiente, total } from "@/lib/negocio"
import { Cabecera, Estado, LineaDeVida, Vacio } from "@/components/comun"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Duplicados, Suscripcion } from "@/pages/operativa"
import { AccionesCliente, Comentarios, Contactos, EditarCliente } from "@/pages/ficha"

function Dato({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[9rem_1fr] gap-3 py-2 text-sm">
      <dt className="text-muted-foreground">{k}</dt>
      <dd className="min-w-0">{v || <span className="text-mal">Falta</span>}</dd>
    </div>
  )
}

export function Cliente() {
  const { id } = useParams()
  const { datos, esAdmin, actualizar, usuario } = useStore()
  const c = useCartera()
  const ir = useNavigate()
  const x = c.clientes.find((k) => k.id === id)
  if (!x) return <Vacio titulo="Este cliente no existe o no está en tu cartera"><Link className="text-primary underline" to="/clientes">Volver a clientes</Link></Vacio>

  const facturas = c.facturas.filter((f) => f.cliente === x.id)
  const deuda = facturas.reduce((s, f) => s + pendiente(f), 0)
  const historial = datos.historial.filter((h) => h.cliente === x.id).sort((a, b) => b.fecha.localeCompare(a.fecha))
  const cambiar = (fn: (k: NonNullable<typeof x>) => void, msg: string) => {
    actualizar((d) => { const k = d.clientes.find((y) => y.id === x.id)!; fn(k); d.historial.push({ cliente: x.id, fecha: d.config.hoy, texto: `${msg} (${usuario!.nombre})` }) })
    toast.success(msg)
  }
  const puedeFacturar = x.estado === "ACTIVO" && !!x.direccion

  return (
    <div>
      <Link to="/clientes" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Clientes</Link>
      <Cabecera titulo={x.nombre} sub={<span className="inline-flex flex-wrap items-center gap-2">{x.cif} · {x.provincia}, {x.pais} <Estado {...ESTADO_CLIENTE[x.estado]} /></span>}>
        <Button variant="outline" onClick={() => cambiar((k) => { k.favorito = !k.favorito }, x.favorito ? "Quitado de favoritos" : "Añadido a favoritos")}>
          <Star className={x.favorito ? "fill-aviso text-aviso" : ""} /> {x.favorito ? "Favorito" : "Marcar favorito"}
        </Button>
        {x.estado === "PENDIENTE_VALIDACION" && esAdmin && <Button variant="outline" onClick={() => cambiar((k) => { k.estado = "ACTIVO" }, "Cliente validado")}>Validar cliente</Button>}
        <EditarCliente x={x} />
        <Button disabled={!puedeFacturar} onClick={() => ir(`/facturas/nueva?cliente=${x.id}`)}><Plus /> Nueva factura</Button>
        <AccionesCliente x={x} />
      </Cabecera>
      {(x.etiquetas.length > 0 || x.anonimizado || x.baja) && (
        <div className="-mt-3 mb-6 flex flex-wrap gap-2 text-xs">
          {x.etiquetas.map((t) => <span key={t} className="rounded-full border px-2 py-0.5">{t}</span>)}
          {x.baja && <span className="rounded-full bg-aviso/10 px-2 py-0.5">Baja efectiva el {fecha(x.baja.fecha)} · {x.baja.motivo}</span>}
          {x.anonimizado && <span className="rounded-full bg-muted px-2 py-0.5">Datos personales anonimizados</span>}
        </div>
      )}

      {!x.direccion && (
        <Alert className="mb-6 border-mal/30 bg-mal/5">
          <AlertTitle>No se pueden emitir facturas a este cliente</AlertTitle>
          <AlertDescription>Falta la dirección fiscal. Complétala en los datos fiscales.</AlertDescription>
        </Alert>
      )}
      {x.estado === "PENDIENTE_VALIDACION" && (
        <Alert className="mb-6 border-aviso/30 bg-aviso/5">
          <AlertTitle>Alta pendiente de validar</AlertTitle>
          <AlertDescription>{esAdmin ? "Revisa los datos fiscales y valida el cliente para poder facturarle." : "Un administrador tiene que validar este cliente antes de facturarle."}</AlertDescription>
        </Alert>
      )}

      <div className="mb-8 grid gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-3">
        {[
          ["Pendiente de cobro", dinero(deuda, x.divisa)],
          ["Facturas", String(facturas.length)],
          ["Suscripción", x.suscripcion ? `${x.suscripcion.plan} · ${dinero(x.suscripcion.cuota)}/mes${x.suscripcion.estado === "PAUSADA" ? " (pausada)" : ""}` : "Sin suscripción"],
        ].map(([k, v]) => (
          <div key={k} className="bg-card p-4">
            <div className="text-sm text-muted-foreground">{k}</div>
            <div className="num mt-1 truncate text-lg font-semibold">{v}</div>
          </div>
        ))}
      </div>

      <Tabs defaultValue="facturas">
        <TabsList>
          <TabsTrigger value="facturas">Facturas</TabsTrigger>
          <TabsTrigger value="datos">Datos fiscales</TabsTrigger>
          <TabsTrigger value="contactos">Contactos</TabsTrigger>
          <TabsTrigger value="suscripcion">Suscripción</TabsTrigger>
          <TabsTrigger value="comentarios">Comentarios</TabsTrigger>
          <TabsTrigger value="historial">Historial</TabsTrigger>
          {esAdmin && <TabsTrigger value="duplicados">Duplicados</TabsTrigger>}
        </TabsList>
        <TabsContent value="facturas" className="mt-4">
          {facturas.length === 0 ? <Vacio titulo="Todavía no hay facturas">Crea la primera con «Nueva factura».</Vacio> : (
            <ul className="divide-y rounded-lg border bg-card">
              {facturas.map((f) => (
                <li key={f.id}>
                  <Link to={`/facturas/${f.id}`} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-muted/60 sm:grid-cols-[9rem_1fr_7rem_auto]">
                    <span className="font-medium">{f.numero ?? "Sin número"}</span>
                    <span className="hidden truncate text-sm text-muted-foreground sm:block">{f.lineas[0]?.concepto}</span>
                    <span className="hidden sm:block"><LineaDeVida factura={f} mini /></span>
                    <span className="num text-right">
                      <span className="block font-medium">{dinero(total(f), x.divisa)}</span>
                      <Estado {...ESTADO_FACTURA[f.estado]} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </TabsContent>
        <TabsContent value="datos" className="mt-4">
          <dl className="divide-y rounded-lg border bg-card px-4">
            <Dato k="Razón social" v={x.razonSocial} />
            <Dato k="NIF" v={x.cif} />
            <Dato k="Dirección fiscal" v={x.direccion} />
            <Dato k="País / provincia" v={`${x.pais} · ${x.provincia}`} />
            <Dato k="Sector" v={x.sector} />
            <Dato k="Divisa" v={x.divisa} />
            <Dato k="Plazo de pago" v={`${x.plazo} días`} />
            <Dato k="Responsable" v={datos.usuarios.find((u) => u.id === x.responsable)?.nombre} />
          </dl>
        </TabsContent>
        <TabsContent value="contactos" className="mt-4"><Contactos x={x} /></TabsContent>
        <TabsContent value="comentarios" className="mt-4"><Comentarios x={x} /></TabsContent>
        <TabsContent value="suscripcion" className="mt-4"><Suscripcion x={x} /></TabsContent>
        {esAdmin && <TabsContent value="duplicados" className="mt-4"><Duplicados x={x} /></TabsContent>}
        <TabsContent value="historial" className="mt-4">
          <ol className="space-y-3 border-l pl-4">
            {historial.map((h, i) => (
              <li key={i} className="text-sm"><span className="text-muted-foreground">{fecha(h.fecha)}</span> — {h.texto}</li>
            ))}
            {historial.length === 0 && <li className="text-sm text-muted-foreground">Sin cambios registrados.</li>}
          </ol>
        </TabsContent>
      </Tabs>
    </div>
  )
}
