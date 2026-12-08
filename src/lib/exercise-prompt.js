// Buscador de ejercicios en texto plano.
//
// Devuelve la ficha de un ejercicio del catálogo (nombre, músculos, equipo y
// las URLs de la imagen y del GIF animado) como texto plano, listo para
// pegarse en el prompt de otro proceso. No hay JSON ni markdown: la salida
// es el prompt.
//
// El módulo no depende del i18n de la app: los rótulos en español salen de
// EXERCISE_LABELS —la misma fuente de verdad que ve la persona en pantalla—
// y el catálogo sale del núcleo sin UI (exercise-catalog.js), así que este
// archivo se puede cargar también fuera de Vite (Node, scripts, otro proceso).
import { EXDB, allExercises, gifSrc, imgSrc } from './exercise-catalog.js'
import { searchExercises } from './exercise-search.js'
import { EXERCISE_LABELS } from './exercises-vocab.es.js'

// El rótulo en español de un valor del catálogo (grupo, músculo, equipo).
// Si el catálogo guardara un valor que el vocabulario no conoce, se muestra
// tal cual: el texto nunca queda con un hueco.
const label = value => EXERCISE_LABELS[value] || value

// Plegar acentos y mayúsculas para comparar: "elevacion" y "elevación" son
// la misma palabra, y el nombre es lo que la persona escribe.
const fold = value => String(value || '')
  .toLowerCase()
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')

// Las palabras de un campo del catálogo ("Press de banca con barra" →
// ["press", "de", "banca", "con", "barra"]).
const tokens = value => fold(value).split(/[^\p{L}\p{N}]+/u).filter(Boolean)

// Una palabra cuenta cuando aparece COMPLETA en el campo. El buscador de la
// web busca por subcadena (y está bien allí: la biblioteca enseña resultados
// mientras se escribe), pero en un prompt una búsqueda sin sentido tiene que
// salir con "no se encontró", y con subcadena "no" está dentro de "Buenos
// días" y "ejercicio" dentro de "autoejercicio": 60 y 3 falsos positivos.
const hasWord = (value, word) => {
  const token = tokens(word)[0]
  return !!token && tokens(value).includes(token)
}

/**
 * Los ejercicios del catálogo que coinciden con la consulta.
 *
 * Semántica "alguna" (la que pidió el dueño): la consulta se parte en palabras
 * y el ejercicio entra si coincide con ALGUNA de ellas. Cada palabra se busca
 * con el buscador de la web (`searchExercises`), con `accents: 'ignore'` para
 * que "elevacion" encuentre "elevación"; la palabra tiene que aparecer
 * COMPLETA en el nombre, en el músculo, en el equipo o en la descripción.
 *
 * Orden: primero los que coinciden por el NOMBRE, después el resto; dentro
 * del mismo nivel, el que coincide con más palabras y, a igualdad, el orden
 * del catálogo.
 *
 * @param {string} query  palabras de búsqueda (vacía → lista vacía)
 * @param {{ state?: object, limit?: number }} options
 * @returns {Array<object>} ejercicios del catálogo
 */
export function findExercises(query, { state = {}, limit = 5 } = {}) {
  const words = String(query || '').toLowerCase().trim().split(/\s+/).filter(Boolean)
  if (!words.length) return []

  // El orden del catálogo manda dentro de cada nivel de acierto.
  const pool = allExercises(state)
  const order = new Map(pool.map((ex, index) => [ex.id, index]))
  const found = new Map()

  for (const word of words) {
    // Se reutiliza el buscador de la web: mismas reglas, mismos campos y
    // con `accents: 'ignore'` para que "elevacion" encuentre "elevación".
    const hits = searchExercises(state, word, { accents: 'ignore' })
    for (const ex of hits) {
      const byName = hasWord(ex.n, word)
      if (!byName && !hasWord(ex.tg, word) && !hasWord(ex.eq, word) && !hasWord(ex.desc, word)) continue
      const previous = found.get(ex.id)
      if (!previous) found.set(ex.id, { ex, byName, hits: 1 })
      else {
        previous.hits += 1
        previous.byName = previous.byName || byName
      }
    }
  }

  return [...found.values()]
    .sort((a, b) =>
      // Primero los que coinciden por el nombre; después, el resto.
      (Number(b.byName) - Number(a.byName)) ||
      // Dentro del nivel, el que coincide con más palabras de la consulta.
      (b.hits - a.hits) ||
      // Y a igualdad, el orden del catálogo.
      (order.get(a.ex.id) - order.get(b.ex.id))
    )
    .slice(0, limit)
    .map(hit => hit.ex)
}

/**
 * La ficha de un ejercicio con los datos sueltos.
 *
 * Es la MISMA información que imprime el texto plano, pero en campos: el texto
 * es para pegar en un prompt y los campos son para otro proceso que lee la
 * respuesta en JSON. Los rótulos salen traducidos (EXERCISE_LABELS) y los
 * pasos del pack en español cuando lo hay.
 *
 * @param {object} ex ejercicio del catálogo
 * @param {{ instructions?: object }} options
 * @returns {{ id: string, name: string, bodyPart: string, target: string,
 *            secondaryMuscles: string[], equipment: string, image: string,
 *            gif: string|null, steps: string[] }}
 */
export function exerciseDetails(ex, { instructions } = {}) {
  const steps = (instructions && instructions[ex.id]) || ex.st || []
  return {
    id: ex.id,
    name: ex.n,
    bodyPart: label(ex.bp),
    target: label(ex.tg),
    secondaryMuscles: (ex.sm || []).map(label),
    equipment: label(ex.eq),
    image: imgSrc(ex),
    // Sin animación no se inventa una URL: el campo queda vacío.
    gif: ex.gif ? gifSrc(ex) : null,
    steps,
  }
}

/**
 * La ficha de un ejercicio en texto plano, una línea por dato.
 *
 * `instructions` es un mapa opcional { [id]: [pasos] } (el pack de
 * instrucciones en español): si no viene, o no trae ese ejercicio, se usan los
 * pasos del catálogo, que están en inglés.
 *
 * @param {object} ex ejercicio del catálogo
 * @param {{ instructions?: object }} options
 * @returns {string}
 */
export function exercisePromptBlock(ex, { instructions } = {}) {
  const details = exerciseDetails(ex, { instructions })
  const lines = [
    `EJERCICIO: ${details.name}`,
    `ID: ${details.id}`,
    `GRUPO MUSCULAR: ${details.bodyPart}`,
    `MUSCULO PRINCIPAL: ${details.target}`,
    `MUSCULOS SECUNDARIOS: ${details.secondaryMuscles.join(', ')}`,
    `EQUIPO: ${details.equipment}`,
    `IMAGEN: ${details.image}`,
  ]
  // Sin animación no se inventa una URL: la línea se omite.
  if (details.gif) lines.push(`GIF ANIMADO: ${details.gif}`)
  lines.push('PASOS:')
  details.steps.forEach((step, index) => lines.push(`${index + 1}. ${step}`))
  return lines.join('\n')
}

/**
 * El prompt completo.
 *
 * Sin consulta devuelve UN ejercicio al azar del catálogo; con consulta, los
 * que coinciden (hasta `limit`). Nunca lanza: si no encuentra nada, lo dice
 * en texto plano.
 *
 * @param {string} query palabras de búsqueda (vacía → ejercicio al azar)
 * @param {{ state?: object, limit?: number, instructions?: object }} options
 * @returns {{ text: string, matches: Array<object>, found: boolean }}
 */
export function buildExercisePrompt(query, { state = {}, limit = 5, instructions } = {}) {
  const search = String(query || '').trim()

  if (!search) {
    // El azar sale del catálogo (1.324 ejercicios), no de los ejercicios
    // propios de la persona: el prompt describe el catálogo.
    const ex = EXDB[Math.floor(Math.random() * EXDB.length)]
    return {
      text: ['EJERCICIO AL AZAR', '', exercisePromptBlock(ex, { instructions })].join('\n'),
      matches: [ex],
      found: true,
    }
  }

  const matches = findExercises(search, { state, limit })
  if (!matches.length) {
    return {
      text: [
        `NO SE ENCONTRÓ NINGÚN EJERCICIO PARA: "${search}"`,
        'Prueba con otra palabra (por ejemplo: sentadilla, press o plancha) o revisa el grupo muscular.',
      ].join('\n'),
      matches: [],
      found: false,
    }
  }

  const blocks = matches.map(ex => exercisePromptBlock(ex, { instructions }))
  return {
    text: [`EJERCICIOS ENCONTRADOS (${matches.length}) PARA: "${search}"`, '', blocks.join('\n---\n')].join('\n'),
    matches,
    found: true,
  }
}
