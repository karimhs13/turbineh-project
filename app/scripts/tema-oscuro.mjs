// Capturas en tema oscuro. Uso: node scripts/tema-oscuro.mjs ruta...
import { chromium } from "playwright"
const BASE = process.env.URL ?? "http://localhost:4173"
const b = await chromium.launch()
const p = await b.newPage({ viewport: { width: 1366, height: 820 }, colorScheme: "dark" })
p.on("pageerror", (e) => console.error("Error JS:", e.message))
await p.goto(BASE); await p.evaluate(() => localStorage.clear()); await p.reload()
await p.screenshot({ path: "capturas/oscuro-login.png" })
await p.fill("#email", "pablo@turbineh.com"); await p.fill("#clave", "demo"); await p.click("button[type=submit]"); await p.waitForTimeout(900)
for (const r of process.argv.slice(2)) {
  await p.goto(`${BASE}/#${r}`); await p.waitForTimeout(900)
  const f = `capturas/oscuro${r.replace(/[^a-z0-9]+/gi, "_")}.png`; await p.screenshot({ path: f, fullPage: true }); console.log(f)
}
await b.close()
