// Exporta cada lámina UI-xx.html a ../UI-xx.png con el Chromium de Playwright (alternativa a exportar.py sin Chrome ni ImageMagick).
// Uso, desde la raíz del repositorio: node doc/entrega3/prototipos/fuente/exportar.mjs [UI-01 UI-02 ...]
// Requiere haber hecho `npm install` en app/ (usa su Playwright).
import { readdirSync } from "node:fs"
import { fileURLToPath, pathToFileURL } from "node:url"
import path from "node:path"
const aqui = path.dirname(fileURLToPath(import.meta.url))
const { chromium } = await import(pathToFileURL(path.join(aqui, "../../../../app/node_modules/playwright/index.mjs")).href)
const ANCHO = { "UI-02-movil": 900 } // el resto usa 1620
const nombres = process.argv.slice(2).length ? process.argv.slice(2)
  : readdirSync(aqui).filter((f) => /^UI-.*\.html$/.test(f)).map((f) => f.replace(".html", "")).sort()
const b = await chromium.launch()
for (const n of nombres) {
  const p = await b.newPage({ viewport: { width: ANCHO[n] ?? 1620, height: 1000 } })
  await p.goto(pathToFileURL(path.join(aqui, `${n}.html`)).href, { waitUntil: "networkidle" })
  await p.evaluate(() => document.fonts.ready)
  const r = await p.locator(".lamina").boundingBox()
  const m = 28 // mismo margen gris que el recorte de exportar.py
  await p.screenshot({ path: path.join(aqui, "..", `${n}.png`), fullPage: true,
    clip: { x: r.x - m, y: r.y - m, width: r.width + 2 * m, height: r.height + 2 * m } })
  console.log("exportado", `${n}.png`)
  await p.close()
}
await b.close()
