import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "./index.css"
import App from "./App.tsx"
import { aplicarTema } from "@/lib/tema"

aplicarTema() // antes de pintar, para que no parpadee el tema claro

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
)
