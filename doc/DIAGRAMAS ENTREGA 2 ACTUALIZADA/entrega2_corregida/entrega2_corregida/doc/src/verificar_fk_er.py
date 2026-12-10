#!/usr/bin/env python3
"""Compara el modelo E-R completo con la vista general y con los 7 modelos por módulo.

Uso: python3 verificar_fk_er.py <carpeta puml-ER>
Comprueba: nº de tablas y relaciones, que la vista general tenga las mismas relaciones
(pareja de tablas y cardinalidad), que cada tabla de los parciales coincida con la del
completo (atributos, tipos, obligatoriedad y FK), que las 50 tablas estén repartidas sin
repetir y que ninguna relación del completo falte en los parciales.
"""
import re, sys, glob, os
from collections import Counter

d = sys.argv[1]
ENT = re.compile(r'^entity\s+"([A-Z_0-9]+)"\s+as\s+\w+\s*\{')
REL = re.compile(r'^([A-Z_0-9]+)\s+([|}o{\-.]+)\s+([A-Z_0-9]+)')
ATT = re.compile(r'^\s*\*?\s*(\w+)\s*:\s*([^<]+?)\s*(<<.*>>)?\s*$')


def parse(path):
    ents, rels, cur = {}, Counter(), None
    for line in open(path, encoding='utf8'):
        line = line.rstrip('\n')
        m = ENT.match(line)
        if m:
            cur = m.group(1); ents[cur] = {}; continue
        if cur and line.startswith('}'):
            cur = None; continue
        if cur:
            m = ATT.match(line)
            if m:
                ents[cur][m.group(1)] = (m.group(2).strip(), m.group(3) or '', line.lstrip().startswith('*'))
            continue
        m = REL.match(line)
        if m:
            rels[m.groups()] += 1
    return ents, rels


def names(path):  # entidades declaradas sin cuerpo (vista general)
    return re.findall(r'^entity "([A-Z_0-9]+)"', open(path, encoding='utf8').read(), re.M)


full_e, full_r = parse(os.path.join(d, 'modelo_datos.puml'))
fk = sum(1 for cs in full_e.values() for (_, st, _) in cs.values() if 'FK' in st)
print('COMPLETO: tablas', len(full_e), '| relaciones', sum(full_r.values()), '| columnas FK', fk)

vg = os.path.join(d, 'modelo_datos_vista_general.puml')
_, vg_r = parse(vg)
print('VISTA GENERAL: tablas', len(names(vg)), '| relaciones', sum(vg_r.values()))
print('  solo en completo:', list((full_r - vg_r).elements()))
print('  solo en vista general:', list((vg_r - full_r).elements()))

union, allp = Counter(), Counter()
for f in sorted(glob.glob(os.path.join(d, 'modelo_datos_M*.puml'))):
    e, r = parse(f)
    allp.update(r); union.update(e.keys())
    probs = []
    for t, cs in e.items():
        if t not in full_e:
            probs.append(f'tabla {t} no existe en el completo'); continue
        for c, v in cs.items():
            if c not in full_e[t]: probs.append(f'{t}.{c} no existe en el completo')
            elif v != full_e[t][c]: probs.append(f'{t}.{c}: parcial={v} completo={full_e[t][c]}')
        for c, v in full_e[t].items():
            if c not in cs: probs.append(f'{t}.{c} falta en el parcial')
    probs += [f'relación solo en el parcial: {x}' for x in (r - full_r).elements()]
    print(os.path.basename(f), '| tablas', len(e), '| relaciones', sum(r.values()), '| discrepancias', len(probs))
    for p in probs: print('   -', p)

print('Tablas repartidas en los parciales:', sum(union.values()), '(únicas:', len(union), ')',
      '| repetidas:', [k for k, v in union.items() if v > 1],
      '| ausentes:', sorted(set(full_e) - set(union)))
print('Relaciones del completo que no aparecen en ningún parcial:', list((full_r - allp).elements()))
