// E2E CDP — Baño Cercano por la URL pública.
//
// Por cada lugar visitado:
//   1) busca una dirección en el buscador (Nominatim) y elige la sugerencia,
//   2) genera un comentario con meta-api (http://127.0.0.1:8055) con tono
//      aleatorio: positivo (⭐ estrella), neutro o malo (💩 mojón),
//   3) valora (click en ⭐ o 💩), escribe el comentario y lo envía,
//   4) abre el mapa de la ruta (CÓMO LLEGAR / Ir →), espera la ruta y lo cierra.
//
// Desactiva el anti-spam del endpoint durante la prueba (config
// banos_resenas.anti_spam = false en api-independent) y lo restaura al final.
// Por defecto las reseñas QUEDAN en la base con datos realistas; E2E_CLEANUP=1 las borra al final.
//
// Uso (manual, autónomo):
//   node scripts/e2e/banos-resenas-public.mjs 3          # visita 3 lugares
//   node scripts/e2e/banos-resenas-public.mjs 100        # corrida de 100
//   node scripts/e2e/banos-resenas-public.mjs --lugares 2
//   E2E_URL=https://metalgym88.djlabs.cl/mecago/
//   E2E_CLEANUP=1   (borra las reseñas al terminar; por defecto quedan)
//   META_API_URL=http://127.0.0.1:8055
import { launchChrome, CDPConnection } from './cdp.js'
import { readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(HERE, '../..')
const API_ROOT = process.env.API_ROOT || path.resolve(REPO_ROOT, '../api-independent')
const API_CONFIG = process.env.API_CONFIG || path.join(API_ROOT, 'config/config.php')
const URL = process.env.E2E_URL || 'https://metalgym88.djlabs.cl/mecago/'
const META_API = process.env.META_API_URL || 'http://127.0.0.1:8055'
const CLEANUP = process.env.E2E_CLEANUP === '1'
const MAX_POR_DIRECCION = 8

// Direcciones verificadas dentro de la vista de Santiago del buscador.
const ADDRESS_POOL = [
  'Plaza de Armas, Santiago',
  'Costanera Center, Santiago',
  'Estación Mapocho, Santiago',
  'Mercado Central, Santiago',
  'Parque Forestal, Santiago',
  'Cerro Santa Lucía, Santiago',
  'Estación Central, Santiago',
  'Barrio Lastarria, Santiago',
  'Parque Araucano, Santiago',
  'Mall Plaza Vespucio, Santiago',
  'Mall Plaza Egaña, Santiago',
  'Mall Plaza Norte, Santiago',
  'Plaza Ñuñoa, Santiago',
  'Estadio Nacional, Santiago',
  'La Moneda, Santiago',
  'Barrio Bellavista, Santiago',
  'Patronato, Santiago',
  'Parque Bustamante, Santiago',
  'Plaza Baquedano, Santiago',
  'Parque de los Reyes, Santiago',
  "Parque O'Higgins, Santiago",
  'Club Hípico, Santiago',
  'Mall Vivo Imperio, Santiago',
  'Portal La Dehesa, Santiago',
  'Avenida Vitacura, Santiago',
  'Avenida Providencia, Santiago',
  'Plaza Brasil, Santiago',
  'Parque Quinta Normal, Santiago',
  'Museo Nacional de Bellas Artes, Santiago',
  'Plaza de la Constitución, Santiago',
  'Barrio Brasil, Santiago',
  'Barrio Concha y Toro, Santiago',
  'Mall Panorámico, Santiago',
  'Parque Bicentenario, Vitacura',
  'Mall Alto Las Condes, Santiago',
  'Mall Parque Arauco, Santiago',
  'Clínica Santa María, Providencia',
  'Hospital Salvador, Providencia',
  'Plaza Pedro de Valdivia, Santiago',
]

const NOMBRES = [
  'Camila', 'Valentina', 'Sofía', 'Martina', 'Josefa', 'Antonia', 'Isidora', 'Fernanda',
  'Magdalena', 'Constanza', 'Javiera', 'Francisca', 'Catalina', 'Daniela', 'Paulina', 'Emilia',
  'Matías', 'Benjamín', 'Vicente', 'Sebastián', 'Joaquín', 'Cristóbal', 'Nicolás', 'Diego',
  'Tomás', 'Felipe', 'Andrés', 'Rodrigo', 'Marcelo', 'Cristián', 'Patricio', 'Gonzalo',
  'Álvaro', 'Ignacio', 'Raimundo', 'Trinidad', 'Renata', 'Amanda', 'Florencia', 'Pascale',
]
const APELLIDOS = [
  'González', 'Muñoz', 'Rojas', 'Díaz', 'Pérez', 'Soto', 'Contreras', 'Silva', 'Martínez',
  'Sepúlveda', 'Morales', 'Rodríguez', 'López', 'Fuentes', 'Hernández', 'Torres', 'Araya',
  'Flores', 'Espinoza', 'Valenzuela', 'Castillo', 'Tapia', 'Reyes', 'Gutiérrez', 'Castro',
  'Pizarro', 'Álvarez', 'Cáceres', 'Vargas', 'Carrasco', 'Sandoval', 'Zúñiga', 'Vergara',
]
const DOMINIOS = ['gmail.com', 'hotmail.com', 'outlook.com', 'yahoo.com', 'icloud.com']
const sleep = ms => new Promise(r => setTimeout(r, ms))

function slug(texto) {
  return String(texto).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]/g, '')
}

// Nombres y correos realistas, distintos en cada vuelta.
function generarIdentidades(n) {
  const nombres = shuffle(NOMBRES)
  const apellidos = shuffle(APELLIDOS)
  const vistos = new Set()
  const out = []
  let i = 0
  while (out.length < n) {
    const pila = i++
    const nombre = nombres[pila % nombres.length]
    const ap1 = apellidos[(pila * 7 + Math.floor(pila / nombres.length)) % apellidos.length]
    const ap2 = apellidos[(pila * 13 + 3) % apellidos.length]
    const display = ap2 !== ap1 ? `${nombre} ${ap1} ${ap2}` : `${nombre} ${ap1}`
    const dominio = DOMINIOS[Math.floor(Math.random() * DOMINIOS.length)]
    const numero = Math.floor(Math.random() * 90) + 10
    const local = `${slug(nombre)}.${slug(ap1)}${numero}`
    const email = `${local}@${dominio}`
    if (vistos.has(email)) continue
    vistos.add(email)
    out.push({ nombre: display, email })
  }
  return out
}

function leerCantidadLugares() {
  const args = process.argv.slice(2)
  let n = process.env.E2E_LUGARES ? Number(process.env.E2E_LUGARES) : null
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--lugares' || args[i] === '-n') { n = Number(args[++i]); continue }
    if (args[i] === '--help' || args[i] === '-h') {
      console.log('Uso: node scripts/e2e/banos-resenas-public.mjs <cantidad de lugares>')
      process.exit(0)
    }
    if (/^\d+$/.test(args[i])) n = Number(args[i])
  }
  if (n === null) n = 2
  const max = ADDRESS_POOL.length * MAX_POR_DIRECCION
  if (!Number.isInteger(n) || n < 2 || n > max) {
    throw new Error(`Cantidad de lugares inválida: entero entre 2 y ${max}.`)
  }
  return n
}

const LUGARES_A_VISITAR = leerCantidadLugares()

let originalConfig = null
function disableAntiSpam() {
  originalConfig = readFileSync(API_CONFIG, 'utf8')
  if (!/'anti_spam'\s*=>\s*true/.test(originalConfig)) {
    throw new Error(`No se encontró 'anti_spam' => true en ${API_CONFIG}. Agrégalo dentro de banos_resenas.`)
  }
  writeFileSync(API_CONFIG, originalConfig.replace(/'anti_spam'\s*=>\s*true/, "'anti_spam' => false"))
  console.log('anti-spam desactivado para la prueba:', API_CONFIG)
}
function restoreAntiSpam() {
  if (originalConfig !== null) {
    writeFileSync(API_CONFIG, originalConfig)
    console.log('anti-spam restaurado')
  }
}

function cleanupTestData(emails) {
  if (!CLEANUP) {
    console.log(`reseñas conservadas en la base (${(emails || []).length} correos generados). Usa E2E_CLEANUP=1 para borrarlas.`)
    return
  }
  const emailsB64 = Buffer.from(JSON.stringify(emails || []), 'utf8').toString('base64')
  const code = [
    `require ${JSON.stringify(path.join(API_ROOT, 'app/Core/autoload.php'))};`,
    `require ${JSON.stringify(path.join(API_ROOT, 'app/Core/Config.php'))};`,
    `App\\Core\\Config::load(${JSON.stringify(API_CONFIG)});`,
    `$pdo = App\\Core\\Database::connection();`,
    `$emails = json_decode(base64_decode(${JSON.stringify(emailsB64)}), true);`,
    `if ($emails) { $in = implode(',', array_fill(0, count($emails), '?')); $st = $pdo->prepare("DELETE FROM banos_resenas WHERE email IN ($in)"); $st->execute($emails); }`,
    `$pdo->exec("DELETE FROM rate_limits WHERE bucket_key LIKE 'banos_resena:%'");`,
  ].join(' ')
  try {
    execFileSync('php', ['-r', code], { stdio: 'pipe' })
    console.log('reseñas de prueba borradas')
  } catch (e) {
    console.error('no se pudieron limpiar las reseñas de prueba:', e.message)
  }
}

function shuffle(list) {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length)
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++
      results[i] = await fn(items[i], i)
    }
  })
  await Promise.all(workers)
  return results
}

// Tonos aleatorios (positivo/neutro/malo) garantizando variedad: al menos una
// estrella y al menos un mojón cuando se visitan 2+ lugares.
function planificarValoraciones(n) {
  const ciclo = ['positivo', 'neutro', 'malo']
  const tonos = []
  while (tonos.length < n) tonos.push(...ciclo)
  const elegidos = shuffle(tonos.slice(0, n))
  const votos = elegidos.map(t => t === 'positivo' ? 'estrella'
    : t === 'malo' ? 'mojon'
    : (Math.random() < 0.5 ? 'estrella' : 'mojon'))

  if (n >= 2 && !votos.includes('estrella')) {
    const i = elegidos.findIndex(t => t !== 'malo')
    const k = i >= 0 ? i : 0
    elegidos[k] = 'positivo'; votos[k] = 'estrella'
  }
  if (n >= 2 && !votos.includes('mojon')) {
    const i = elegidos.findIndex(t => t !== 'positivo')
    const k = i >= 0 ? i : elegidos.length - 1
    elegidos[k] = 'malo'; votos[k] = 'mojon'
  }
  return elegidos.map((tono, i) => ({ tono, voto: votos[i] }))
}

const TONO_DESC = {
  positivo: 'positivo (destaca lo bueno: aseo, comodidad, buena ubicación, fácil de encontrar)',
  neutro: 'neutro (ni bueno ni malo: cumple, es aceptable, sin exagerar)',
  malo: 'negativo (critica con respeto: sucio, sin papel, descuidado o difícil de encontrar)',
}

function comentarioLocal(tono, lugar, direccion) {
  const base = lugar && lugar.length > 1 ? lugar : direccion
  if (tono === 'positivo') return `El baño de ${base} estaba limpio y bien cuidado; buena ubicación y fácil de encontrar.`
  if (tono === 'malo') return `El baño de ${base} estaba descuidado y sin papel; ojalá lo mantengan mejor.`
  return `El baño de ${base} cumple: ni espectacular ni terrible, pero sirve si andas cerca.`
}

async function generarComentario({ tono, lugar, direccion }) {
  const prompt = `Escribe UN comentario breve (1 o 2 frases, máximo 220 caracteres) en español de Chile, como si fueras una persona que estuvo en "${lugar}" (${direccion}) y opina sobre el baño del lugar. Tono: ${TONO_DESC[tono]}. Reglas: sin groserías ni insultos, sin emojis, sin comillas, sin mencionar que eres IA; solo el texto del comentario.`
  try {
    const ctrl = new AbortController()
    const tope = setTimeout(() => ctrl.abort(), 90000)
    const res = await fetch(META_API + '/v1/chat/completions', {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'meta-ai', messages: [{ role: 'user', content: prompt }] }),
    })
    clearTimeout(tope)
    if (!res.ok) throw new Error('HTTP ' + res.status)
    const data = await res.json()
    let text = (data.choices?.[0]?.message?.content || '').trim()
      .replace(/^["'“”]+|["'“”]+$/g, '')
      .replace(/\s+/g, ' ')
    if (text.length < 5) throw new Error('respuesta vacía')
    return { texto: text.slice(0, 1000), fuente: 'meta-api' }
  } catch (e) {
    return { texto: comentarioLocal(tono, lugar, direccion), fuente: 'local' }
  }
}

const chrome = await launchChrome({ binary: '/usr/bin/google-chrome', extraArgs: ['--hide-scrollbars'] })
const version = await (await fetch(`http://127.0.0.1:${chrome.port}/json/version`)).json()
const cdp = await new CDPConnection(version.webSocketDebuggerUrl).connect()
const errors = []
const consoleErrors = []
const apiResponses = []
const reqMethods = new Map()
const lugares = []
const fallos = []
let correosPrueba = []

try {
  disableAntiSpam()
  const origin = new globalThis.URL(URL).origin
  try { await cdp.send('Browser.grantPermissions', { origin, permissions: ['geolocation'] }) } catch { /* opcional */ }

  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' })
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true })
  const send = (m, p = {}) => cdp.send(m, p, sessionId)
  const evaluate = async expression => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error('eval: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text))
    return r.result.value
  }
  const waitFor = async (expr, timeoutMs = 20000) => {
    const end = Date.now() + timeoutMs
    while (Date.now() < end) {
      const ok = await evaluate(expr).catch(() => false)
      if (ok) return true
      await sleep(200)
    }
    return false
  }

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Network.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await send('Emulation.setGeolocationOverride', { latitude: -33.4372, longitude: -70.6506, accuracy: 20 })

  cdp.on('Runtime.exceptionThrown', p => errors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text))
  cdp.on('Runtime.consoleAPICalled', p => {
    if (p.type === 'error') consoleErrors.push(p.args.map(a => a.value ?? a.description ?? '').join(' '))
  })
  cdp.on('Network.requestWillBeSent', p => {
    if ((p.request?.url || '').includes('/banos/resenas.php')) reqMethods.set(p.requestId, p.request.method)
  })
  cdp.on('Network.responseReceived', p => {
    if ((p.response.url || '').includes('/banos/resenas.php')) {
      apiResponses.push({ url: p.response.url.split('?')[0], status: p.response.status, method: reqMethods.get(p.requestId) || 'GET' })
    }
  })

  console.log('abriendo', URL)
  await send('Page.navigate', { url: URL })
  if (!await waitFor(`!!document.getElementById('input-direccion') && typeof window.buscar === 'function' && typeof L !== 'undefined'`, 30000)) {
    throw new Error('la página de mecago no terminó de cargar')
  }
  await sleep(800)

  const findCard = key => `[...document.querySelectorAll('.resenas')].find(b => b.dataset.key === ${JSON.stringify(key)})`

  async function searchAddress(address) {
    for (let intento = 0; intento < 2; intento++) {
      await evaluate(`(() => {
        const inp = document.getElementById('input-direccion');
        inp.value = ${JSON.stringify(address)};
        inp.dispatchEvent(new Event('input', { bubbles: true }));
      })()`)
      const sug = await waitFor(`(() => { const c = document.getElementById('sugerencias-direccion'); return c && getComputedStyle(c).display !== 'none' && c.querySelectorAll('div').length > 0 })()`, 12000)
      if (sug) {
        const chosen = await evaluate(`(() => { const first = document.querySelector('#sugerencias-direccion div'); const txt = first.textContent.trim(); first.click(); return txt })()`)
        const ok = await waitFor(`(() => { const st = document.getElementById('estado')?.textContent || ''; return st.startsWith('API respondió') && !!document.querySelector('.principal .resenas-toggle') })()`, 30000)
        if (ok) {
          await sleep(900)
          const loc = await evaluate(`document.getElementById('ubicacion-actual')?.textContent?.trim() || ''`)
          return { chosen, loc }
        }
      }
      await sleep(600)
    }
    throw new Error('no se pudo buscar la dirección: ' + address)
  }

  async function leerTarjetas() {
    return await evaluate(`(() => [...document.querySelectorAll('#resultado .resenas')].map(b => {
      const cont = b.closest('.principal, .alternativa');
      let nombre = '';
      if (cont) {
        if (cont.classList.contains('principal')) {
          const h = cont.querySelector('h2');
          nombre = h ? (h.childNodes[0]?.textContent || h.textContent || '').trim() : '';
        } else {
          nombre = (cont.querySelector('.alternativa-top b')?.textContent || '').trim();
        }
      }
      return { key: b.dataset.key, nombre };
    }))()`)
  }

  async function submitReview(key, { voto, nombre, email, mensaje }) {
    if (!await evaluate(`(() => { const b = ${findCard(key)}; if (!b) return false; if (b.querySelector('.resenas-body').hidden) b.querySelector('.resenas-toggle').click(); return true })()`)) {
      throw new Error('no se encontró la tarjeta de reseñas ' + key)
    }
    if (!await waitFor(`(() => { const b = ${findCard(key)}; return b && !b.querySelector('.resenas-body').hidden && !!b.querySelector('.resenas-form') })()`, 5000)) {
      throw new Error('no se abrió el formulario de reseñas')
    }
    await evaluate(`(() => {
      const b = ${findCard(key)};
      const form = b.querySelector('.resenas-form');
      form.querySelector('.voto-btn[data-voto=${JSON.stringify(voto)}]').click();
      form.querySelector('[name=nombre]').value = ${JSON.stringify(nombre)};
      form.querySelector('[name=email]').value = ${JSON.stringify(email)};
      form.querySelector('[name=mensaje]').value = ${JSON.stringify(mensaje)};
      form.querySelector('.resenas-enviar').click();
    })()`)
    const end = Date.now() + 30000
    let msg = ''
    while (Date.now() < end) {
      msg = await evaluate(`(() => { const b = ${findCard(key)}; return b ? b.querySelector('.resenas-msg')?.textContent?.trim() || '' : '' })()`).catch(() => '')
      if (msg) break
      await sleep(200)
    }
    if (!/Gracias/i.test(msg)) throw new Error('envío falló para ' + key + ': ' + msg)
    await sleep(700)
    return await evaluate(`(() => {
      const b = ${findCard(key)};
      return {
        resumen: b.querySelector('.resenas-resumen')?.textContent?.trim() || '',
        lista: b.querySelector('.resenas-lista')?.innerText?.trim().slice(0, 500) || ''
      }
    })()`)
  }

  async function openRouteMap(key) {
    const clicked = await evaluate(`(() => {
      const b = ${findCard(key)};
      if (!b) return false;
      const cont = b.closest('.principal, .alternativa');
      const link = cont && (cont.querySelector('.btnLlegar') || cont.querySelector('.alternativa-top a'));
      if (!link) return false;
      link.click();
      return true;
    })()`)
    if (!clicked) throw new Error('no se encontró el enlace para abrir el mapa de ' + key)
    if (!await waitFor(`(() => { const m = document.getElementById('modal-ruta'); return m && m.style.display === 'flex' && !!document.querySelector('#mapa-ruta.leaflet-container') })()`, 8000)) {
      throw new Error('no se abrió el mapa de ruta')
    }
    let puntos = 0
    const end = Date.now() + 9000
    while (Date.now() < end) {
      puntos = await evaluate(`(() => { try { return (typeof lineaRutaModal !== 'undefined' && lineaRutaModal && lineaRutaModal.getLatLngs) ? lineaRutaModal.getLatLngs().length : 0 } catch (e) { return 0 } })()`).catch(() => 0)
      if (puntos > 2) break
      await sleep(350)
    }
    await sleep(250)
    const info = await evaluate(`(() => {
      const m = document.getElementById('mapa-ruta');
      const r = m ? m.getBoundingClientRect() : null;
      return {
        modal: document.getElementById('modal-ruta')?.style.display || 'none',
        mapa: r ? Math.round(r.width) + 'x' + Math.round(r.height) : '',
        distancia: document.getElementById('ruta-distancia')?.textContent || '',
        tiempo: document.getElementById('ruta-tiempo')?.textContent || ''
      };
    })()`)
    await evaluate(`document.querySelector('.modal-ruta-cerrar')?.click()`)
    await waitFor(`document.getElementById('modal-ruta')?.style.display === 'none'`, 3000)
    return { ...info, puntosRuta: puntos }
  }

  const planes = planificarValoraciones(LUGARES_A_VISITAR)
  const identidades = generarIdentidades(LUGARES_A_VISITAR)
  correosPrueba = identidades.map(x => x.email)
  const direcciones = shuffle(ADDRESS_POOL)
  const revisadas = new Set()
  let planIdx = 0

  for (const address of direcciones) {
    if (lugares.length >= LUGARES_A_VISITAR) break
    let elegida = ''
    try {
      const r = await searchAddress(address)
      elegida = r.chosen.split(',')[0]
    } catch (e) {
      console.log('dirección omitida:', address, '-', e.message)
      continue
    }

    const tarjetas = (await leerTarjetas()).filter(c => c.key && !revisadas.has(c.key))
    const faltan = LUGARES_A_VISITAR - lugares.length
    const lote = tarjetas.slice(0, faltan)
    if (!lote.length) continue

    const lotePlanes = lote.map(() => planes[planIdx++])
    const comentarios = await mapLimit(lote, 4, async (c, j) => {
      const plan = lotePlanes[j]
      return await generarComentario({ tono: plan.tono, lugar: c.nombre || elegida, direccion: address })
    })

    for (let j = 0; j < lote.length; j++) {
      if (lugares.length >= LUGARES_A_VISITAR) break
      const c = lote[j]
      const plan = lotePlanes[j]
      const com = comentarios[j]
      const n = lugares.length + 1
      const ident = identidades[n - 1]
      const email = ident.email
      const nombre = ident.nombre
      try {
        const result = await submitReview(c.key, { voto: plan.voto, nombre, email, mensaje: com.texto })
        const mapa = await openRouteMap(c.key)
        revisadas.add(c.key)
        lugares.push({
          n, direccion: address, elegida, key: c.key, nombre: c.nombre || elegida,
          tono: plan.tono, voto: plan.voto,
          comentario: com.texto, fuenteComentario: com.fuente,
          resumen: result.resumen, listaOk: result.lista.includes(com.texto),
          mapa,
        })
        console.log(`[${n}/${LUGARES_A_VISITAR}] ${c.nombre || elegida} · ${plan.tono}→${plan.voto} (${com.fuente}) · ${result.resumen} · mapa ${mapa.puntosRuta}pts`)
      } catch (e) {
        fallos.push({ direccion: address, key: c.key, nombre: c.nombre, error: e.message })
        console.log(`[${n}] FALLÓ ${c.nombre || elegida}: ${e.message}`)
      }
    }
  }

  const distintos = new Set(lugares.map(p => p.key)).size
  const votos = new Set(lugares.map(p => p.voto))
  const post201 = apiResponses.filter(r => r.method === 'POST' && r.status === 201).length
  const mapasOk = lugares.every(p => p.mapa.modal === 'flex' && p.mapa.mapa !== '' && p.mapa.puntosRuta >= 2)
  const resumenesOk = lugares.every(p => /%/.test(p.resumen) && p.listaOk)
  const metaOk = lugares.filter(p => p.fuenteComentario === 'meta-api').length
  const pass = lugares.length === LUGARES_A_VISITAR
    && distintos === LUGARES_A_VISITAR
    && votos.size >= 2
    && post201 >= LUGARES_A_VISITAR
    && mapasOk && resumenesOk
    && errors.length === 0 && consoleErrors.length === 0
    && fallos.length === 0

  console.log('\n=== RESULTADO ===')
  console.log(JSON.stringify({
    url: URL,
    lugaresVisitados: lugares.length,
    lugaresDistintos: distintos,
    votosUsados: [...votos],
    comentariosMetaApi: metaOk,
    antiSpamDesactivado: true,
    post201,
    fallos,
    errors,
    consoleErrors: consoleErrors.slice(0, 10),
    pass,
  }, null, 1))
  if (!pass) console.log('detalle:', JSON.stringify(lugares.slice(0, 2), null, 1))

  if (!pass) process.exitCode = 1
} catch (e) {
  console.error('E2E ERROR:', e.message)
  console.error('errors:', JSON.stringify(errors))
  console.error('consoleErrors:', JSON.stringify(consoleErrors.slice(0, 10)))
  process.exitCode = 1
} finally {
  try { cleanupTestData(correosPrueba) } catch { /* ignore */ }
  restoreAntiSpam()
  try { cdp.close() } catch { /* ignore */ }
  await chrome.close().catch(() => {})
}
