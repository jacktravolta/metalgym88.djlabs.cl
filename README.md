# metalgym88

Gym workout tracker — product of the [djlabs platform](https://api.djlabs.cl).

metalgym88 is an [AGPL-3.0](LICENSE) fork of the open source
[openGym](https://github.com/DuarteSantos8/openGym) frontend (by DuarteSantos8), adapted as a
platform product with unified djlabs accounts, platform credits and payments, and an AI
assistant over the user's own workout data. See [NOTICE.md](NOTICE.md).

## Stack

- React 19 + Vite 8, Zustand 5 state management, react-router (HashRouter)
- vitest test suites (port of the openGym domain tests)
- Offline-first: full app functionality without a connection (localStorage as client source
  of truth); the AI assistant requires connectivity and consumes platform credits

## Platform integration

The app talks to the platform API (`api.djlabs.cl`):

- **Auth** — `POST /auth/magic-link`, `POST /auth/register`, `POST /auth/login`,
  `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me?heart=metalgym88`
  (JWT httpOnly cookies, credentials included; heart-scoped)
- **Gym data sync** — `GET` / `PUT /opengym/data` (per-user JSON document store;
  offline-first, debounced push, `_ts` last-write-wins)
- **Wallet & credits** — `GET /credits/balance`, `GET /credits/movements`,
  `GET /payments/limits`, `POST /payments/orders` (`Idempotency-Key` header, Flow redirect)
- **AI assistant** — `POST /opengym/ai` (credit-metered per operation; reads the user's
  stored gym data server-side)

## Development

```bash
npm install
npm run dev      # local dev server
npm test         # vitest suites
npm run build    # production bundle (dist/)
```

## Buscador de ejercicios (para prompts)

Devuelve la ficha de un ejercicio del catálogo (1.324) con la URL de la imagen
y la del GIF animado. Es la salida para pegarla en el prompt de otro proceso:
no hay API ni servidor, el catálogo ya está en el repo.

### Por URL

El catálogo responde por URL, en JSON, con los mismos parámetros que usa la
biblioteca (`?q=`):

```bash
curl https://metalgym88.djlabs.cl/exercises?q=sentadilla&limit=1
curl https://metalgym88.djlabs.cl/exercises          # un ejercicio al azar
```

| Parámetro | Qué hace |
|-----------|----------|
| `q` | Palabra o palabras de búsqueda (la misma búsqueda de la biblioteca). Sin `q`: un ejercicio al azar. |
| `limit` | Cuántos ejercicios salen como máximo (1 a 50; por defecto 5). |

La respuesta es `application/json`:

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
      "steps": ["Ponte de pie con los pies separados…"]
    }
  ],
  "prompt": "EJERCICIOS ENCONTRADOS (1) PARA: \"sentadilla\"\n\nEJERCICIO: …"
}
```

`exercises` trae los datos sueltos y `prompt` trae la misma respuesta en texto
plano, lista para pegarse en otro prompt. La ruta vive en
`functions/_middleware.js`, así que funciona igual en el despliegue de Pages y
en el Worker.

### CLI

```bash
node scripts/exercise-prompt.mjs sentadilla            # busca por palabra
node scripts/exercise-prompt.mjs                       # un ejercicio al azar
node scripts/exercise-prompt.mjs --limit 3 sentadilla # como máximo 3
```

En stdout sale sólo el prompt (los avisos, en stderr). Sin palabra devuelve un
ejercicio al azar; una palabra que no existe devuelve un aviso en texto plano,
sin error.

### Desde código

```js
import { findExercises, exercisePromptBlock, buildExercisePrompt } from './src/lib/exercise-prompt.js'

const { text, matches, found } = buildExercisePrompt('sentadilla', { limit: 5 })
```

| Función | Qué devuelve |
|---------|--------------|
| `findExercises(query, { state, limit })` | Los ejercicios que coinciden. Una palabra basta (semántica "alguna") y los acentos se pueden omitir: "elevacion" encuentra "elevación". |
| `exercisePromptBlock(ex, { instructions })` | La ficha de un ejercicio: nombre, músculos, equipo, imagen, GIF y pasos numerados. |
| `buildExercisePrompt(query, { state, limit, instructions })` | El prompt completo (`text`), los ejercicios (`matches`) y si hubo resultados (`found`). |

Los pasos salen en español si se le pasa el pack de instrucciones
(`src/instr/es.js`); si no, en inglés.

## License

GNU AGPL-3.0-or-later — see [LICENSE](LICENSE) and [NOTICE.md](NOTICE.md).
