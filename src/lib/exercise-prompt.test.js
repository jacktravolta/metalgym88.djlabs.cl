import { describe, it, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { buildExercisePrompt, exercisePromptBlock, findExercises } from './exercise-prompt.js'
import { EXDB, gifSrc, imgSrc } from './exercise-catalog.js'
import { EXERCISE_LABELS } from './exercises-vocab.es.js'

const state = { customEx: [] }
const CLI = fileURLToPath(new URL('../../scripts/exercise-prompt.mjs', import.meta.url))

describe('findExercises', () => {
  it('devuelve ejercicios del catálogo con una palabra', () => {
    const matches = findExercises('sentadilla', { state })
    expect(matches.length).toBeGreaterThan(0)
    expect(matches.every(ex => EXDB.some(catalogue => catalogue.id === ex.id))).toBe(true)
  })

  it('semántica "alguna": con dos palabras entra el que sólo coincide con una', () => {
    const uno = findExercises('sentadilla', { state, limit: Infinity }).map(ex => ex.id)
    const otro = findExercises('press', { state, limit: Infinity }).map(ex => ex.id)
    const ambos = findExercises('sentadilla press', { state, limit: Infinity }).map(ex => ex.id)

    // "Press de banca con barra" (0025) coincide con "press" y no con
    // "sentadilla": con la semántica "alguna" entra igual.
    expect(uno).not.toContain('0025')
    expect(ambos).toContain('0025')
    expect(new Set(ambos)).toEqual(new Set([...uno, ...otro]))
  })

  it('encuentra "elevación" aunque se escriba sin tilde', () => {
    const matches = findExercises('elevacion', { state })
    expect(matches.length).toBeGreaterThan(0)
    expect(matches.some(ex => ex.n.toLowerCase().includes('elevación'))).toBe(true)
  })

  it('respeta el límite de resultados', () => {
    expect(findExercises('sentadilla', { state, limit: 2 })).toHaveLength(2)
  })

  it('una consulta vacía no devuelve nada (el azar es otra función)', () => {
    expect(findExercises('', { state })).toEqual([])
  })
})

describe('exercisePromptBlock', () => {
  it('trae el nombre, los músculos, el equipo y las dos URLs', () => {
    const ex = EXDB.find(catalogue => catalogue.id === '0025')
    const block = exercisePromptBlock(ex)

    expect(block).toContain(`EJERCICIO: ${ex.n}`)
    expect(block).toContain('ID: 0025')
    expect(block).toContain(`IMAGEN: ${imgSrc(ex)}`)
    expect(block).toContain(`GIF ANIMADO: ${gifSrc(ex)}`)
    expect(block).toContain('PASOS:')
  })

  it('usa los rótulos en español del vocabulario de la app', () => {
    const ex = EXDB.find(catalogue => catalogue.id === '0025')
    const block = exercisePromptBlock(ex)

    expect(block).toContain(`GRUPO MUSCULAR: ${EXERCISE_LABELS.chest}`)
    expect(block).toContain(`MUSCULO PRINCIPAL: ${EXERCISE_LABELS.pectorals}`)
    expect(block).toContain(`EQUIPO: ${EXERCISE_LABELS.barbell}`)
    // Los valores en inglés del catálogo no se escapan al texto.
    expect(block).not.toContain('GRUPO MUSCULAR: chest')
    expect(block).not.toContain('EQUIPO: barbell')
  })

  it('traduce también los músculos secundarios', () => {
    const ex = EXDB.find(catalogue => (catalogue.sm || []).includes('triceps'))
    const block = exercisePromptBlock(ex)
    expect(block).toContain(`MUSCULOS SECUNDARIOS: ${EXERCISE_LABELS.triceps}`)
  })

  it('usa el pack de instrucciones cuando viene y, si no, los pasos del catálogo', () => {
    const ex = EXDB[0]
    const traducido = exercisePromptBlock(ex, { instructions: { [ex.id]: ['Primer paso', 'Segundo paso'] } })
    expect(traducido).toContain('PASOS:\n1. Primer paso\n2. Segundo paso')

    const original = exercisePromptBlock(ex)
    expect(original).toContain(`1. ${ex.st[0]}`)
  })

  it('omite la línea del GIF cuando el ejercicio no tiene animación', () => {
    const ex = { ...EXDB[0], gif: '' }
    expect(exercisePromptBlock(ex)).not.toContain('GIF ANIMADO:')
  })
})

describe('buildExercisePrompt', () => {
  it('sin consulta devuelve un ejercicio al azar y sólo su bloque', () => {
    const { text, matches, found } = buildExercisePrompt('')

    expect(found).toBe(true)
    expect(matches).toHaveLength(1)
    expect(text.startsWith('EJERCICIO AL AZAR')).toBe(true)
    expect(text).toContain(exercisePromptBlock(matches[0]))
    expect(text.match(/^EJERCICIO: /gm)).toHaveLength(1)
  })

  it('con consulta devuelve los ejercicios que coinciden, con su encabezado', () => {
    const { text, matches, found } = buildExercisePrompt('sentadilla', { limit: 3 })

    expect(found).toBe(true)
    expect(matches).toHaveLength(3)
    expect(text.startsWith('EJERCICIOS ENCONTRADOS (3) PARA: "sentadilla"')).toBe(true)
    expect(text).toContain(imgSrc(matches[0]))
    expect(text).toContain(gifSrc(matches[0]))
    // Los bloques van separados por una línea de guiones.
    expect(text.split('\n---\n')).toHaveLength(3)
  })

  it('sin coincidencias lo dice en texto plano, sin excepción', () => {
    const { text, matches, found } = buildExercisePrompt('no existe este ejercicio')

    expect(found).toBe(false)
    expect(matches).toEqual([])
    expect(text).toContain('NO SE ENCONTRÓ NINGÚN EJERCICIO PARA: "no existe este ejercicio"')
    expect(text.split('\n').length).toBeGreaterThan(1)
  })
})

// La CLI es el entregable que se usa fuera del navegador: tiene que correr en
// Node pelado (sin Vite, sin import.meta.glob) y escribir sólo el prompt.
describe('la CLI en Node', () => {
  const run = (...args) => execFileSync(process.execPath, [CLI, ...args], { encoding: 'utf8' })

  it('imprime el prompt de la búsqueda y sale con código 0', () => {
    const out = run('sentadilla')
    expect(out).toContain('EJERCICIOS ENCONTRADOS')
    expect(out).toMatch(/^GIF ANIMADO: https?:\/\//m)
    expect(out).toMatch(/^IMAGEN: https?:\/\//m)
  })

  it('sin argumentos imprime un ejercicio al azar', () => {
    const out = run()
    expect(out).toContain('EJERCICIO AL AZAR')
    expect(out.match(/^EJERCICIO: /gm)).toHaveLength(1)
  })

  it('una palabra que no existe se avisa en texto plano', () => {
    const out = run('no existe este ejercicio')
    expect(out).toContain('NO SE ENCONTRÓ NINGÚN EJERCICIO PARA: "no existe este ejercicio"')
  })
})
