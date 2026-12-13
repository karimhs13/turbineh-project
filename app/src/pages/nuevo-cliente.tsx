import * as React from "react"
import { useNavigate } from "react-router"
import { toast } from "sonner"
import { useStore } from "@/data/store"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"

const PAISES = ["España", "Francia", "Portugal", "Italia", "Alemania"]
const DIVISA: Record<string, string> = { España: "EUR", Francia: "EUR", Portugal: "EUR", Italia: "EUR", Alemania: "EUR" }

/** UI-05: alta de cliente. Avisa si el NIF ya existe (no permite duplicados). */
export function NuevoCliente({ abierto, onCerrar }: { abierto: boolean; onCerrar: () => void }) {
  const { datos, usuario, actualizar } = useStore()
  const ir = useNavigate()
  const [f, setF] = React.useState({ nombre: "", cif: "", pais: "España", provincia: "", sector: "", direccion: "", email: "" })
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value })
  const cifNorm = f.cif.replace(/[\s-]/g, "").toUpperCase()
  const duplicado = cifNorm ? datos.clientes.find((c) => c.cif.toUpperCase() === cifNorm) : undefined

  const guardar = (e: React.FormEvent) => {
    e.preventDefault()
    if (duplicado) return
    const id = "c" + Date.now()
    actualizar((d) => {
      d.clientes.push({
        id, nombre: f.nombre.trim(), cif: cifNorm, sector: f.sector.trim() || "Sin sector", pais: f.pais, provincia: f.provincia.trim(),
        responsable: usuario!.id, estado: "PENDIENTE_VALIDACION", etiquetas: [], favorito: false, divisa: DIVISA[f.pais] ?? "EUR",
        plazo: 30, razonSocial: f.nombre.trim(), direccion: f.direccion.trim(), importeHabitual: 0, suscripcion: null, creado: d.config.hoy,
      })
      if (f.email) d.contactos.push({ id: "p" + Date.now(), cliente: id, nombre: "Facturación", rol: "Facturación", email: f.email, telefono: "" })
      d.historial.push({ cliente: id, fecha: d.config.hoy, texto: `Alta creada por ${usuario!.nombre}` })
    })
    toast.success(`${f.nombre} creado. Queda pendiente de validar.`)
    onCerrar()
    ir(`/clientes/${id}`)
  }

  return (
    <Dialog open={abierto} onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Nuevo cliente</DialogTitle>
          <DialogDescription>Se crea como «Por validar» hasta revisar sus datos fiscales.</DialogDescription>
        </DialogHeader>
        <form id="nuevo-cliente" onSubmit={guardar} className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="nc-nombre">Nombre o razón social</Label>
            <Input id="nc-nombre" required value={f.nombre} onChange={set("nombre")} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="nc-cif">NIF / identificador fiscal</Label>
            <Input id="nc-cif" required value={f.cif} onChange={set("cif")} aria-invalid={!!duplicado} aria-describedby="nc-cif-err" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="nc-pais">País</Label>
            <select id="nc-pais" value={f.pais} onChange={set("pais")} className="h-9 w-full rounded-md border border-input bg-card px-3 text-sm">
              {PAISES.map((p) => <option key={p}>{p}</option>)}
            </select>
          </div>
          {duplicado && (
            <p id="nc-cif-err" role="alert" className="text-sm text-mal sm:col-span-2">
              Ya existe un cliente con este NIF: <button type="button" className="underline" onClick={() => { onCerrar(); ir(`/clientes/${duplicado.id}`) }}>{duplicado.nombre}</button>.
            </p>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="nc-prov">Provincia o región</Label>
            <Input id="nc-prov" required value={f.provincia} onChange={set("provincia")} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="nc-sector">Sector</Label>
            <Input id="nc-sector" list="sectores" value={f.sector} onChange={set("sector")} />
            <datalist id="sectores">{[...new Set(datos.clientes.map((c) => c.sector))].map((s) => <option key={s} value={s} />)}</datalist>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="nc-dir">Dirección fiscal</Label>
            <Input id="nc-dir" value={f.direccion} onChange={set("direccion")} placeholder="Se puede completar después; sin ella no se emiten facturas" />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="nc-email">Email de facturación</Label>
            <Input id="nc-email" type="email" value={f.email} onChange={set("email")} />
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onCerrar}>Cancelar</Button>
          <Button type="submit" form="nuevo-cliente" disabled={!!duplicado}>Crear cliente</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
