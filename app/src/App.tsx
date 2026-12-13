import { HashRouter, Navigate, Route, Routes } from "react-router"
import { StoreProvider, useStore } from "@/data/store"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { Marco } from "@/components/marco"
import { Login } from "@/pages/login"
import { Hoy } from "@/pages/hoy"
import { Inicio } from "@/pages/inicio"
import { Clientes } from "@/pages/clientes"
import { Cliente } from "@/pages/cliente"
import { Facturas } from "@/pages/facturas"
import { FacturaVista } from "@/pages/factura"
import { NuevaFactura } from "@/pages/nueva-factura"
import { Cobros } from "@/pages/cobros"
import { Aprobaciones, Avisos, Incidencias } from "@/pages/varias"

function Rutas() {
  const { usuario, esAdmin } = useStore()
  if (!usuario) return <Login />
  return (
    <Routes>
      <Route element={<Marco />}>
        <Route index element={<Inicio />} />
        <Route path="hoy" element={<Hoy />} />
        <Route path="clientes" element={<Clientes />} />
        <Route path="clientes/:id" element={<Cliente />} />
        <Route path="facturas" element={<Facturas />} />
        <Route path="facturas/nueva" element={<NuevaFactura />} />
        <Route path="facturas/:id" element={<FacturaVista />} />
        <Route path="cobros/:id?" element={<Cobros />} />
        <Route path="aprobaciones" element={esAdmin ? <Aprobaciones /> : <Navigate to="/" replace />} />
        <Route path="incidencias/:id?" element={<Incidencias />} />
        <Route path="avisos" element={<Avisos />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}

export default function App() {
  return (
    <StoreProvider>
      <TooltipProvider>
        <HashRouter><Rutas /></HashRouter>
        <Toaster position="bottom-right" />
      </TooltipProvider>
    </StoreProvider>
  )
}
