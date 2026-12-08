#!/usr/bin/env node
// CLI del buscador de ejercicios en texto plano.
//
//   node scripts/exercise-prompt.mjs sentadilla          → busca por palabra
//   node scripts/exercise-prompt.mjs                     → un ejercicio al azar
//   node scripts/exercise-prompt.mjs --limit 3 sentadilla → como máximo 3
//
// En stdout sale SOLO el prompt; los avisos, en stderr.
import { buildExercisePrompt } from '../src/lib/exercise-prompt.js'

const args = process.argv.slice(2)
let limit = 5
const words = []

for (let i = 0; i < args.length; i++) {
  const arg = args[i]
  if (arg === '--limit') {
    const value = Number(args[++i])
    if (Number.isFinite(value) && value > 0) limit = Math.trunc(value)
    continue
  }
  if (arg.startsWith('--limit=')) {
    const value = Number(arg.slice('--limit='.length))
    if (Number.isFinite(value) && value > 0) limit = Math.trunc(value)
    continue
  }
  words.push(arg)
}

const query = words.join(' ').trim()

// Los pasos traducidos viven en un pack aparte: si no se puede cargar, el
// ejercicio se imprime igual, con los pasos del catálogo (en inglés).
let instructions = null
try {
  const pack = await import('../src/instr/es.js')
  instructions = pack.default || pack
} catch (error) {
  process.stderr.write(
    `aviso: no se pudo cargar el pack de instrucciones en español (${error.message}); se usan los pasos en inglés\n`
  )
}

try {
  const { text } = buildExercisePrompt(query, { limit, instructions })
  process.stdout.write(text + '\n')
} catch (error) {
  process.stderr.write(`error: no se pudo generar el prompt (${error.message})\n`)
  process.exitCode = 1
}
