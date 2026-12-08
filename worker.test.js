import { beforeAll, describe, expect, it, vi } from 'vitest'
import worker from './worker.js'
import { CSP_NONCE_META_NAME } from './functions/_middleware.js'
function nonceFromHtml(html) {
  const match = html.match(new RegExp(`<meta name="${CSP_NONCE_META_NAME}" content="([^"]+)">`))
  if (!match) throw new Error('CSP nonce meta not found')
  return match[1]
}

function htmlResponse(body) {
  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'self'",
      'Cache-Control': 'public, max-age=31536000',
    },
  })
}

describe('Cloudflare Worker entry', () => {
  it('forwards the document to ASSETS and stamps the middleware nonce', async () => {
    const upstream = htmlResponse(
      '<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src \'self\'"><title>App</title></head><body>ok</body></html>',
    )
    const assetFetch = vi.fn(() => Promise.resolve(upstream))
    const request = new Request('https://metalgym88.djlabs.cl/wallet', {
      headers: { Accept: 'text/html,application/xhtml+xml' },
    })

    const response = await worker.fetch(request, { ASSETS: { fetch: assetFetch } })
    const body = await response.text()
    const nonce = nonceFromHtml(body)

    expect(assetFetch).toHaveBeenCalledTimes(1)
    expect(response.headers.get('Cache-Control')).toBe('no-store, max-age=0')
    expect(response.headers.get('Content-Security-Policy')).toContain(`'nonce-${nonce}'`)
    expect(body).toContain(`<meta name="${CSP_NONCE_META_NAME}" content="${nonce}">`)
  })

  it('passes a non-HTML asset through without nonce rewriting', async () => {
    const upstream = new Response('{"ok":true}', {
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=60',
        'Content-Security-Policy': "default-src 'self'",
      },
    })
    const assetFetch = vi.fn(() => Promise.resolve(upstream))

    const response = await worker.fetch(new Request('https://metalgym88.djlabs.cl/api/health'), {
      ASSETS: { fetch: assetFetch },
    })

    expect(assetFetch).toHaveBeenCalledTimes(1)
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=60')
    expect(response.headers.get('Content-Security-Policy')).toBe("default-src 'self'")
    expect(await response.json()).toEqual({ ok: true })
  })
})

// The catalogue answers with JSON, by URL and parameters, without the asset
// server: another process asks with a URL and reads the answer.
describe('the exercise catalogue route', () => {
  // The route imports the catalogue lazily, so the first call pays for parsing
  // the 1.324 exercises. The module is warmed once, with room to spare.
  beforeAll(async () => {
    await import('./src/lib/exercise-prompt.js')
    await import('./src/instr/es.js')
  }, 60000)

  it('answers the search word with the exercise info and the animated GIF url', async () => {
    const assetFetch = vi.fn(() => Promise.resolve(htmlResponse('<!doctype html><html></html>')))

    const response = await worker.fetch(
      new Request('https://metalgym88.djlabs.cl/exercises?q=sentadilla&limit=1'),
      { ASSETS: { fetch: assetFetch } }
    )
    const body = await response.json()

    expect(assetFetch).not.toHaveBeenCalled()
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toBe('application/json; charset=utf-8')
    expect(response.headers.get('Cache-Control')).toBe('no-store')

    expect(body.query).toBe('sentadilla')
    expect(body.random).toBe(false)
    expect(body.found).toBe(true)
    expect(body.count).toBe(1)
    expect(body.exercises).toHaveLength(1)

    const [exercise] = body.exercises
    expect(exercise.id).toBeTruthy()
    expect(exercise.name).toBeTruthy()
    expect(exercise.bodyPart).toBeTruthy()
    expect(exercise.target).toBeTruthy()
    expect(exercise.equipment).toBeTruthy()
    expect(exercise.image).toMatch(/^https:\/\/cdn\.jsdelivr\.net\/.+\.jpg$/)
    expect(exercise.gif).toMatch(/^https:\/\/cdn\.jsdelivr\.net\/.+\/videos\/.+\.gif$/)
    expect(exercise.steps.length).toBeGreaterThan(0)

    // The same answer as plain text, to paste into another prompt.
    expect(body.prompt).toContain('EJERCICIO:')
    expect(body.prompt).toContain('GIF ANIMADO: https://cdn.jsdelivr.net/')
    expect(body.prompt.toLowerCase()).toContain('sentadilla')
  }, 20000)

  it('answers with one random exercise when no word is asked for', async () => {
    const assetFetch = vi.fn(() => Promise.resolve(htmlResponse('<!doctype html><html></html>')))

    const response = await worker.fetch(new Request('https://metalgym88.djlabs.cl/exercises'), {
      ASSETS: { fetch: assetFetch },
    })
    const body = await response.json()

    expect(assetFetch).not.toHaveBeenCalled()
    expect(body.query).toBe('')
    expect(body.random).toBe(true)
    expect(body.found).toBe(true)
    expect(body.count).toBe(1)
    expect(body.exercises).toHaveLength(1)
    expect(body.exercises[0].gif).toMatch(/^https:\/\/cdn\.jsdelivr\.net\//)
    expect(body.prompt).toContain('EJERCICIO AL AZAR')
  }, 20000)

  it('says so in the prompt when nothing matches', async () => {
    const assetFetch = vi.fn(() => Promise.resolve(htmlResponse('<!doctype html><html></html>')))

    const response = await worker.fetch(
      new Request('https://metalgym88.djlabs.cl/exercises?q=zzzqqqxxx'),
      { ASSETS: { fetch: assetFetch } }
    )
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body.found).toBe(false)
    expect(body.count).toBe(0)
    expect(body.exercises).toEqual([])
    expect(body.prompt).toContain('NO SE ENCONTRÓ NINGÚN EJERCICIO')
  }, 20000)
})
