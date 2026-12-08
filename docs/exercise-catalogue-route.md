# El catálogo de ejercicios por URL — implementación

> `GET https://metalgym88.djlabs.cl/exercises?q=sentadilla&limit=1` devuelve la
> ficha de los ejercicios del catálogo (1.324) en JSON: los datos de cada
> ejercicio y las URLs de su imagen y de su **GIF animado**. Sin `q`, devuelve
> uno al azar.
>
> La ruta vive en `functions/_middleware.js`, se publica con el Worker
> (`metalgym88-djlabs-cl`) y está en producción.

## Ruta rápida

| Consulta | Resultado |
| --- | --- |
| `GET /exercises?q=sentadilla` | hasta **5** ejercicios que coinciden (el default) |
| `GET /exercises?q=sentadilla&limit=1` | 1 ejercicio |
| `GET /exercises?q=press&limit=999` | hasta **50** (el tope) |
| `GET /exercises` | **1** ejercicio al azar (`random: true`) |
| `GET /exercises?q=zzzqqq` | `found: false`, `exercises: []` |

```bash
curl 'https://metalgym88.djlabs.cl/exercises?q=sentadilla&limit=1'
```

Respuesta `200`, `Content-Type: application/json; charset=utf-8`:

```json
{
  "query": "sentadilla",
  "random": false,
  "found": true,
  "count": 1,
  "exercises": [
    {
      "id": "0987",
      "name": "Sentadilla split unilateral a una pierna con banda elástica",
      "bodyPart": "piernas",
      "target": "cuádriceps",
      "secondaryMuscles": ["glúteos", "isquiotibiales"],
      "equipment": "banda",
      "image": "https://cdn.jsdelivr.net/.../images/0987-arsYEd3.jpg",
      "gif": "https://cdn.jsdelivr.net/.../videos/0987-arsYEd3.gif",
      "steps": ["Ponte de pie con los pies separados a la altura de las caderas…"]
    }
  ],
  "prompt": "EJERCICIOS ENCONTRADOS (1) PARA: \"sentadilla\"\n\nEJERCICIO: …"
}
```

## El recorrido de una petición

1. **El Worker recibe la petición** (`worker.js:15`) y la entrega al middleware:
   `onRequest({ request, next })`. El Worker no sabe nada del catálogo.
2. **El middleware corta la ruta** (`functions/_middleware.js`, `onRequest`): si
   `url.pathname === EXERCISE_PROMPT_PATH` (`/exercises`) y el método es
   `GET`/`HEAD`, responde él y **no** sigue al servidor de assets. Cualquier
   otra ruta sigue su camino normal (el nonce de CSP).
   - Esto es lo que hace que la ruta funcione: con
     `not_found_handling: "single-page-application"`, si el middleware no
     intercepta, `/exercises` devolvería el HTML de la app.
3. **Se leen los parámetros** (`exercisePromptResponse`): `q` (la búsqueda) y
   `limit` (cuántos ejercicios).
4. **Se importa el catálogo de forma perezosa**: `await import(...)` de
   `src/lib/exercise-prompt.js` y del pack de pasos `src/instr/es.js`. Una
   visita normal a la web no paga ese costo.
5. **Se busca** (`buildExercisePrompt`): devuelve `{ text, matches, found }`.
6. **Se arma la respuesta**: cada exercise match se pasa por
   `exerciseDetails` (los campos) y el `text` viaja como `prompt`. Mismo
   origen para el texto y para el JSON: no pueden separarse.
7. **Se responde** `200` con `application/json; charset=utf-8`,
   `Access-Control-Allow-Origin: *` y `Cache-Control: no-store` (la respuesta
   al azar nunca se cachea).

## Las piezas

| Archivo | Qué hace |
| --- | --- |
| `functions/_middleware.js` | La ruta `GET /exercises`: parámetros, import perezoso, respuesta JSON. También el nonce de CSP del resto del sitio. |
| `src/lib/exercise-prompt.js` | `findExercises` (la búsqueda), `exerciseDetails` (la ficha en campos), `exercisePromptBlock` (la ficha en texto), `buildExercisePrompt` (el prompt completo). |
| `src/lib/exercise-catalog.js` | El núcleo del catálogo sin UI: `EXDB` (1.324), `allExercises`, `imgSrc`, `gifSrc`, las bases de media. |
| `src/lib/exercise-search.js` | `searchExercises`: el buscador que ya usa la biblioteca y el coach. |
| `src/lib/exercises-vocab.es.js` | `EXERCISE_LABELS`: el español de grupos, músculos y equipos (la misma fuente que ve la persona en pantalla). |
| `src/instr/es.js` | El pack de pasos en español (1.324 ejercicios). |
| `worker.js` | El entry del Worker: pasa todo al middleware. |

## La búsqueda

La ruta **no escribe otro buscador**: reutiliza `searchExercises`, el de la web.

1. La consulta se parte en palabras y se busca **una por una** con
   `searchExercises(state, word, { accents: 'ignore' })`. El buscador de la web
   compara por **subcadena**, sin distinguir mayúsculas, sobre el nombre, el
   músculo principal, el equipo y la descripción. `accents: 'ignore'` pliega
   los acentos, así que "elevacion" encuentra "elevación".
2. Cada resultado se **vuelve a filtrar** con coincidencia de **token
   completo**: la palabra tiene que aparecer entera en el nombre, el músculo,
   el equipo o la descripción. Sin este filtro, "no" entra en "Buenos días"
   (60 falsos positivos) y "ejercicio" en "autoejercicio".
3. Semántica **"alguna"**: entra el ejercicio si coincide con **alguna** de las
   palabras de la consulta.
4. Orden: primero los que coinciden por el **nombre**, después el resto; dentro
   del mismo nivel, el que coincide con **más palabras** y, a igualdad, el
   **orden del catálogo**.

## El contrato JSON

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `query` | string | la palabra consultada (`""` si no hubo) |
| `random` | boolean | `true` cuando no hubo palabra y el resultado es al azar |
| `found` | boolean | si hubo coincidencia |
| `count` | number | cuántos ejercicios trae `exercises` |
| `exercises` | array | la ficha de cada ejercicio |
| `prompt` | string | la misma respuesta en **texto plano**, lista para pegar en otro prompt |

Cada ejercicio de `exercises`:

| Campo | Qué es |
| --- | --- |
| `id` | id en el catálogo (`"0987"`) |
| `name` | nombre en español |
| `bodyPart` | grupo muscular (español) |
| `target` | músculo principal (español) |
| `secondaryMuscles` | músculos secundarios (español) |
| `equipment` | equipo (español) |
| `image` | URL de la imagen (`.jpg`) |
| `gif` | URL del **GIF animado** (`.gif`), o `null` si ese ejercicio no tiene |
| `steps` | los pasos (en español si el pack está; si no, los del catálogo, en inglés) |

| Método / caso | Respuesta |
| --- | --- |
| `GET`/`HEAD` | `200` con el JSON |
| `POST`, `PUT`, … | `405` con `Allow: GET` |

## Decisiones y por qué

| Decisión | Por qué |
| --- | --- |
| La ruta vive en el **middleware** | Es el único punto que corre en los **dos despliegues** (Pages y Worker) y puede responder antes del servidor de assets. |
| Intercepta **antes** del fallback de la SPA | Si no, `/exercises` devolvería el HTML de la app en vez del JSON. |
| El catálogo se importa **de forma perezosa** | Una visita normal (la app, un asset) no carga 1,6 MB de catálogo. El bundle del Worker queda en **219 KiB gzip**. |
| JSON **y** `prompt` en texto plano dentro | El dueño pidió la respuesta en JSON; el destino sigue siendo pegar el prompt en otro proceso. |
| La ficha en campos y en texto salen de **la misma función** (`exerciseDetails`) | Si vivieran separadas, el JSON y el texto empezarían a discrepar. |
| **Sin API PHP, sin servidor** | El dato ya está en el repo; un backend sería complejidad sin propósito. |
| El **núcleo del catálogo** separado de la UI | `src/lib/i18n.js` usa `import.meta.glob` (una API que sólo existe en Vite). El núcleo corre en la web, en Node y en el Worker. |
| Tope de **5** por defecto y **50** máximo | 50 ejercicios son ~100 KB de JSON; el catálogo entero serían ~1,3 MB. Lo pidió mantener el dueño. |

## Para cambiar algo

| Quiero… | Toco… |
| --- | --- |
| cambiar la ruta | `EXERCISE_PROMPT_PATH` en `functions/_middleware.js` |
| cambiar el default o el tope de resultados | `EXERCISE_PROMPT_DEFAULT_LIMIT` / `EXERCISE_PROMPT_MAX_LIMIT` |
| cambiar la semántica de la búsqueda | `findExercises` en `src/lib/exercise-prompt.js` |
| cambiar los rótulos (grupo, músculo, equipo) | `EXERCISE_LABELS` en `src/lib/exercises-vocab.es.js` — el mismo diccionario que ve la app |
| cambiar los pasos en español | `src/instr/es.js` |
| apuntar la media a otro CDN | `VITE_IMG_BASE`/`VITE_GIF_BASE` (web) o `IMG_BASE`/`GIF_BASE` (Node) |

## Cómo verificarlo

```bash
# contrato de la ruta y del módulo
npx vitest run worker.test.js src/lib/exercise-prompt.test.js

# suite completa y bundle
npm test
npm run build

# runtime real de Cloudflare, en local
npx wrangler dev --local --port 8788
curl -s 'http://127.0.0.1:8788/exercises?q=sentadilla&limit=1' | jq '.exercises[0].gif'

# en vivo
curl -s 'https://metalgym88.djlabs.cl/exercises?q=sentadilla&limit=1' \
  | jq '{found, count, gif: .exercises[0].gif}'
```

Checklist de aceptación:

- [ ] La respuesta trae `content-type: application/json; charset=utf-8`.
- [ ] `exercises[].image` y `exercises[].gif` apuntan al CDN del dataset.
- [ ] `prompt` trae la misma ficha en texto plano.
- [ ] Sin `q`: `random: true` y `count: 1`.
- [ ] Con `q` y sin coincidencia: `found: false` y `exercises: []`.
- [ ] `POST /exercises` → `405`.
- [ ] La web sigue sirviendo HTML en `/` y en el fallback de la SPA.

## Publicar

```bash
npm run build                      # dist/ es lo que sube el Worker
node_modules/.bin/wrangler deploy  # worker metalgym88-djlabs-cl
curl -s -o /dev/null -w '%{http_code}\n' 'https://metalgym88.djlabs.cl/exercises?q=press'
```

El deploy sube **las dos** cosas: el bundle de `dist/` y el script del Worker.
Sin `npm run build` primero, se publica el `dist/` viejo.

## Trampas conocidas

1. **El `main` local puede estar atrasado respecto de `origin/main`.** Antes de
   desplegar, compará contra `origin/main`: desplegar desde un `main` viejo
   revierte trabajo que ya estaba publicado.
2. **Los tests de la ruta necesitan un timeout holgado** (20 s): el primer
   import parsea el catálogo entero (1.324 ejercicios).
3. **La búsqueda compara contra los campos del dataset en inglés**
   (`bp`, `tg`, `eq`). "abdomen" no encuentra nada (el dataset dice "abs");
   "sentadilla", "plancha", "press" y "elevacion" sí, porque van por el
   nombre, que ya está en español.
4. **El middleware no siempre recibe `request`.** `functions/_middleware.test.js`
   llama `onRequest` sin contexto de petición; la ruta no puede asumir que
   existe.
5. **El CDN del dataset está fijado a un commit** (`7455efae…`, en
   `DATASET_CDN`). Cambiar de dataset es cambiar esa constante.
6. **El `prompt` duplica la información** de `exercises`: por eso la respuesta
   pesa el doble de lo que ves en los campos.
