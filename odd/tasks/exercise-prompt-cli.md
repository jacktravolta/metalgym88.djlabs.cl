# Feature — Un buscador de ejercicios que responde en texto plano (para prompts)

## Objective

Que exista UN módulo JS reutilizable que, dada una palabra (o palabras) de
búsqueda, devuelva la información del ejercicio del catálogo que coincide
—**incluida la URL del GIF animado y la de la imagen**— en **texto plano**, y
que, sin palabra alguna, devuelva **un ejercicio al azar**.

El texto que produce es un **prompt**: lo usa otro proceso, no la pantalla.

## Problem

El catálogo tiene 1.324 ejercicios con foto y animación, y el buscador de la
web (`src/lib/exercise-search.js`) ya los encuentra. Pero ese buscador está
atado a la app: vive dentro del bundle de Vite y sus datos pasan por
`src/lib/i18n.js`, que usa `import.meta.glob` — una API que **sólo existe en
Vite**. Fuera del navegador (Node, un script, otro proceso) el módulo no
carga.

Y aunque cargara, el buscador solo filtra: no arma un bloque de texto con la
info del ejercicio, no expone la URL del GIF animado y no sabe dar un
ejercicio al azar.

## Why

El dueño lo pidió así (2026-12-08), en dos pasos: primero "una api donde yo
pueda preguntar por un ejercicio... traeme la info del ejercicio + las url de
los gif animados, si no te paso parametro de busqueda me devuelves uno
random"; después, "no crees api, crea si es necesario un JS para eso... todo en
texto plano... se usará como prompt para otro proceso".

O sea: **el mismo buscador de la web, reutilizado**, pero con salida de texto
plano lista para pegarse en otro proceso.

## Decision (owner)

- **Sin API, sin PHP, sin servidor.** El desarrollo no se complica con un
  backend: el dato ya está en el repo.
- **Salida en texto plano.** Es lo que se pegará en el prompt del otro
  proceso; JSON sería ruido.
- **Se reutiliza el buscador actual** (`searchExercises`), no se escribe otro
  matcher.

Consecuencia: el módulo tiene que poder correr **fuera de Vite**. De ahí sale
el único refactor de la feature (abajo).

## How the pieces fit today (verificado en el código)

- `src/lib/exercise-search.js` → `searchExercises(state, query, { bp, limit, accents })`:
  filtra `allExercises(state)` por grupo muscular + subcadena (sin distinguir
  mayúsculas) sobre nombre, músculo principal, equipo y descripción. Con
  `accents: 'ignore'` pliega acentos (NFD) y compara sin tildes.
- `src/lib/exercises.js` → el catálogo indexado: `EXDB` (1.324, con el nombre ya
  traducido al español), `EXIDX`, `BODYPARTS`, `exName`, `equipmentOf`,
  `registerCustom`, `allExercises`, `imgSrc`, `gifSrc`, `isCardio`,
  `isBodyweightEq`, `exOr`.
- `src/lib/exercises.js:3` importa `t` de `./i18n.js`, y `src/lib/i18n.js:20-21`
  usa `import.meta.glob` → **rompe en Node**. Ese es el único bloqueo real.
- `src/lib/exercises.js:46-47` arma las URLs con `import.meta.env.VITE_IMG_BASE`
  / `VITE_GIF_BASE`, con default al dataset de jsDelivr **fijado a un commit**
  (`7455efae…`): `/images/*.jpg` y `/videos/*.gif`. Verificado: la URL responde
  200 (6 KB el JPG, 92 KB el GIF).
- Los pasos de cada ejercicio vienen en `ex.st` (inglés, 7.710 pasos en total)
  y hay packs traducidos en `src/instr/<idioma>.js` (el de español cubre los
  1.324). `src/lib/i18n.js:43` (`instrFor`) elige el pack del idioma activo y
  cae al inglés si no hay.
- `src/lib/exercises-vocab.es.js` → `EXERCISE_LABELS`: el español de los
  grupos, músculos y equipos. `src/locales/es.js:333` lo reparte en el pack
  de la UI, o sea que **es la misma fuente de verdad** que ve la persona.
- `src/lib/exercises-names.es.js` → `translateExerciseName`: traduce el nombre
  (1.323 de 1.324 quedan traducidos) sin i18n → corre en Node.

## Design

1. **Separar el núcleo del catálogo de la UI** (`src/lib/exercise-catalog.js`,
   nuevo): todo lo que no necesita i18n —EXDB, EXIDX, BODYPARTS, `exName`,
   `equipmentOf`, `registerCustom`, `allExercises`, `imgSrc`, `gifSrc`,
   `isCardio`, `isBodyweightEq`— y las bases de media leídas de forma que
   funcionen en Vite **y** en Node (`import.meta.env` si existe; si no,
   `process.env`; si no, el CDN fijado). `src/lib/exercises.js` queda como
   fachada: reexporta el núcleo y conserva `exOr` (lo único que usa `t()`).
   **Ningún import existente cambia de nombre**: la app sigue igual.
2. **El buscador apunta al núcleo** (`src/lib/exercise-search.js`): mismo
   comportamiento, pero ya se puede importar fuera de Vite.
3. **El módulo del prompt** (`src/lib/exercise-prompt.js`, nuevo):
   - `findExercises(query, { state, limit })`: parte la consulta en palabras y
     aplica la **semántica "alguna"** que pidió el dueño (si **alguna** de las
     palabras está, el ejercicio entra), reutilizando `searchExercises` por
     palabra con `accents: 'ignore'` (así "elevacion" encuentra "elevación").
     Ordena por acierto de nombre primero y, dentro del mismo nivel, por el
     orden del catálogo.
   - `exercisePromptBlock(ex, { instructions })`: el bloque de texto plano con
     EJERCICIO, ID, GRUPO MUSCULAR, MÚSCULO PRINCIPAL, MÚSCULOS SECUNDARIOS,
     EQUIPO, IMAGEN, **GIF ANIMADO** y PASOS.
   - `buildExercisePrompt(query, { state, limit, instructions })`: sin consulta
     devuelve **un ejercicio al azar**; con consulta, los que coinciden.
4. **La CLI** (`scripts/exercise-prompt.mjs`, nueva): `node
   scripts/exercise-prompt.mjs "sentadilla"` imprime el texto plano en stdout;
   sin argumentos, un ejercicio al azar. Carga el pack de instrucciones en
   español dinámicamente, así los pasos salen traducidos.

## Scope

In scope:

- El núcleo del catálogo, la fachada y el buscador (refactor mínimo, sin
  cambios de comportamiento).
- El módulo de prompt y su CLI.
- Tests del módulo y del refactor.
- La sección del README que explica cómo usarlo.

Out of scope:

- La API PHP (descartada por el dueño: "no crees api").
- Cambiar el buscador de la web, sus reglas o su orden.
- Un endpoint, un servicio, un servidor, una base de datos.
- Meter el módulo al bundle de la web (es para otro proceso; la app no lo
  importa).
- Traducir al catálogo los 10 idiomas de la UI (el prompt va en español).

## Constraints

- Sin dependencias nuevas.
- Las URLs de media no se hardcodean a un CDN distinto: se respeta
  `VITE_IMG_BASE` / `VITE_GIF_BASE` y, en Node, `IMG_BASE` / `GIF_BASE`.
- El texto plano es el entregable: nada de JSON, nada de markdown.
- La app no cambia de comportamiento: mismos exports, mismos resultados, mismo
  bundle.

## Acceptance criteria

1. `node scripts/exercise-prompt.mjs sentadilla` imprime bloques de texto
   plano con el nombre, los músculos, el equipo, **la URL del GIF animado** y
   la URL de la imagen.
2. `node scripts/exercise-prompt.mjs` (sin argumentos) imprime **un** ejercicio
   al azar, con el mismo formato.
3. `node scripts/exercise-prompt.mjs "palabra que no existe"` imprime un texto
   claro de "no se encontró", sin romperse.
4. Varias palabras → entra el ejercicio que coincida con **alguna** de ellas.
5. "elevacion" (sin tilde) encuentra "elevación".
6. La suite completa (`npm test`) pasa: el refactor no rompió nada.
7. `npm run build` termina bien: la web sigue compilando con el catálogo
   movido.

## Checks

- `npm test` (vitest run) — suite completa.
- `node scripts/exercise-prompt.mjs sentadilla` — salida real, con URL de GIF.
- `node scripts/exercise-prompt.mjs` — salida aleatoria.
- `npm run build` — el bundle de la web sigue armando.

## Route

- **Delegated direct** (un writer). Trigger: 2+ archivos no triviales
  (núcleo, fachada, buscador, módulo, CLI, tests, README) y la lectura que
  prepara la escritura.
- TDD: **no estricto** (no hay registro `strict_tdd` en el proyecto); los
  tests son parte de la tarea, no una fase RED/GREEN separada.
- Entrega: tres work units, cada uno en verde y con su commit convencional en
  `feat/exercise-prompt-cli`. El estimado inicial (~300 líneas) quedó corto:
  el cambio real son ~528 líneas de código (428 nuevas + 100 modificadas), por
  encima del presupuesto blando de 400 → la estrategia de entrega la decide
  el dueño (ver "Decisiones que el dueño debe tomar").

## Progress

- [x] Requerimiento analizado (este documento)
- [x] Catálogo, buscador, media, i18n e instrucciones mapeados contra el código
- [x] URLs del CDN verificadas (200) y tamaño del catálogo medido
- [x] Núcleo del catálogo separado de la UI — `7bb635c`
- [x] Módulo de prompt (texto plano + GIF + aleatorio) — `ef4b2ab`
- [x] CLI — `ef4b2ab`
- [x] Tests — `ef4b2ab` (16 tests nuevos)
- [x] README
- [x] Work unit committed
- [x] Ruta por URL en el middleware de Pages/Worker, respuesta JSON — `3f92358`
- [x] Publicado: rama pusheada y Worker desplegado — `6140af9`
- [x] Documentación de la implementación — `docs/exercise-catalogue-route.md`

## Verificación (resultados observados)

| Check | Resultado |
| --- | --- |
| `npx vitest run` (estado del refactor solo) | 41 archivos / 577 tests passed |
| `npm test` (estado final) | 42 archivos / 593 tests passed |
| `npm run build` | ✓ built in 2.26s |
| `node scripts/exercise-prompt.mjs sentadilla` | exit 0 · 5 bloques con IMAGEN y GIF ANIMADO |
| `node scripts/exercise-prompt.mjs` | exit 0 · 1 bloque "EJERCICIO AL AZAR" |
| `node scripts/exercise-prompt.mjs "no existe este ejercicio"` | exit 0 · "NO SE ENCONTRÓ NINGÚN EJERCICIO" |
| `node scripts/exercise-prompt.mjs --limit 2 press` | exit 0 · 2 bloques |
| `node scripts/exercise-prompt.mjs elevacion` | encuentra "Elevación de rodilla asistida colgada" |
| El módulo NO entra al bundle web | "EJERCICIOS ENCONTRADOS" / "GIF ANIMADO" no aparecen en `dist/assets/*.js` |
| QA en la web real (Chrome/CDP sobre el build local) | biblioteca pinta "1324 ejercicios con animaciones", 40 miniaturas cargadas del CDN, el buscador filtra (`#/library?q=sentadilla`), la ficha abre con el GIF cargado y 6 pasos en español, 0 errores de consola |

RDD: `off` (decidido globalmente) → sin revisión nativa; la entrega sigue la
política del repo.

## Decisiones de entrega

- **La entrega**: el cambio suma ~528 líneas de código (470 inserciones + 58
  eliminaciones), por encima del presupuesto blando de 400. Las unidades de
  trabajo ya están separadas y en verde: `7bb635c` (núcleo + fachada +
  buscador), `ef4b2ab` (módulo + CLI + tests), `34c8860` (README + doc).
- **Por defecto: PRs encadenados**, que es lo que fija la política del repo
  (400 líneas por PR) sin pedir excepción:
  - PR1 · `7bb635c` — el núcleo del catálogo se puede cargar fuera de Vite
    (129 líneas).
  - PR2 · `ef4b2ab` — el módulo de prompt, la CLI y sus tests (364 líneas).
  - PR3 · `34c8860` — README y este documento (35 líneas).
- La alternativa (un solo PR con `size:exception`) queda a un comando del
  dueño: es su decisión, no del agente.
- Push y apertura de PR siguen siendo del dueño (política del repo); la rama
  `feat/exercise-prompt-cli` queda lista y verificada.

## La ruta por URL (agregada después)

El dueño aclaró que las consultas van por **URL + parámetros** sobre el mismo
JS del buscador, no por CLI de Node. Entonces:

- La ruta vive en `functions/_middleware.js` (`GET /exercises`), que es el
  middleware que usan **los dos despliegues** (Pages y Worker): responde antes
  del servidor de assets, para que el fallback de la SPA no conteste con HTML.
- Mismos parámetros que la biblioteca: `?q=` (lo que ya usa `/#/library?q=`) y
  `?limit=`.
- Respuesta `application/json; charset=utf-8`, `Access-Control-Allow-Origin: *`
  y `Cache-Control: no-store` (la respuesta al azar nunca se cachea).
- El JSON trae `exercises` con los datos sueltos de cada ejercicio (id, nombre,
  grupo, músculo principal y secundarios, equipo, URL de la imagen, URL del GIF
  animado y los pasos) y además `prompt`, que es la misma respuesta en texto
  plano, lista para pegarse en el prompt de otro proceso. La ficha de texto
  plano y la de JSON salen de la misma función (`exerciseDetails`), así que no
  pueden separarse.
- El catálogo se importa **de forma perezosa**: una visita normal (la app, un
  asset) no paga los 1.324 ejercicios.
- URL final: `https://metalgym88.djlabs.cl/exercises?q=sentadilla&limit=1`.
- Verificado en el runtime real de Cloudflare (`wrangler dev --local`): las
  tres consultas (con palabra, al azar y sin coincidencia) responden 200 con el
  texto plano. Bundle del Worker: 1.686 KiB / **219 KiB gzip** (el catálogo y
  el pack de instrucciones entran como chunks separados).
- **Tope de resultados**: sin `limit` salen 5 ejercicios; con `limit`, hasta 50
  (`EXERCISE_PROMPT_MAX_LIMIT`). Sin `q` sale **1** ejercicio al azar y el
  `limit` no cambia eso. El tope existe por tamaño: 50 ejercicios son ~100 KB
  de JSON y el catálogo entero serían ~1,3 MB. El dueño lo dejó así (2026-12-08).

## Publicación (2026-12-08)

- Autorización del dueño: "publica".
- Rama `feat/exercise-prompt-cli` pusheada a origin (base `origin/main@84f8cc3`,
  5 commits: `7bb635c`, `ef4b2ab`, `34c8860`, `e29962e`, `3f92358`).
- Deploy: `node_modules/.bin/wrangler deploy` → worker `metalgym88-djlabs-cl`,
  versión `c1d95bc7-25f4-4a0d-9bf4-02802ce9921c`.
- La rama es `origin/main` + estos commits: el deploy **no** pierde nada que
  estuviera en `origin/main`.

| Check | Resultado |
| --- | --- |
| `GET /exercises?q=sentadilla&limit=1` (vivo) | 200 · `application/json; charset=utf-8` · count 1 · id 0987 · GIF y 6 pasos |
| `GET /exercises` (vivo) | 200 · `random: true` · count 1 |
| `GET /exercises?q=zzzqqq` (vivo) | 200 · `found: false` · count 0 |
| `GET /exercises?q=sentadilla` (vivo) | 200 · count 5 (default) |
| `GET /exercises?q=press&limit=999` (vivo) | 200 · count 50 (tope) |
| `POST /exercises` (vivo) | 405 |
| La web sigue viva | `/` → 200 `text/html`; `/biblioteca` (fallback SPA) → 200 `text/html` |
| Suite completa | `npm test` → 42 archivos / 596 tests passed |
| Build | `npm run build` → ✓ 139 módulos, built in 3.30s |

## Documentación

- `docs/exercise-catalogue-route.md` — cómo funciona la ruta por URL: el
  recorrido de una petición, las piezas, la semántica de la búsqueda, el
  contrato JSON, las decisiones y sus motivos, para qué sirve cada perilla,
  cómo verificarlo, cómo publicarlo y las trampas conocidas.
- `README.md` — la sección "Buscador de ejercicios (para prompts)" tiene la
  forma corta de usarla (URL, CLI y desde código).

## Next step

El PR (o la cadena de PRs) desde `feat/exercise-prompt-cli` sigue siendo del
dueño: la rama está pusheada, verificada y ya desplegada.

