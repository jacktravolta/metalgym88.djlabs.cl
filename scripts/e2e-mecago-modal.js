/**
 * ============================================================================
 * E2E QA — MetalGym88 front principal: botón Mecago → modal (CDP simplificado)
 * ============================================================================
 * Valida que:
 *  1. El front carga (SPA de metalgym88)
 *  2. Existe el botón "Mecago" en el TabBar (clase .mecago-tab, estilo naranja)
 *  3. Al hacer clic se abre un modal (.mecago-modal)
 *  4. El modal contiene un iframe con src /mecago/index.html
 *  5. El modal se cierra con la X o click fuera (overlay)
 * ============================================================================
 */

import WebSocket from 'ws';
import fs from 'fs';

// Argumento opcional: webSocketDebuggerUrl de un Chrome ya ejecutándose
const WS_URL_ARG = process.argv[2];
const FRONT_URL = 'http://localhost:8001/';
const SCREENSHOT_DIR = '/tmp/opencode/mecago-qa-screenshots-final';

let socket = null;
let nextId = 1;
let pending = {};
let screenshotCount = 0;
let results = { passed: 0, failed: 0, warnings: 0, tests: [] };

function test(name, condition, detail = '') {
  const entry = { name, pass: Boolean(condition), detail };
  results.tests.push(entry);
  if (entry.pass) {
    results.passed++;
    console.log(`  ✅ ${name}`);
  } else {
    results.failed++;
    console.log(`  ❌ ${name}` + (detail ? ` — ${detail}` : ''));
  }
}

function send(method, params = {}, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      if (pending[id]) {
        delete pending[id];
        reject(new Error(`CDP timeout: ${method} no respondió en ${timeoutMs}ms`));
      }
    }, timeoutMs);
    pending[id] = { resolve, reject, timer };
    socket.send(JSON.stringify({ id, method, params }));
  });
}

function onMessage(data) {
  let msg;
  try {
    msg = JSON.parse(data);
  } catch {
    return;
  }
  if (msg.id && pending[msg.id]) {
    clearTimeout(pending[msg.id].timer);
    pending[msg.id].resolve(msg);
    delete pending[msg.id];
  }
}

async function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function evalJS(expression) {
  const res = await send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (res.result && res.result.result && res.result.result.exceptionDetails) {
    throw new Error('JS exception: ' + JSON.stringify(res.result.result.exceptionDetails));
  }
  return res.result.result.value;
}

async function captureScreenshot(label) {
  screenshotCount++;
  try {
    const res = await send('Page.captureScreenshot', { format: 'png', quality: 80 });
    const buf = Buffer.from(res.result.data, 'base64');
    const path = `${SCREENSHOT_DIR}/qa-${screenshotCount}-${label}.png`;
    fs.writeFileSync(path, buf);
    console.log(`    📸 ${label}: ${path} (${buf.length} bytes)`);
  } catch (e) {
    console.log(`    ⚠️  Captura falló: ${e.message}`);
  }
}

async function waitForElement(selector, maxMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    const exists = await evalJS(`!!document.querySelector('${selector}')`);
    if (exists) return true;
    await wait(500);
  }
  return false;
}

async function clickElement(selector) {
  // Usar Runtime.evaluate para hacer clic (evita necesitar Input.enable)
  const result = await evalJS(`
    (() => {
      const el = document.querySelector('${selector}');
      if (!el) return { ok: false, reason: 'not found' };
      el.click();
      return { ok: true, x: el.getBoundingClientRect().left + el.getBoundingClientRect().width / 2, y: el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2 };
    })()
  `);
  if (!result.ok) {
    throw new Error(`Elemento no encontrado para click: ${selector} (${result.reason})`);
  }
  console.log(`    🖱️  Click en ${selector} en (${result.x}, ${result.y})`);
  return true;
}

async function connectCDP(wsUrl) {
  return new Promise((resolve, reject) => {
    socket = new WebSocket(wsUrl);
    socket.on('open', () => {
      console.log('🔗 Conectado a CDP page session');
      resolve();
    });
    socket.on('message', (ev) => onMessage(ev.data));
    socket.on('error', (err) => {
      console.error('WebSocket error:', err.message);
      reject(err);
    });
    setTimeout(() => reject(new Error('Timeout conectando a CDP page')), 10000);
  });
}

async function runQA() {
  // Habilitar Runtime (fire-and-forget: no esperamos respuesta, como en el test mínimo)
  socket.send(JSON.stringify({ id: nextId++, method: 'Runtime.enable' }));
  await wait(1000);

  // Prueba de conexión
  const ping = await evalJS('1 + 1');
  console.log('🧪 CDP ping (1+1):', ping);

  // Navegar al front principal
  console.log('🌐 Navegando a:', FRONT_URL);
  await evalJS(`window.location.href = "${FRONT_URL}"`);
  await wait(5000);

  // 1. Validar que el front cargó
  const title = await evalJS('document.title');
  test('El front de metalgym88 carga', title != null && title !== '', `title="${title}"`);

  await captureScreenshot('01-front-cargado');

  // 2. Buscar el botón Mecago
  const btnExists = await waitForElement('button.mecago-tab', 10000);
  test('Botón Mecago existe en el TabBar (.mecago-tab)', btnExists);
  if (!btnExists) {
    await captureScreenshot('02-boton-no-encontrado');
    console.error('\n❌ No se encontró el botón Mecago. Abortando.');
    process.exit(1);
  }

  const btnStyle = await evalJS(`
    (() => {
      const el = document.querySelector('button.mecago-tab');
      if (!el) return null;
      const cs = getComputedStyle(el);
      return cs.backgroundColor;
    })()
  `);
  test('Botón Mecago tiene estilo naranja',
    btnStyle && (btnStyle.includes('255, 159, 10') || btnStyle.includes('#ff9f0a') || btnStyle.includes('rgba(255, 159, 10)')),
    `bg=${btnStyle || 'n/a'}`
  );

  const btnLabel = await evalJS(`
    (() => {
      const el = document.querySelector('button.mecago-tab span');
      return el ? el.textContent : null;
    })()
  `);
  test('Botón Mecago muestra "Mecago"', btnLabel === 'Mecago', `label="${btnLabel}"`);

  await captureScreenshot('02-boton-mecago-encontrado');

  // 3. Hacer clic en el botón Mecago
  await clickElement('button.mecago-tab');
  await wait(1500);

  // 4. Validar modal abierto
  const modalExists = await waitForElement('.mecago-modal', 5000);
  test('Al hacer clic se abre el modal (.mecago-modal)', modalExists);
  if (!modalExists) {
    await captureScreenshot('03-modal-no-se-abrio');
    console.error('\n❌ El modal no se abrió. Abortando.');
    process.exit(1);
  }

  const overlayExists = await evalJS('!!document.querySelector(".mecago-modal .mecago-overlay")');
  test('El modal tiene overlay', overlayExists);

  const closeBtnExists = await evalJS('!!document.querySelector(".mecago-modal .mecago-close")');
  test('El modal tiene botón de cierre (✕)', closeBtnExists);

  await captureScreenshot('03-modal-abierto');

  // 5. Validar iframe con /mecago/index.html
  const iframeSrc = await evalJS(`
    (() => {
      const iframe = document.querySelector('.mecago-panel iframe');
      return iframe ? iframe.src : null;
    })()
  `);
  test('El modal contiene iframe con /mecago/index.html',
    iframeSrc && iframeSrc.includes('/mecago/index.html'),
    `src="${iframeSrc}"`
  );

  await captureScreenshot('04-modal-con-iframe-mecago');

  // 6. Cerrar con la X
  await clickElement('.mecago-modal .mecago-close');
  await wait(1000);

  const modalClosed = await evalJS(`
    (() => {
      const m = document.querySelector('.mecago-modal');
      return m === null || m.style.display === 'none';
    })()
  `);
  test('El modal se cierra con la X', modalClosed);

  await captureScreenshot('05-modal-cerrado');

  // 7. Reabrir y cerrar con clic fuera (overlay)
  await clickElement('button.mecago-tab');
  await wait(1500);
  const modalReopened = await waitForElement('.mecago-modal', 5000);
  test('El modal se vuelve a abrir', modalReopened);

  await evalJS(`
    (() => {
      const el = document.querySelector('.mecago-modal .mecago-overlay');
      if (el) el.click();
      return true;
    })()
  `);
  await wait(1000);

  const modalClosedByOverlay = await evalJS(`
    (() => {
      const m = document.querySelector('.mecago-modal');
      return m === null || m.style.display === 'none' || !document.body.contains(m);
    })()
  `);
  test('El modal se cierra con clic fuera (overlay)', modalClosedByOverlay);
}

async function main() {
  if (!fs.existsSync(SCREENSHOT_DIR)) {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  }

  console.log('============================================================================');
  console.log('  E2E QA — MetalGym88 front: botón Mecago → modal');
  console.log(`  Front: ${FRONT_URL}`);
  console.log('============================================================================');

  const wsUrl = WS_URL_ARG;
  if (!wsUrl) {
    console.error('❌ Se requiere webSocketDebuggerUrl como argumento');
    console.log('   Uso: node e2e-mecago-modal.js "ws://localhost:9222/devtools/page/..."');
    process.exit(1);
  }

  await connectCDP(wsUrl);

  try {
    await runQA();
  } catch (err) {
    console.error(`\n💥 Error durante el QA: ${err.message}`);
    await captureScreenshot('error');
    results.failed++;
  } finally {
    socket.close();
  }

  console.log('\n============================================================================');
  console.log('  RESUMEN QA — Mecago modal en metalgym88 front');
  console.log('============================================================================');
  console.log(`  ✅ Pasados : ${results.passed}`);
  console.log(`  ❌ Fallidos: ${results.failed}`);
  console.log(`  ⚠️  Advertencias: ${results.warnings}`);
  console.log(`  📊 Total   : ${results.tests.length}`);
  console.log('----------------------------------------------------------------------------');
  if (results.failed > 0) {
    console.log('\n  FALLOS:');
    for (const t of results.tests) {
      if (t.pass === false) {
        console.log(`    - ${t.name}` + (t.detail ? ` → ${t.detail}` : ''));
      }
    }
    console.log('\n  ❌ QA FINALIZADO CON FALLOS');
    process.exit(1);
  } else {
    console.log('\n  ✅ QA FINALIZADO SIN FALLOS');
    process.exit(0);
  }
}

main().catch((err) => {
  console.error(`\n💥 Error inesperado: ${err.message}`);
  if (socket) socket.close();
  process.exit(2);
});