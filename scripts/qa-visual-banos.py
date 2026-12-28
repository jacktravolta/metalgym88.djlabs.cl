#!/usr/bin/env python3
"""
===============================================================================
QA VISUAL — Baño Cercano (mecago)
Inteligencia visual con OpenCV
===============================================================================
Detecta problemas de diseño:
  - Mapa aparece a medias (cortado en bordes)
  - Lista de resultados desordenada (superposición de elementos)
  - Diseño cortado (overflow, elementos fuera de pantalla)
  - Botones desplazados o solapados
  - Colores naranja incorrectos

Requisitos:
  - Servidor local corriendo en http://localhost:8001 (front mecago)
  - Chrome o Chromium instalado
  - OpenCV, Pillow, NumPy

Uso:
  python3 scripts/qa-visual-banos.py
===============================================================================
"""

import cv2
import numpy as np
from PIL import Image
import subprocess
import sys
import os
import time
from pathlib import Path

# ---------------------------------------------------------------------------
# Configuración
# ---------------------------------------------------------------------------
BASE_URL = "http://localhost:8001"
PAG_MECAGO = f"{BASE_URL}/mecago/index.html"
PAG_PRINCIPAL = f"{BASE_URL}/"
CAPTURAS_DIR = Path("/tmp/qa-visual-banos")
CAPTURAS_DIR.mkdir(parents=True, exist_ok=True)

FALLOS = []
PASADOS = []
ADVERTENCIAS = []


def log_ok(mensaje):
    PASADOS.append(mensaje)
    print(f"  ✅ {mensaje}")


def log_fail(mensaje, detalle=""):
    FALLOS.append((mensaje, detalle))
    print(f"  ❌ {mensaje}" + (f" — {detalle}" if detalle else ""))


def log_warn(mensaje, detalle=""):
    ADVERTENCIAS.append((mensaje, detalle))
    print(f"  ⚠️  {mensaje}" + (f" — {detalle}" if detalle else ""))


# ---------------------------------------------------------------------------
# Captura de pantalla con Chrome headless
# ---------------------------------------------------------------------------
def tomar_captura(nombre_archivo, url, ancho=1200, alto=900):
    """Toma una captura de pantalla de una URL usando Chrome headless."""
    salida = CAPTURAS_DIR / nombre_archivo
    cmd = [
        "google-chrome",
        "--headless",
        "--disable-gpu",
        "--no-sandbox",
        f"--window-size={ancho},{alto}",
        f"--screenshot={salida}",
        url,
    ]
    try:
        resultado = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
        if resultado.returncode != 0:
            print(f"      [chrome stderr] {resultado.stderr[:300]}")
        return salida if salida.exists() else None
    except Exception as e:
        print(f"      [error] {e}")
        return None


# ---------------------------------------------------------------------------
# Análisis con OpenCV
# ---------------------------------------------------------------------------
def cargar_imagen(ruta):
    """Carga una imagen con OpenCV (BGR) y RGB."""
    img = cv2.imread(str(ruta))
    if img is None:
        return None, None
    rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
    return img, rgb


def detectar_bordes_cortados(img, umbral_borde=15):
    """
    Detecta si hay elementos importantes tocando el borde de la imagen,
    lo que indica diseño cortado o overflow.
    
    Mejora: no considera el fondo negro del tema metalgym88 como "contenido".
    Solo marca como contenido píxeles con brillo significativo o color saturado.
    """
    alto, ancho = img.shape[:2]
    gris = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)

    # Umbral: píxel es "contenido" si tiene brillo alto (> 120) O color saturado (saturación > 80)
    # Esto excluye el fondo negro del tema (#000000) y las superficies gris oscuro
    _, brillo_alto = cv2.threshold(gris, 120, 255, cv2.THRESH_BINARY)
    _, saturacion_alta = cv2.threshold(hsv[:, :, 1], 80, 255, cv2.THRESH_BINARY)

    # Combinar: contenido es brillo alto OU saturación alta
    binario = cv2.bitwise_or(brillo_alto, saturacion_alta)

    bordes = {
        "arriba": binario[0:umbral_borde, :],
        "abajo": binario[alto - umbral_borde:alto, :],
        "izquierda": binario[:, 0:umbral_borde],
        "derecha": binario[:, ancho - umbral_borde:ancho],
    }

    resultado = {}
    for nombre, region in bordes.items():
        pixeles_contenido = int(cv2.countNonZero(region))
        total = region.size
        porcentaje = pixeles_contenido / total * 100 if total > 0 else 0
        resultado[nombre] = porcentaje

    return resultado


def detectar_color_naranja(img, tolerancia=40):
    """
    Detecta la presencia del color naranja del diseño metalgym88 (#ff9f0a).
    Devuelve el porcentaje de píxeles naranja en la imagen.
    """
    # Convertir BGR a HSV para mejor detección de color
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)

    # Naranja #ff9f0a en HSV aproximado
    naranja_bajo = np.array([10, 100, 100])
    naranja_alto = np.array([25, 255, 255])

    mascara = cv2.inRange(hsv, naranja_bajo, naranja_alto)
    pixeles_naranja = int(cv2.countNonZero(mascara))
    total = img.shape[0] * img.shape[1]
    porcentaje = pixeles_naranja / total * 100 if total > 0 else 0

    return porcentaje, pixeles_naranja


def detectar_solapamiento_elementos(img):
    """
    Intenta detectar si hay elementos solapados usando detección de contornos.
    Busca contornos que se intersectan significativamente en la zona de resultados.
    """
    gris = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    _, binario = cv2.threshold(gris, 50, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)

    contornos, _ = cv2.findContours(binario, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

    # Filtrar contornos por tamaño (ignorar ruido muy pequeño)
    contornos_validos = [
        c for c in contornos if cv2.contourArea(c) > 500
    ]

    # Detectar solapamiento: bounding boxes que se intersectan
    cajas = [cv2.boundingRect(c) for c in contornos_validos]
    solapamientos = 0

    for i in range(len(cajas)):
        for j in range(i + 1, len(cajas)):
            x1, y1, w1, h1 = cajas[i]
            x2, y2, w2, h2 = cajas[j]

            # Calcular intersección
            ix1 = max(x1, x2)
            iy1 = max(y1, y2)
            ix2 = min(x1 + w1, x2 + w2)
            iy2 = min(y1 + h1, y2 + h2)

            if ix2 > ix1 and iy2 > iy1:
                area_interseccion = (ix2 - ix1) * (iy2 - iy1)
                area_min = min(w1 * h1, w2 * h2)
                if area_min > 0 and area_interseccion / area_min > 0.3:
                    solapamientos += 1

    return solapamientos, len(contornos_validos)


def analizar_mapa_cortado(img):
    """
    Analiza si el mapa de Leaflet aparece cortado.
    
    Estrategia: buscar el borde del contenedor del mapa (color gris del separador
    --sep: rgba(84,84,88,.60)) en lugar de buscar oscuridad, que confunde con el
    fondo negro del tema.
    """
    alto, ancho = img.shape[:2]

    # Color del borde del contenedor: --sep es gris (84,84,88) con opacidad .60
    # Sobre fondo negro da aproximadamente (50,50,53)
    gris_bajo = np.array([30, 30, 30])
    gris_alto = np.array([80, 80, 90])
    mascara_borde = cv2.inRange(img, gris_bajo, gris_alto)

    # Dilatar para unir bordes rotos
    kernel = np.ones((3, 3), np.uint8)
    mascara_borde = cv2.dilate(mascara_borde, kernel, iterations=1)

    contornos, _ = cv2.findContours(
        mascara_borde, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE
    )

    contenedores_mapa = []
    for c in contornos:
        area = cv2.contourArea(c)
        if area > 5000:  # Solo contornos grandes (bordes del contenedor)
            x, y, w, h = cv2.boundingRect(c)
            contenedores_mapa.append({
                "area": area, "x": x, "y": y, "w": w, "h": h
            })

    # Verificar si algún contenedor de mapa toca los bordes
    mapa_cortado = False
    for m in contenedores_mapa:
        if m["x"] <= 5 or m["y"] <= 5 or (m["x"] + m["w"]) >= (ancho - 5) or (m["y"] + m["h"]) >= (alto - 5):
            mapa_cortado = True
            break

    return mapa_cortado, len(contenedores_mapa), contenedores_mapa


# ---------------------------------------------------------------------------
# Pruebas visuales
# ---------------------------------------------------------------------------
def probar_pagina_principal():
    print("\n━━━ QA VISUAL — FRONT PRINCIPAL metalgym88 ━━━")
    ruta = tomar_captura("front-principal.png", PAG_PRINCIPAL)
    if not ruta:
        log_fail("No se pudo capturar el front principal")
        return

    img, rgb = cargar_imagen(ruta)
    if img is None:
        log_fail("No se pudo leer la imagen capturada del front principal")
        return

    alto, ancho = img.shape[:2]
    log_ok(f"Captura front principal: {ancho}x{alto}")

    # Bordes cortados
    bordes = detectar_bordes_cortados(img)
    for nombre, porcentaje in bordes.items():
        if porcentaje > 15:
            log_fail(f"Borde '{nombre}' tiene {porcentaje:.1f}% de contenido (posible diseño cortado)")
        else:
            log_ok(f"Borde '{nombre}' limpio ({porcentaje:.1f}%)")

    # Color naranja presente
    pct_naranja, pixeles = detectar_color_naranja(img)
    if pct_naranja > 0.5:
        log_ok(f"Color naranja detectado ({pct_naranja:.2f}% de la imagen)")
    else:
        log_fail(f"Color naranja NO detectado ({pct_naranja:.2f}%) — posible problema de skin")


def probar_pagina_banos():
    print("\n━━━ QA VISUAL — BAÑO CERCANO (/mecago/index.html) ━━━")
    ruta = tomar_captura("banos-cercano.png", PAG_MECAGO)
    if not ruta:
        log_fail("No se pudo capturar la página de baños")
        return

    img, rgb = cargar_imagen(ruta)
    if img is None:
        log_fail("No se pudo leer la imagen capturada de baños")
        return

    alto, ancho = img.shape[:2]
    log_ok(f"Captura baños: {ancho}x{alto}")

    # 1. Bordes cortados (diseño cortado)
    bordes = detectar_bordes_cortados(img)
    for nombre, porcentaje in bordes.items():
        if porcentaje > 15:
            log_fail(f"Borde '{nombre}' tiene {porcentaje:.1f}% de contenido (diseño cortado)")
        else:
            log_ok(f"Borde '{nombre}' limpio ({porcentaje:.1f}%)")

    # 2. Mapa a medias / cortado
    mapa_cortado, num_mapas, detalles_mapas = analizar_mapa_cortado(img)
    if mapa_cortado:
        log_fail("El mapa parece estar CORTADO (toca el borde de la pantalla)")
        for m in detalles_mapas:
            print(f"      Mapa: x={m['x']}, y={m['y']}, w={m['w']}, h={m['h']}, area={m['area']}")
    else:
        log_ok(f"El mapa no está cortado (mapas detectados: {num_mapas})")

    # 3. Color naranja (skin metalgym88)
    pct_naranja, pixeles = detectar_color_naranja(img)
    if pct_naranja > 0.3:
        log_ok(f"Color naranja detectado ({pct_naranja:.2f}%)")
    else:
        log_fail(f"Color naranja NO detectado ({pct_naranja:.2f}%) — skin no aplicado")

    # 4. Superposición de elementos (lista desordenada)
    solapamientos, total_contornos = detectar_solapamiento_elementos(img)
    if solapamientos > 0:
        log_fail(f"Posible superposición de elementos: {solapamientos} pares de cajas se intersecan >30% (lista desordenada)")
    else:
        log_ok(f"No se detectó superposición significativa de elementos ({total_contornos} contornos válidos)")

    # 5. Verificar si el mapa ocupa ancho razonable (no a medias)
    if detalles_mapas:
        mapa_mas_grande = max(detalles_mapas, key=lambda m: m["area"])
        proporcion_ancho = mapa_mas_grande["w"] / ancho
        if proporcion_ancho < 0.4:
            log_warn(f"El mapa parece estrecho ({proporcion_ancho:.0%} del ancho) — posible problema de tamaño")
        else:
            log_ok(f"El mapa tiene ancho razonable ({proporcion_ancho:.0%} del ancho)")


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------
def main():
    print("===============================================================================")
    print("  QA VISUAL — Baño Cercano (OpenCV)")
    print("===============================================================================")
    print(f"  Front: {PAG_MECAGO}")
    print(f"  Capturas: {CAPTURAS_DIR}")
    print("===============================================================================")

    probar_pagina_principal()
    probar_pagina_banos()

    print("\n===============================================================================")
    print("  RESUMEN QA VISUAL")
    print("===============================================================================")
    print(f"  ✅ Pasados : {len(PASADOS)}")
    print(f"  ❌ Fallidos: {len(FALLOS)}")
    print(f"  ⚠️  Advertencias: {len(ADVERTENCIAS)}")
    print("-------------------------------------------------------------------------------")

    if FALLOS:
        print("\n  FALLOS VISUALES DETECTADOS:")
        for nombre, detalle in FALLOS:
            print(f"    - {nombre}" + (f" → {detalle}" if detalle else ""))
        print("\n  ❌ QA VISUAL FINALIZADO CON FALLOS")
        sys.exit(1)
    else:
        print("\n  ✅ QA VISUAL FINALIZADO SIN FALLOS")
        sys.exit(0)


if __name__ == "__main__":
    main()
