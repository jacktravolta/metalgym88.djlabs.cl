/**
 * ============================================================================
 * E2E QA — Baño Cercano (metalgym88 / mecago)
 * Inteligencia virtual de pruebas automatizadas — SOLO BAÑOS
 * ============================================================================
 * Recorre todo el flujo: API de baños → front mecago → SEO → canvas de urgencia
 * → mapa Leaflet → panel de ruta más corta.
 * Reporta TODOS los fallos encontrados con código de salida != 0 si hay alguno.
 */

import fetch from 'node-fetch';

// ---------------------------------------------------------------------------
// Configuración — solo baños
// ---------------------------------------------------------------------------
const BASE_FRONT = 'http://localhost:8001';   // Python http.server — front estático
const API_BANOS = 'http://127.0.0.1:8003/banos/api.php';  // PHP — endpoint de baños
const PAG_MECAGO = `${BASE_FRONT}/mecago/index.html`;

const RESULTADOS = {
  pasados: 0,
  fallidos: 0,
  advertencias: 0,
  pruebas: [],
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function esperar(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function obtener(url, { timeout = 10000, method = 'GET', body = null, headersExtra = {} } = {}) {
  const ctrl = new AbortController();
  const temporizador = setTimeout(() => ctrl.abort(), timeout);
  try {
    const respuesta = await fetch(url, {
      method,
      headers: { ...headersExtra, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body,
      signal: ctrl.signal,
    });
    const texto = await respuesta.text();
    return { status: respuesta.status, ok: respuesta.ok, texto, headers: respuesta.headers };
  } catch (error) {
    return { status: null, ok: false, texto: null, error: error.message, headers: new Headers() };
  } finally {
    clearTimeout(temporizador);
  }
}

function probar(nombre, condicion, detalle = '') {
  const entrada = {
    nombre,
    pasar: Boolean(condicion),
    detalle: detalle || '',
  };
  RESULTADOS.pruebas.push(entrada);
  if (entrada.pasar) {
    RESULTADOS.pasados++;
    console.log(`  ✅ ${nombre}`);
  } else {
    RESULTADOS.fallidos++;
    console.log(`  ❌ ${nombre}` + (detalle ? ` — ${detalle}` : ''));
  }
}

function advertir(nombre, detalle = '') {
  RESULTADOS.advertencias++;
  RESULTADOS.pruebas.push({ nombre, pasar: null, detalle });
  console.log(`  ⚠️  ${nombre}` + (detalle ? ` — ${detalle}` : ''));
}

// ---------------------------------------------------------------------------
// 1. API DE BAÑOS (/banos/api.php)
// ---------------------------------------------------------------------------
async function probarApiBanos() {
  console.log('\n━━━ 1. API DE BAÑOS ━━━');

  // 1.1 Respuesta exitosa con coordenadas válidas de Santiago
  const r1 = await obtener(`${API_BANOS}?lat=-33.4372&lon=-70.6506`);
  probar('API responde HTTP 200 con coordenadas de Santiago', r1.status === 200, `status=${r1.status}`);
  if (r1.ok && r1.texto) {
    try {
      const datos = JSON.parse(r1.texto);
      probar('API devuelve JSON con versión Overpass', datos.version != null, `version=${datos.version}`);
      probar('API devuelve elementos (array)', Array.isArray(datos.elements), `elementos=${datos.elements?.length}`);
      if (datos.elements && datos.elements.length > 0) {
        const primero = datos.elements[0];
        probar('Elemento tiene lat/lon', primero.lat != null || (primero.center?.lat != null), '');
        probar('Elemento tiene tags', typeof primero.tags === 'object', '');
      } else {
        advertir('API devuelve 0 elementos (posiblemente Overpass vacío o sin resultados)', '');
      }
    } catch (e) {
      probar('API devuelve JSON válido', false, `error parse: ${e.message}`);
    }
  }

  // 1.2 CORS headers
  if (r1.ok) {
    const acao = r1.headers.get('access-control-allow-origin');
    // Re-test con header Origin (como haría un navegador real)
    const rCors = await obtener(`${API_BANOS}?lat=-33.4372&lon=-70.6506`, { headersExtra: { Origin: 'https://metalgym88.djlabs.cl' } });
    const acao2 = rCors.headers.get('access-control-allow-origin');
    probar('API envía CORS Access-Control-Allow-Origin con Origin header', acao2 != null && acao2 !== '', `valor=${acao2}`);
  }

  // 1.3 Coordenadas fuera de Santiago → 400
  const r2 = await obtener(`${API_BANOS}?lat=-35.0&lon=-71.0`);
  probar('API rechaza coordenadas fuera de Santiago con 400', r2.status === 400, `status=${r2.status}`);

  // 1.4 Sin coordenadas → 400
  const r3 = await obtener(`${API_BANOS}`);
  probar('API rechaza petición sin coordenadas con 400', r3.status === 400, `status=${r3.status}`);

  // 1.4b Latitud inválida
  const r4 = await obtener(`${API_BANOS}?lat=abc&lon=-70.6506`);
  probar('API rechaza latitud no numérica con 400', r4.status === 400, `status=${r4.status}`);
}

// ---------------------------------------------------------------------------
// 2. PÁGINA MECAGO (/mecago/index.html)
// ---------------------------------------------------------------------------
async function probarPaginaMecago() {
  console.log('\n━━━ 2. PÁGINA MECAGO (/mecago/index.html) ━━━');

  const r = await obtener(PAG_MECAGO);
  probar('Página mecago responde HTTP 200', r.status === 200, `status=${r.status}`);

  if (!r.ok || !r.texto) {
    probar('HTML de mecago es legible', false, 'no se pudo obtener');
    return;
  }

  const html = r.texto;

  // Títulos y meta
  probar('Título <title> presente', /<title>[\s\S]*<\/title>/.test(html), '');
  probar('Meta descripción presente', /<meta[^>]*name=["']description["'][^>]*>/i.test(html), '');
  probar('Meta robots index,follow', /<meta[^>]*name=["']robots["'][^>]*content=["']index,\s*follow["']/i.test(html), '');
  probar('Canonical URL presente', /<link[^>]*rel=["']canonical["'][^>]*>/i.test(html), '');
  probar('Icono favicon presente', /<link[^>]*rel=["']icon["'][^>]*>/i.test(html), '');

  // Open Graph
  probar('OG: type', /<meta[^>]*property=["']og:type["'][^>]*>/i.test(html), '');
  probar('OG: url', /<meta[^>]*property=["']og:url["'][^>]*>/i.test(html), '');
  probar('OG: title', /<meta[^>]*property=["']og:title["'][^>]*>/i.test(html), '');
  probar('OG: description', /<meta[^>]*property=["']og:description["'][^>]*>/i.test(html), '');
  probar('OG: image', /<meta[^>]*property=["']og:image["'][^>]*>/i.test(html), '');
  probar('OG: site_name', /<meta[^>]*property=["']og:site_name["'][^>]*>/i.test(html), '');
  probar('OG: locale', /<meta[^>]*property=["']og:locale["'][^>]*>/i.test(html), '');

  // Twitter Cards
  probar('Twitter: card', /<meta[^>]*name=["']twitter:card["'][^>]*>/i.test(html), '');
  probar('Twitter: title', /<meta[^>]*name=["']twitter:title["'][^>]*>/i.test(html), '');
  probar('Twitter: description', /<meta[^>]*name=["']twitter:description["'][^>]*>/i.test(html), '');
  probar('Twitter: image', /<meta[^>]*name=["']twitter:image["'][^>]*>/i.test(html), '');

  // Schema.org JSON-LD
  probar('Schema.org JSON-LD presente', /<script[^>]*type=["']application\/ld\+json["'][^>]*>[\s\S]*<\/script>/i.test(html), '');
  if (/application\/ld\+json/i.test(html)) {
    probar('Schema.org tipo LocalBusiness', /"@type"\s*:\s*"LocalBusiness"/i.test(html), '');
    probar('Schema.org nombre Baño Cercano', /Baño Cercano/i.test(html), '');
    probar('Schema.org área Santiago de Chile', /Santiago de Chile/i.test(html), '');
  }

  // Contenido visible
  probar('H1 "Baño Cercano"', /<h1[^>]*>[\s\S]*Baño Cercano[\s\S]*<\/h1>/i.test(html), '');
  probar('Botón BUSCAR BAÑO AHORA', /BUSCAR BAÑO AHORA/i.test(html), '');
  probar('Div mapa presente', /id=["']mapa["']/i.test(html), '');
  probar('Div resultado presente', /id=["']resultado["']/i.test(html), '');
  probar('Footer presente', /<footer/i.test(html), '');

  // Enlaces internos
  probar('Enlace a metalgym88 principal', /href=["']\/["']/i.test(html), '');
  probar('Enlace a API de baños', /api\.djlabs\.cl\/banos\/api\.php/i.test(html), '');
  probar('Enlace a OpenStreetMap', /openstreetmap\.org/i.test(html), '');

  // Canvas de urgencia
  probar('Canvas de urgencia presente', /id=["']canvas-buscar["']/i.test(html), '');
  probar('Función dibujarPersonaUrgente', /dibujarPersonaUrgente/i.test(html), '');
  probar('Función iniciarCanvas', /iniciarCanvas/i.test(html), '');
  probar('Función detenerCanvas', /detenerCanvas/i.test(html), '');

  // Panel de ruta más corta
  probar('Panel de llegada presente', /id=["']llegada-panel["']/i.test(html), '');
  probar('Botón cerrar ruta', /id=["']llegada-btn-cerrar["']/i.test(html), '');
  probar('Div mapa llegada', /id=["']llegada-mapa["']/i.test(html), '');
  probar('Función abrirLlegada', /abrirLlegada/i.test(html), '');
  probar('Función cerrarLlegada', /cerrarLlegada/i.test(html), '');
  probar('Función interpolarRuta', /interpolarRuta/i.test(html), '');

  // Leaflet CDN
  probar('Leaflet CSS cargado', /unpkg\.com\/leaflet@1\.9\.4\/dist\/leaflet\.css/i.test(html), '');
  probar('Leaflet JS cargado', /unpkg\.com\/leaflet@1\.9\.4\/dist\/leaflet\.js/i.test(html), '');

  // Solicitud automática de ubicación al cargar
  probar('Solicitud automática de ubicación al cargar', /solicitarUbicacionAlCargar/i.test(html), '');
}

// ---------------------------------------------------------------------------
// 5. RECORRIDO COMPLETO (flujo de usuario)
// ---------------------------------------------------------------------------
async function probarRecorridoCompleto() {
  console.log('\n━━━ 3. RECORRIDO COMPLETO DE USUARIO ━━━');

  // Paso 1: Cargar página
  const rPagina = await obtener(PAG_MECAGO);
  probar('Paso 1: Página carga', rPagina.status === 200, `status=${rPagina.status}`);

  // Paso 2: Consultar API con coordenadas de Santiago
  const rApi = await obtener(`${API_BANOS}?lat=-33.4372&lon=-70.6506`);
  probar('Paso 2: API responde con datos', rApi.status === 200, `status=${rApi.status}`);
  if (rApi.ok) {
    try {
      const datos = JSON.parse(rApi.texto);
      const tieneElementos = datos.elements && datos.elements.length > 0;
      probar('Paso 3: API devuelve al menos 1 elemento', tieneElementos, `elementos=${datos.elements?.length}`);
      if (tieneElementos) {
        const primero = datos.elements[0];
        const lat = primero.lat ?? primero.center?.lat;
        const lon = primero.lon ?? primero.center?.lon;
        probar('Paso 4: Elemento tiene coordenadas válidas', lat != null && lon != null, `lat=${lat} lon=${lon}`);
      }
    } catch (e) {
      probar('Paso 3: API devuelve JSON parseable', false, e.message);
    }
  }

  // Paso 4: Validar que el HTML contiene botones de ruta con coordenadas (estático)
  // NOTA: estos atributos se agregan dinámicamente por JS tras llamar a la API.
  // En un E2E real con navegador se verificarían después de interactuar.
  const htmlMecago = rPagina.ok ? rPagina.texto : '';
  const tieneBotonesRuta = /data-lat=["'][-\d.]+["']\s+data-lon=["'][-\d.]+["']/i.test(htmlMecago);
  advertir('HTML estático contiene botones de ruta con coordenadas', tieneBotonesRuta ? 'sí' : 'no (se agregan dinámicamente por JS)');
}

// ---------------------------------------------------------------------------
// Ejecutar todo
// ---------------------------------------------------------------------------
async function main() {
  console.log('============================================================================');
  console.log('  E2E QA — Baño Cercano (metalgym88 / mecago)');
  console.log('  Inteligencia virtual de pruebas automatizadas — SOLO BAÑOS');
  console.log(`  Fecha: ${new Date().toISOString()}`);
  console.log(`  Base URL: ${BASE_FRONT}`);
  console.log('============================================================================');

  await probarApiBanos();
  await probarPaginaMecago();
  await probarRecorridoCompleto();

  // Resumen
  console.log('\n============================================================================');
  console.log('  RESUMEN');
  console.log('============================================================================');
  console.log(`  ✅ Pasados : ${RESULTADOS.pasados}`);
  console.log(`  ❌ Fallidos: ${RESULTADOS.fallidos}`);
  console.log(`  ⚠️  Advertencias: ${RESULTADOS.advertencias}`);
  console.log(`  📊 Total   : ${RESULTADOS.pruebas.length}`);
  console.log('----------------------------------------------------------------------------');

  if (RESULTADOS.fallidos > 0) {
    console.log('\n  FALLOS DETECTADOS:');
    for (const p of RESULTADOS.pruebas) {
      if (p.pasar === false) {
        console.log(`    - ${p.nombre}` + (p.detalle ? ` → ${p.detalle}` : ''));
      }
    }
    console.log('\n  ❌ E2E FINALIZADO CON FALLOS');
    process.exit(1);
  } else {
    console.log('\n  ✅ E2E FINALIZADO SIN FALLOS');
    process.exit(0);
  }
}

main().catch((error) => {
  console.error('\n  💥 Error inesperado ejecutando E2E:', error.message);
  process.exit(2);
});
