#!/usr/bin/env python3
"""Series reales para el tablero de escenarios (escenarios_covarianza.html).

Baja el tablero insumo-producto del Monitor Agropecuario de Coninagro, que trae
adentro de la página las series mensuales (desde 2003-07) de precios de granos
e insumos, y extrae seis series en dólares al tipo de cambio oficial:

    Disponible - Soja / Maíz / Trigo       USD/t   (precio disponible = pizarra)
    Fertilizantes - Urea granulada         USD/t
    Herbicidas - Glifosato 54%             USD/L
    Semillas - Semilla Maíz Media Tecnol.  USD/40 kg

Escribe:
  datos/escenarios/series_usd.json         lo que lee la página (6 series)
  datos/escenarios/insumos_coninagro.csv   los 3 insumos en el formato de la
                                           plantilla de proceso_insumos.py, para
                                           cargarlos en la base SQLite de insumos

Uso (una vez por mes, cuando Coninagro publica el mes nuevo):
    python3 herramientas/series_escenarios.py
    python3 herramientas/series_escenarios.py --html pagina_guardada.html   (sin red)

Sin dependencias: solo la biblioteca estándar.

OJO: los datos son de Coninagro. Antes de redistribuirlos fuera del tablero,
confirmar los términos de uso del proveedor.
"""
from __future__ import annotations

import argparse
import csv
import json
import re
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

URL = 'https://monitoragropecuario.com.ar/dashboard/insumo-producto.html'
RAIZ = Path(__file__).resolve().parent.parent
SALIDA = RAIZ / 'datos' / 'escenarios'

# id en la página, nombre que muestra el tablero, y clave/insumo propios.
# Se buscan por sección + nombre (no por número), así un reordenamiento del
# tablero no cambia la serie sin avisar.
SECCION = 'USD_oficial'
SERIES = [
    ('psoja',   'Disponible - Soja',                          'P. soja',  'Precio soja',  None),
    ('pmaiz',   'Disponible - Maíz',                          'P. maíz',  'Precio maíz',  None),
    ('ptrigo',  'Disponible - Trigo',                         'P. trigo', 'Precio trigo', None),
    ('urea',    'Fertilizantes - Urea granulada',             'Urea',     'Urea',         'urea'),
    ('glifo',   'Herbicidas - Glifosato 54%',                 'Glifosato','Glifosato',    'glifosato'),
    ('smaiz',   'Semillas - Semilla Maíz Media Tecnologia',   'Semilla',  'Semilla maíz', 'semilla_maiz'),
]
RE_SERIE = re.compile(
    r'\{"id":"[^"]+","idx":"[^"]*","name":"[^"]*","unit":"[^"]*",'
    r'"section":"[^"]*","category":"[^"]*","series":\{[^{}]*\}\}')
RE_PERIODO = re.compile(r'^\d{4}-(0[1-9]|1[0-2])$')


def leer_pagina(html: str | None) -> str:
    if html:
        return Path(html).read_text(encoding='utf-8')
    req = urllib.request.Request(URL, headers={'User-Agent': 'series-escenarios/1.0'})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read().decode('utf-8')


def extraer(texto: str) -> dict:
    todas = [json.loads(m.group(0)) for m in RE_SERIE.finditer(texto)]
    if not todas:
        sys.exit('No encontré series en la página: ¿cambió el formato del tablero?')
    por_nombre = {o['name']: o for o in todas if o['section'] == SECCION}
    salida = []
    for clave, nombre, corto, nom, _ in SERIES:
        o = por_nombre.get(nombre)
        if not o:
            sys.exit(f'Falta la serie «{nombre}» en la sección {SECCION}.')
        datos = {}
        for per, v in sorted(o['series'].items()):
            if not RE_PERIODO.match(per):
                sys.exit(f'Período inválido {per!r} en {nombre}.')
            if v is None:
                continue
            v = float(v)
            if v == 0:
                continue   # el tablero usa 0 para «sin dato»: se trata como faltante
            if v < 0:
                sys.exit(f'Precio negativo en {nombre} {per}: {v}.')
            # La página trae ruido de punto flotante (160.00000000000003).
            datos[per] = round(v, 4)
        salida.append({'id': clave, 'nombre': nom, 'corto': corto, 'fuente_nombre': nombre,
                       'unidad': o['unit'], 'serie': datos})
    return {
        'fuente': 'Coninagro · Monitor Agropecuario, tablero insumo-producto',
        'url': URL,
        'seccion': SECCION,
        'nota': 'Precios mensuales en USD al tipo de cambio oficial. «Disponible» es el '
                'precio disponible de los granos (pizarra).',
        'descargado': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
        'series': salida,
    }


def escribir_csv_insumos(datos: dict, destino: Path) -> int:
    campos = ('periodo', 'insumo', 'especificacion', 'region', 'moneda', 'unidad',
              'precio', 'iva', 'fuente', 'url_fuente', 'calidad', 'nota')
    unidades = {'USD/t': 'tonelada', 'USD/L': 'litro', 'USD/40 kg': 'bolsa_40kg'}
    filas = 0
    with destino.open('w', newline='', encoding='utf-8') as f:
        w = csv.DictWriter(f, fieldnames=campos, lineterminator='\n')
        w.writeheader()
        for (clave, nombre, _, _, insumo), s in zip(SERIES, datos['series']):
            if not insumo:
                continue
            for per, v in s['serie'].items():
                w.writerow({
                    'periodo': per, 'insumo': insumo, 'especificacion': nombre,
                    'region': 'no_informada', 'moneda': 'USD',
                    'unidad': unidades.get(s['unidad'], s['unidad']),
                    'precio': format(v, 'f').rstrip('0').rstrip('.'),
                    'iva': 'no_informado', 'fuente': 'Coninagro', 'url_fuente': URL,
                    'calidad': 'exacto_publicado',
                    'nota': 'Serie del tablero insumo-producto, sección USD oficial.',
                })
                filas += 1
    return filas


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--html', help='usar una copia guardada de la página en vez de bajarla')
    a = ap.parse_args()
    datos = extraer(leer_pagina(a.html))
    SALIDA.mkdir(parents=True, exist_ok=True)
    (SALIDA / 'series_usd.json').write_text(
        json.dumps(datos, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    n = escribir_csv_insumos(datos, SALIDA / 'insumos_coninagro.csv')
    for s in datos['series']:
        ks = list(s['serie'])
        print(f"{s['nombre']:<14} {s['unidad']:<10} {ks[0]} → {ks[-1]}  ({len(ks)} meses)")
    print(f'insumos_coninagro.csv: {n} filas')


if __name__ == '__main__':
    main()
