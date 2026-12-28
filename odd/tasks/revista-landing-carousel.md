# Feature — Revista METALGYM 88 en el hero + clips web

## Objective

Sacar del hero la tarjeta de tres ejercicios sueltos (Press banca con barra,
Jalón al pecho en polea, Sentadilla completa con barra) y reutilizar esa misma
tarjeta para mostrar la revista METALGYM 88 real como carrusel: una captura a
la vez, avanzando sola. Además, dejar 10 clips web-optimized hojeando la
revista.

## Decisiones

- La revista que se usa es la existente en
  `/home/test/test/controldecarroceria/ads.djlabs.cl/test/Kiva_v3_Final_LIMPIO/Kiva_v3_Final_Limpio/revista/`
  (y `revista-vol2/`), servida con PHP en `http://127.0.0.1:8770/Kiva_v3_Final_Limpio/revista/`.
  No se reconstruye ni se copia: las capturas y clips salen de esa revista real.
- Capturas: viewport 1200×800 (3:2), Chrome headless + CDP, video inline
  reproduciéndose para que la ficha y el fotograma del video se vean.
  10 slides WebP (~40–70 KB c/u, 1200×800, quality 82) en
  `public/data/revista/slide-01.webp` … `slide-10.webp`.
- Clips: screencast CDP a 1200×800, H.264 High yuv420p 30 fps, CRF 28,
  faststart, sin audio. 10 MP4 (~228–677 KB c/u) en
  `public/data/revista/clips/`:
  portada, índice, ficha zoom, video modal y seis recorridos por sección
  (glúteos, piernas, abdomen, brazos, espalda+pecho, full body).
- Tarjeta reutilizada: `.lg-show` pasa a renderizar `<RevistaCarousel />`
  con `.lg-revista-stage` (una `.lg-revista-slide.is-active` visible a la vez,
  transición de opacidad), 10 puntos clicables (`.lg-revista-dot`) y la
  `.lg-show-bar` existente con copy de la revista. Auto-avance cada 4000 ms
  (`REVISTA_INTERVAL_MS`).
- Se elimina `SHOWCASE`, el cálculo `showcase` y el import sin uso de
  `EXIDX, gifSrc` en `Landing.jsx`.

## Verificación (evidencia)

- `npm run build` → OK; `dist/` reconstruido (incluye `dist/data/revista/`).
- `npm run test` → 573 passed, 4 failed preexistentes y ajenos al cambio
  (`scripts/csp.test.js` middleware vs `_headers`, `src/lib/locales.test.js`
  claves MeCago, `src/lib/wallet.test.js` privacidad Mercado Pago/analytics).
- Landing servida desde `dist` en `http://127.0.0.1:8119/` vía headless Chrome:
  10 slides, 10 dots, activa 0 → 1 → 2 tras 4.5 s y 8.7 s; clic en punto 4
  salta a slide 4; imagen `complete` con `naturalWidth 1200`; barra
  “Revista interactiva · 60 ejercicios con ficha y video”.
- Móvil 390×844: `.lg-revista-stage` 324×216 (3:2), sin desbordes del card.
- Clips: `ffprobe` h264/High/1200×800/yuv420p/30 fps; `moov` antes de `mdat`
  (faststart) en los 10; revisión visual por frames y hojas de contacto.

## Archivos

- `src/views/Landing.jsx` — `REVISTA_SLIDES`, `RevistaCarousel`, reemplazo del showcase.
- `src/landing.css` — estilos `.lg-revista-*`, limpieza de `.lg-show-grid`/`figure`.
- `public/data/revista/slide-01..10.webp` — capturas para el carrusel.
- `public/data/revista/clips/clip-01..10-*.mp4` — clips web.
- `dist/` — build actualizado.

## Tareas

- [x] Capturar 10 slides de la revista (1200×800 WebP) desde la revista real.
- [x] Generar 10 clips H.264 faststart hojeando la revista.
- [x] Reemplazar el showcase de ejercicios por el carrusel en la tarjeta `.lg-show`.
- [x] Auto-avance de una foto por vez + puntos + accesibilidad + responsive.
- [x] Build y verificación en navegador headless (desktop y móvil).

## Galería TikTok y recuperación (2026-12-28)

- Se restauró el estado bueno de la landing desde el snapshot de OpenCode
  (`84027e1`: `src/views/Landing.jsx`, `src/landing.css`, `index.html`,
  `public/index.html`, `_headers`, `public/_headers`, `functions/_middleware.js`,
  `public/js/analytics-consent.js`, `public/mecago/index.html`, `public/data/*`,
  `odd/tasks/revista-landing-carousel.md`), perdido por `git checkout` y
  `git clean -fd` del turno anterior.
- Galería TikTok: una sola fila visual con 11 previews únicas
  (`public/data/previews/*.jpg`, sin el video duplicado `7654185691156466952`),
  desplazamiento automático continuo (requestAnimationFrame, ~32 px/s, bucle
  sin corte con dos `.lg-tiktok-group` — la copia es `aria-hidden`/no
  focusable), pausa al pasar el cursor y respeto a `prefers-reduced-motion`.
  Las flechas prev/next pausan el auto-scroll 700 ms y mueven una tarjeta
  (256 px) con `scrollBy({ behavior: 'smooth' })`.
- `mecago-panel` en `landing.css` e `index.css`: `min(94vw, 1100px)`.
- Baño Cercano (`/mecago/index.html`, `public/mecago/index.html`,
  `mecago/index.html`): siempre consulta el dominio público
  `https://api.djlabs.cl/banos/api.php` (sin proxy relativo `/api/banos`),
  con mensaje de error amable si falla.
- Verificación headless en `http://localhost:8119/`: sin errores de consola ni
  excepciones; 10 slides de la revista con auto-avance y salto por puntos;
  22 tarjetas TikTok (11 × 2) en una sola fila, scroll automático
  15 → 113 → 203; flechas next +268 / prev −244; modal MeCago 1100 px;
  enlaces a TikTok con `target="_blank"`. Mecago: `API respondió: 8 lugares`,
  `.principal` visible, 7 alternativas, sin errores de red.
  (Nota: la API solo admite CORS desde `*.djlabs.cl` y `http://localhost*`;
  por `http://127.0.0.1` el navegador la bloquea.)
- No se desplegó nada a producción.

## Tareas (2026-12-28)

- [x] Restaurar landing y assets desde snapshot (`84027e1`).
- [x] Galería TikTok en una línea con flechas prev/next y efecto carrusel.
- [x] Quitar video duplicado `7654185691156466952` (JSON y preview).
- [x] Modal MeCago a 1100 px en landing y app.
- [x] Build + verificación en navegador sin pantalla negra.

## Pendiente

- Confirmación del usuario para borrar los duplicados generados en
  `/mnt/datos/kiva-v3/generated/u-qa4/` (`build-revista.py`,
  `metalgym88-hotmart/index.html`, `metalgym88-hotmart-vol2/index.html`,
  `revista-metalmgym88.html`); los directorios de assets se mantienen.

## Producción: iframe de mecago, logo y header móvil (2026-12-28)

- Causa del iframe roto en prod: `X-Frame-Options: DENY` + `frame-ancestors 'none'`
  del CSP canónico; además el CSP bloqueaba Leaflet (unpkg) y Nominatim, y
  `Permissions-Policy: geolocation=()` bloqueaba el GPS.
- `functions/_middleware.js`: `MECAGO_CSP` + rama `/mecago` (frame-ancestors
  'self', SAMEORIGIN, geolocation=(self), unpkg/nominatim permitidos). Los
  iframes de Landing y TabBar apuntan a `/mecago/` con `allow="geolocation"`.
  `_headers`/`public/_headers` con regla `/mecago/*` (detach + override) y
  `geolocation=(self)` global. CSP canónico alineado (wildcards analytics).
- Nuevo logo metalgym88 (color) desde
  `/mnt/datos/kiva-v3/generated/u-qa4/metalgym88/logo/Sin nombre.png`:
  `public/logo.png`, `icon-180.png`, `icon-512.png`, `logo.jpg`; referencias
  en Landing/App/Login/TabBar/legal y logo visible en header de mecago.
- Header móvil: media queries ≤639.98px y ≤359.98px; MeCago y burger caben
  en 390/360/320 px sin desbordes.

## Mecago: rutas reales y doble X (2026-12-28)

- `obtenerRutaReal()`: FOSSGIS `routed-foot` (a pie) y fallback OSRM driving,
  `overview=full&geometries=geojson`; si ambos fallan queda la línea recta
  discontinua. Se usa en el mapa principal (mejor opción) y en el modal de ruta
  (actualiza distancia/tiempo). Hosts en `connect-src` de `MECAGO_CSP` y
  `_headers`.
- La página de mecago avisa al padre por `postMessage` cuando abre/cierra el
  modal de ruta; Landing y TabBar ocultan su X exterior mientras el modal
  interno está abierto (una sola X visible).

## Mecago móvil + ubicación visible (2026-12-28)

- Layout móvil: `.buscador-direccion`, `.mapa-contenedor` y `.niveles-info`
  con `width:min(720px,100% - 32px)`; input `min-width:0` y botón `flex:none`
  para que la fila de búsqueda no desborde (390/360/320 sin overflow).
- Con GPS permitido, el buscador muestra `#ubicacion-actual`
  ("Estás en: <lugar por Nominatim reverse> · lat, lon") y el mapa marca al
  usuario con un icono de persona (divIcon `.marcador-persona` con pulso),
  también usado como origen en el modal de ruta.

## Botón de mecago dentro de la app (2026-12-28)

- `TabBar.jsx`: el botón `.mecago-tab` ya no muestra el texto "Mecago";
  ahora es solo el icono azul de baño (SVG cuadrado azul #1e88e5 con figuras
  de hombre/mujer en blanco), con `aria-label`/`title` "Baño cercano — MeCago".
- `src/index.css`: `.mecago-tab` pasa a botón de icono 42×42 sin fondo
  (icono 28×28), en vez de píldora naranja con texto.
