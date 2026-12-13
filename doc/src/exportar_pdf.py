"""Exporta a PDF los informes Markdown de la Entrega 3 (doc/entrega3/report).

Uso:
    python exportar_pdf.py                 # todos los .md de report/
    python exportar_pdf.py InformeScrum    # solo los indicados

Requisitos: la librería «markdown» de Python (pip install markdown) y Google
Chrome. Cada PDF se guarda junto a su .md. Las imágenes se resuelven con las
mismas rutas relativas que el .md, así que no hay que mover carpetas.
"""
import os
import re
import subprocess
import sys

import markdown

AQUI = os.path.dirname(os.path.abspath(__file__))
REPORT = os.path.normpath(os.path.join(AQUI, '..', 'entrega3', 'report'))
CHROME_CANDIDATOS = [
    r'C:\Program Files\Google\Chrome\Application\chrome.exe',
    r'C:\Program Files (x86)\Google\Chrome\Application\chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
]

CSS = """
@page { size: A4; margin: 16mm 14mm; }
body { font-family: 'Segoe UI', Arial, sans-serif; font-size: 10.5pt; line-height: 1.45; color: #1d252c; }
h1 { font-size: 20pt; border-bottom: 2px solid #24303a; padding-bottom: 4px; }
h2 { font-size: 15pt; margin-top: 22px; border-bottom: 1px solid #9aa5ae; padding-bottom: 2px; }
h3 { font-size: 12.5pt; margin-top: 18px; }
h2, h3 { break-after: avoid; }
table { border-collapse: collapse; width: 100%; margin: 8px 0; font-size: 8.5pt; }
th, td { border: 1px solid #9aa5ae; padding: 3px 5px; vertical-align: top; text-align: left; overflow-wrap: anywhere; }
th { background: #e4e8eb; }
tr { break-inside: avoid; }
img { max-width: 100%; height: auto; display: block; margin: 8px auto; break-inside: avoid; }
code { font-family: Consolas, monospace; font-size: 9pt; background: #f0f2f4; padding: 0 2px; }
blockquote { border-left: 3px solid #2b50d6; margin: 8px 0; padding: 2px 10px; background: #f0f2f4; }
a { color: #2b50d6; }
"""


def chrome():
    for c in CHROME_CANDIDATOS:
        if os.path.exists(c):
            return c
    # alternativa: el Chromium que instala Playwright (npm install en app/)
    import glob
    for c in sorted(glob.glob(os.path.expanduser('~/Library/Caches/ms-playwright/chromium-*/chrome-mac*/*.app/Contents/MacOS/*')), reverse=True):
        if os.access(c, os.X_OK):
            return c
    sys.exit('No se encuentra Google Chrome.')


ES_BLOQUE = re.compile(r'^\s*([-*] |\d+\. |\|)')


def adaptar(texto):
    """Adapta el Markdown de estilo GitHub a la librería «markdown».

    Esa librería exige una línea en blanco antes de una lista o una tabla y
    cuatro espacios de sangría en las listas anidadas; GitHub no.
    """
    salida = []
    for linea in texto.split('\n'):
        m = re.match(r'^( {1,3})([-*] |\d+\. )', linea)
        if m:
            linea = '    ' + linea[len(m.group(1)):]
        previa = salida[-1] if salida else ''
        if (ES_BLOQUE.match(linea) and previa.strip() and not ES_BLOQUE.match(previa)
                and not previa.startswith('    ')):
            salida.append('')
        salida.append(linea)
    return '\n'.join(salida)


def exportar(nombre):
    md_path = os.path.join(REPORT, nombre + '.md')
    texto = adaptar(open(md_path, encoding='utf-8').read())
    cuerpo = markdown.markdown(texto, extensions=['tables', 'fenced_code', 'sane_lists', 'toc'])
    html = ('<!DOCTYPE html><html lang="es"><head><meta charset="utf-8">'
            f'<title>{nombre}</title><style>{CSS}</style></head><body>{cuerpo}</body></html>')
    tmp = os.path.join(REPORT, f'.{nombre}.tmp.html')
    pdf = os.path.join(REPORT, nombre + '.pdf')
    open(tmp, 'w', encoding='utf-8').write(html)
    try:
        subprocess.run([chrome(), '--headless=new', '--disable-gpu', '--no-pdf-header-footer',
                        '--allow-file-access-from-files', f'--print-to-pdf={pdf}',
                        'file:///' + tmp.replace('\\', '/')],
                       check=True, capture_output=True, timeout=180)
    finally:
        os.remove(tmp)
    print('PDF generado:', os.path.relpath(pdf, AQUI))


if __name__ == '__main__':
    nombres = sys.argv[1:] or sorted(f[:-3] for f in os.listdir(REPORT) if f.endswith('.md'))
    for n in nombres:
        exportar(n)
