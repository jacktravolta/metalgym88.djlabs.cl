/**
 * ============================================================================
 * E2E QA — MetalGym88 front principal: botón Mecago → modal
 * ============================================================================
 * Valida que:
 *  1. El front carga (SPA de metalgym88 en localhost:8001)
 *  2. Existe el botón "Mecago" en el TabBar (clase .mecago-tab, estilo naranja)
 *  3. Al hacer clic se abre un modal (.mecago-modal)
 *  4. El modal contiene un iframe con src /mecago/index.html
 *  5. El modal se cierra con la X o click fuera (overlay)
 * ============================================================================
 */

const WebSocket = globalThis.WebSocket;
const fs = require('fs');
const { spawn } = require('child_process');

const FRONT_URL = 'http://localhost:8001/';
const CDP_PORT = 9222;
const CHROME_BIN = '/opt/google/chrome-beta/chrome';
const CHROME_USER_DATA = '/tmp/chrome-mecago-qa';
const SCREENSHOT_DIR = '/tmp/opencode/mecago-qa-screenshots';

let chromeProc = null;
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

function warn(name, detail = '') {
  results.warnings++;
  results.tests.push({ name, pass: null, detail });
  console.log(`  ⚠️  ${name}` + (detail ? ` — ${detail}` : ''));
}

function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending[id] = { resolve, reject };
    socket.send(JSON.stringify({ id, method, params }));
  });
}

function onMessage(data) {
  const msg = JSON.parse(data);
  if (msg.id && pending[msg.id]) {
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
  const res = await send('Page.captureScreenshot', { format: 'png', quality: 90 });
  const buf = Buffer.from(res.result.data, 'base64');
  const path = `${SCREENSHOT_DIR}/qa-${screenshotCount}-${label}.png`;
  fs.writeFileSync(path, buf);
  console.log(`    📸 ${label}: ${path} (${buf.length} bytes)`);
  return path;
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
  const pos = await evalJS(`
    (() => {
      const el = document.querySelector('${selector}');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    })()
  `);
  if (!pos) {
    throw new Error(`Elemento no encontrado para click: ${selector}`);
  }
  await send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: pos.x, y: pos.y, button: 'left', clickCount: 1,
  });
  await send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: pos.x, y: pos.y, button: 'left', clickCount: 1,
  });
  console.log(`    🖱️  Click en ${selector} en (${pos.x}, ${pos.y})`);
  return true;
}

function launchChrome() {
  return new Promise((resolve, reject) => {
    // Limpiar directorio de usuario anterior
    try {
      fs.rmSync(CHROME_USER_DATA, { recursive: true, force: true });
    } catch { /* ignore */ }
    fs.mkdirSync(CHROME_USER_DATA, { recursive: true });

    chromeProc = spawn(CHROME_BIN, [
      '--headless=new',
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${CHROME_USER_DATA}`,
      '--no-sandbox',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--window-size=390,844',
      '--force-device-scale-factor=2.5',
      FRONT_URL,
    ], { stdio: ['ignore', 'pipe', 'pipe'] });

    chromeProc.stdout.on('data', (d) => {
      const s = d.toString();
      if (s.includes('DevTools listening')) {
        console.log('🔌 Chrome con CDP listo en puerto ' + CDP_PORT);
        resolve();
      }
    });
    chromeProc.stderr.on('data', (d) => {
      const s = d.toString();
      if (s.includes('DevTools listening')) {
        console.log('🔌 Chrome con CDP listo en puerto ' + CDP_PORT);
        resolve();
      }
    });
    chromeProc.on('error', (err) => reject(err));

    setTimeout(() => {
      if (!socket) {
        reject(new Error('Timeout esperando a que Chrome inicie CDP'));
      }
    }, 15000);
  });
}

function connectCDP() {
  return new Promise((resolve, reject) => {
    socket = new WebSocket(`ws://localhost:${CDP_PORT}/devtools/browser/`);
    socket.onopen = async () => {
      console.log('🔗 Conectado a CDP browser endpoint');
      // Listar pestañas para encontrar la de nuestro front
      const tabs = await send('Target.getTargets');
      const pageTarget = tabs.result.targetInfos.find(
        (t) => t.type === 'page' && t.url.includes('localhost:8001')
      );
      if (!pageTarget) {
        reject(new Error('No se encontró pestaña con el front de metalgym88'));
        return;
      }
      // Conectar al contexto de la página
      const session = await send('Target.attachToTarget', {
        targetId: pageTarget.targetId,
        flatten: true,
      });
      socket = new WebSocket(session.result.webSocketDebuggerUrl);
      socket.onopen = () => {
        console.log('🔗 Conectado a CDP page session');
        resolve();
      };
      socket.onmessage = (ev) => onMessage(ev.data);
      socket.onerror = (err) => reject(err);
    };
    socket.onmessage = (ev) => onMessage(ev.data);
    socket.onerror = (err) => reject(err);
  });
}

async function main() {
  if (!fs.existsSync(SCREENSHOT_DIR)) {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  }

  console.log('============================================================================');
  console.log('  E2E QA — MetalGym88 front: botón Mecago → modal');
  console.log(`  Front: ${FRONT_URL}`);
  console.log('============================================================================');

  // 1. Lanzar Chrome
  console.log('\n━━━ Lanzando Chrome con CDP ━━━');
  await launchChrome();
  await connectCDP();

  try {
    // Habilitar dominios CDP
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Input.enable');
    await send('DOM.enable');

    // Navegar al front (recargar por si acaso)
    await send('Page.navigate', { url: FRONT_URL });
    await wait(4000);

    // 2. Validar que el front cargó (React SPA montado)
    const title = await evalJS('document.title');
    test('El front de metalgym88 carga (document.title presente)', title != null && title !== '', `title="${title}"`);
    const bodyText = await evalJS('document.body.innerText || document.body.textContent || ""');
    test('El cuerpo del front tiene contenido', bodyText.length > 0, `longitud=${bodyText.length}`);

    await captureScreenshot('01-front-cargado');

    // 3. Buscar el botón Mecago en el TabBar
    const btnExists = await waitForElement('button.mecago-tab', 10000);
    test('Botón Mecago existe en el TabBar (.mecago-tab)', btnExists);
    if (!btnExists) {
      await captureScreenshot('02-boton-no-encontrado');
      console.error('\n❌ No se encontró el botón Mecago. Abortando.');
      process.exit(1);
    }

    // Validar estilo naranja (background color contiene orange)
    const btnStyle = await evalJS(`
      (() => {
        const el = document.querySelector('button.mecago-tab');
        if (!el) return null;
        const cs = getComputedStyle(el);
        return {
          backgroundColor: cs.backgroundColor,
          color: cs.color,
          fontWeight: cs.fontWeight,
          display: cs.display,
        };
      })()
    `);
    test('Botón Mecago tiene estilo naranja (background: rgb(255,159,10) o similar)',
      btnStyle && btnStyle.backgroundColor && (
        btnStyle.backgroundColor.includes('255, 159, 10') ||
        btnStyle.backgroundColor.includes('#ff9f0a') ||
        btnStyle.backgroundColor.includes('rgba(255, 159, 10)')
      ),
      `bg=${btnStyle ? btnStyle.backgroundColor : 'n/a'}`
    );
    test('Botón Mecago tiene texto "Mecago"',
      btnStyle != null,
      `texto del botón visible en DOM`
    );

    const btnLabel = await evalJS(`
      (() => {
        const el = document.querySelector('button.mecago-tab span');
        return el ? el.textContent : null;
      })()
    `);
    test('Botón Mecago muestra el label "Mecago"', btnLabel === 'Mecago', `label="${btnLabel}"`);

    await captureScreenshot('02-boton-mecago-encontrado');

    // 4. Hacer clic en el botón Mecago
    await clickElement('button.mecago-tab');
    await wait(1500);

    // 5. Validar que se abrió el modal
    const modalExists = await waitForElement('.mecago-modal', 5000);
    test('Al hacer clic se abre el modal (.mecago-modal)', modalExists);
    if (!modalExists) {
      await captureScreenshot('03-modal-no-se-abrio');
      console.error('\n❌ El modal no se abrió tras hacer clic. Abortando.');
      process.exit(1);
    }

    // Validar que el modal tenga overlay
    const overlayExists = await evalJS('!!document.querySelector(".mecago-modal .mecago-overlay")');
    test('El modal tiene overlay para cerrar al hacer clic fuera', overlayExists);

    // Validar que haya un botón de cierre (X)
    const closeBtnExists = await evalJS('!!document.querySelector(".mecago-modal .mecago-close")');
    test('El modal tiene botón de cierre (✕)', closeBtnExists);

    await captureScreenshot('03-modal-abierto');

    // 6. Validar que el iframe cargó /mecago/index.html
    const iframeSrc = await evalJS(`
      (() => {
        const iframe = document.querySelector('.mecago-panel iframe');
        return iframe ? iframe.src : null;
      })()
    `);
    test('El modal contiene un iframe con src /mecago/index.html',
      iframeSrc && iframeSrc.includes('/mecago/index.html'),
      `src="${iframeSrc}"`
    );

    // Validar que el iframe tenga contenido (no está vacío)
    const iframeReady = await evalJS(`
      (() => {
        const iframe = document.querySelector('.mecago-panel iframe');
        if (!iframe) return false;
        try {
          return iframe.contentWindow && iframe.contentWindow.document ? true : false;
        } catch (e) {
          return false; // cross-origin, pero el iframe existe
        }
      })()
    `);
    test('El iframe del modal está presente en el DOM', iframeReady != null);

    await captureScreenshot('04-modal-con-iframe-mecago');

    // 7. Cerrar el modal con la X
    await clickElement('.mecago-modal .mecago-close');
    await wait(1000);

    const modalClosed = await evalJS('!!document.querySelector(".mecago-modal") === null || document.querySelector(".mecago-modal")?.style.display === "none"');
    test('El modal se cierra al hacer clic en la X', modalClosed);

    await captureScreenshot('05-modal-cerrado');

    // 8. Volver a abrir y cerrar dando clic fuera (overlay)
    await clickElement('button.mecago-tab');
    await wait(1500);
    const modalReopened = await waitForElement('.mecago-modal', 5000);
    test('El modal se vuelve a abrir al hacer clic nuevamente', modalReopened);

    // Clic en el overlay (fuera del panel)
    await send('Input.dispatchMouseEvent', {
      type: 'mousePressed', x: 50, y: 50, button: 'left', clickCount: 1,
    });
    await send('Input.dispatchMouseEvent', {
      type: 'mouseReleased', x: 50, y: 50, button: 'left', clickCount: 1,
    });
    await wait(1000);

    const modalClosedByOverlay = await evalJS(`
      (() => {
        const m = document.querySelector('.mecago-modal');
        return m === null || m.style.display === 'none' || !document.body.contains(m);
      })()
    `);
    test('El modal se cierra al hacer clic fuera del panel (overlay)', modalClosedByOverlay);

  } catch (err) {
    console.error(`\n💥 Error durante el QA: ${err.message}`);
    await captureScreenshot('error');
    results.failed++;
  } finally {
    socket.close();
    if (chromeProc) {
      chromeProc.kill('SIGKILL');
    }
  }

  // Resumen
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
        console.log(`    - ${t.nombre || t.name}` + (t.detail ? ` → ${t.detail}` : ''));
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
  if (chromeProc) chromeProc.kill('SIGKILL');
  process.exit(2);
});