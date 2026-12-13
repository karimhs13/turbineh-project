// Capturas de pantalla de la app (necesita `npm run preview` en marcha). Uso: node scripts/capturas.mjs [ruta...]
import { chromium } from "playwright"
const BASE = process.env.URL ?? "http://localhost:4173"
const rutas = process.argv.slice(2).length ? process.argv.slice(2) : ["/"]
const usuario = process.env.USUARIO ?? "ana"
const b = await chromium.launch()
for (const [w, h] of [[1366, 820], [390, 844]]) {
  const p = await b.newPage({ viewport: { width: w, height: h } })
  p.on("pageerror", (e) => console.error("Error JS:", e.message))
  await p.goto(BASE); await p.evaluate(() => localStorage.clear()); await p.reload()
  await p.fill("#email", `${usuario}@turbineh.com`); await p.fill("#clave", "demo"); await p.click("button[type=submit]")
  for (const r of rutas) {
    await p.goto(`${BASE}/#${r}`); await p.waitForTimeout(Number(process.env.ESPERA ?? 1200))
    const f = `capturas/${usuario}-${w}${r.replace(/[^a-z0-9]+/gi, "_")}.png`
    await p.screenshot({ path: f, fullPage: true }); console.log(f)
  }
}
await b.close()
