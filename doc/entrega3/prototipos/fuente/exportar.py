"""Exporta cada lámina UI-xx.html a ../UI-xx.png con Chrome sin interfaz.
Uso: python exportar.py [UI-01 UI-02 ...]   (sin argumentos exporta todas)
Requiere Google Chrome y ImageMagick (magick) para recortar el margen."""
import pathlib, subprocess, sys

CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
AQUI = pathlib.Path(__file__).resolve().parent
SALIDA = AQUI.parent
ANCHO = {"UI-02-movil": 900}  # el resto usa 1620

nombres = sys.argv[1:] or sorted(p.stem for p in AQUI.glob("UI-*.html"))
for n in nombres:
    html = AQUI / f"{n}.html"
    png = SALIDA / f"{n}.png"
    subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars",
                    f"--window-size={ANCHO.get(n, 1620)},3000", "--virtual-time-budget=4000",
                    f"--screenshot={png}", html.as_uri()], check=True, capture_output=True)
    subprocess.run(["magick", str(png), "-fuzz", "1%", "-trim", "+repage",
                    "-bordercolor", "#e4e8eb", "-border", "28", str(png)], check=True)
    print("exportado", png.name)
