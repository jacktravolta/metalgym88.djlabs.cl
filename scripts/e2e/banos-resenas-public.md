# E2E CDP — Baño Cercano por la URL pública (`banos-resenas-public.mjs`)

Script autónomo (sin IA/agente de por medio) que entra a
`https://metalgym88.djlabs.cl/mecago/` con Chrome headless vía CDP y recorre
el flujo completo de reseñas para N lugares distintos del buscador.

## Cómo se ejecuta

```bash
node scripts/e2e/banos-resenas-public.mjs 3      # visita 3 lugares
node scripts/e2e/banos-resenas-public.mjs 100    # corrida de 100
node scripts/e2e/banos-resenas-public.mjs --lugares 2
npm run test:e2e:banos -- 3                      # vía npm
```

**Parámetro**: la cantidad de lugares a visitar (entero entre 2 y
`39 direcciones × 8 = 312`). Default si se omite: `2`.

Variables de entorno opcionales:

| Variable | Default | Uso |
|---|---|---|
| `E2E_URL` | `https://metalgym88.djlabs.cl/mecago/` | URL pública a probar |
| `META_API_URL` | `http://127.0.0.1:8055` | API OpenAI-compatible de meta-api |
| `API_CONFIG` / `API_ROOT` | `../api-independent/config/config.php` | Config viva para apagar/restaurar anti-spam y limpiar |
| `E2E_CLEANUP` | sin definir | `1` = borra las reseñas al terminar (por defecto **quedan**) |

## Qué hace por cada lugar visitado

1. **Busca una dirección**: escribe en `#input-direccion` una dirección del
   pool de Santiago (39 direcciones verificadas dentro del `viewbox` de
   Nominatim), espera las sugerencias y hace clic en la primera. Eso fija la
   ubicación y dispara `buscar()`.
2. **Toma una tarjeta de lugar** de los resultados (principal o alternativa)
   que no se haya reseñado aún en esta corrida (clave OSM `node/…`, `way/…`).
3. **Genera el comentario con meta-api** (`POST /v1/chat/completions`,
   `model: meta-ai`): tono **aleatorio** positivo / neutro / malo, con
   contexto (nombre del lugar + dirección), español de Chile, breve, **sin
   groserías ni emojis**, y solo el texto del comentario. Si meta-api falla,
   usa un comentario local del mismo tono (marcado como `local`).
4. **Elige el voto según el tono**: positivo → ⭐ (estrella); malo → 💩
   (mojón); neutro → ⭐ o 💩 al azar. El plan de tonos se arma de forma
   aleatoria pero garantiza, con 2+ lugares, al menos una estrella y al menos
   un mojón.
5. **Publica la reseña**: abre el formulario de la tarjeta, hace clic en el
   voto, completa nombre, correo y mensaje (el comentario generado), envía y
   espera la confirmación (“¡Gracias! Tu reseña quedó publicada.”).
6. **Abre el mapa de la ruta**: hace clic en “CÓMO LLEGAR →” (o “Ir →”), espera
   que se abra `#modal-ruta` con Leaflet y que la polilínea de ruta tenga
   puntos (`lineaRutaModal.getLatLngs().length ≥ 2`), y cierra el modal.

Al final valida y devuelve un JSON con `pass`:

- se visitaron exactamente N lugares y todos con `key` distinta,
- se usaron ambos votos (⭐ y 💩),
- hubo al menos N respuestas `POST 201` a `/banos/resenas.php`,
- cada resumen de tarjeta muestra `%` y el comentario aparece en la lista,
- cada mapa abrió (`modal: flex`, tamaño de mapa > 0, ruta ≥ 2 puntos),
- 0 excepciones de runtime, 0 errores de consola, 0 fallos.

Código de salida `0` si `pass` es true; `1` si algo falló (queda el detalle).

## Datos que genera

- **Nombre y correo realistas y distintos por vuelta**: nombres/apellidos
  chilenos aleatorios (`Camila Rojas Fuentes`, …) y correos tipo
  `camila.rojas87@gmail.com` en dominios reales (`gmail.com`, `hotmail.com`,
  `outlook.com`, `yahoo.com`, `icloud.com`). No usa `example.com`.
- Cada reseña queda en `banos_resenas` con `heart_id = 'ads'` y dispara el
  aviso por correo configurado en `banos_resenas.notify_email`
  (hoy `juan.espinoza.castro88@gmail.com`) — en una corrida de 100 se envían
  100 avisos.
- **Por defecto las reseñas quedan en la base** (son datos realistas). Con
  `E2E_CLEANUP=1` se borran al final por la lista exacta de correos generados.

## Anti-spam durante la prueba

El script lee `api-independent/config/config.php`, pone
`banos_resenas.anti_spam = false`, corre la prueba y lo **restaura a `true`**
en el `finally` (también si falla). Con `anti_spam=false` el endpoint se salta
honeypot, trampa de tiempo, rate limit por IP/correo y duplicados; la
validación de campos y `EmailValidator` (formato + DNS + desechables) siguen
activos.

Si la corrida se corta a la fuerza (kill), restaura a mano:

```bash
cd ../api-independent
sed -i "s/'anti_spam' => false/'anti_spam' => true/" config/config.php
```

## Requisitos

- Node 22 y Chrome (`/usr/bin/google-chrome`).
- `meta-api` corriendo en `127.0.0.1:8055` (si no responde, usa comentarios
  locales y lo indica en `fuenteComentario: "local"`).
- Acceso local a `api-independent` (config + base) para el interruptor de
  anti-spam y la limpieza opcional.
- Frontend publicado con el bloque de reseñas (tarjetas `.resenas`).

## Salida

- Una línea por lugar: `[n/N] Lugar · tono→voto (fuente) · ⭐/💩 pct (x⭐ · y💩) · mapa Xpts`.
- Bloque `=== RESULTADO ===` con el JSON final (agregados, fallos, errores, `pass`).
- Para estadísticas de una corrida guardada en log:
  `python3 /tmp/opencode/recovery/stats-banos-e2e.py <log>` (parser local).

---

## Variante en curl (sin navegador): `banos-resenas-curl.sh`

Mismo recorrido de bots usando solo `curl` (para servidores sin Chrome):

```bash
scripts/e2e/banos-resenas-curl.sh 100   # completa hasta 100 lugares distintos
scripts/e2e/banos-resenas-curl.sh 2     # corrida corta
npm run test:e2e:banos:curl -- 100
E2E_CLEANUP=1 scripts/e2e/banos-resenas-curl.sh 2   # borra al final las de esta corrida
```

- **Parámetro = total de lugares distintos** que deben quedar con reseña en la
  base. Es **retomable**: consulta `SELECT DISTINCT lugar_key FROM banos_resenas`
  y solo agrega las reseñas que faltan para llegar al total (si ya existen 58 y
  se pide `100`, agrega 42).
- Por cada lugar: Nominatim (mismo `viewbox`/`bounded=1`) → `api.php?lat&lon`
  (`/banos/api.php`) → misma clasificación/clave OSM y top 8 que el frontend →
  comentario con `meta-api` (tono aleatorio, voto ⭐/💩; fallback local) →
  `POST /banos/resenas.php` (espera HTTP 201) → `GET /banos/resenas.php?lugar=`
  verificando que el mensaje aparezca y que **la respuesta pública no incluya
  correo** → ruta real por calles con las mismas fuentes OSRM del mapa
  (`routing.openstreetmap.de` y `router.project-osrm.org`, ≥2 puntos).
- Identidades realistas distintas por vuelta (mismos nombres/dominios que la
  versión CDP; sin `example.com`).
- Apaga `banos_resenas.anti_spam` y lo **restaura** siempre (trap `EXIT`). Las
  reseñas quedan en la base salvo `E2E_CLEANUP=1`.
- Salida: una línea por lugar y un JSON final con `pass` (nuevas = faltantes,
  201 = faltantes, GET ok, web sin correo, rutas ok, 0 errores; `tonos`,
  `votos` y `fuentes` como estadística).
- Nota: curl no prueba el DOM/modal del mapa; eso lo cubre la versión CDP.
  curl valida API, publicación, respuesta pública y las rutas OSRM.

### Aviso por correo cada N reseñas

`banos_resenas.notify_every` (config) controla cada cuántas reseñas
publicadas se envía el aviso al dueño. Default `1` (cada reseña); en la
corrida de bots se dejó en `5` (aviso en la reseña 60, 65, … 100).

### E2E QA en vivo (validación humana): `banos-resenas-qa-live.sh`

Igual que la variante curl, pero imprime **una reseña a la vez** con lugar,
dirección buscada, autor, voto, comentario completo, verificación (HTTP 201,
GET público, sin correo en web, ruta OSRM), URL de API y cómo verla en la web,
y hace una **pausa de ≥3 s** entre reseñas (`E2E_PAUSE`, default 4).

```bash
scripts/e2e/banos-resenas-qa-live.sh 200
# ver en vivo desde otra terminal:
tail -f /tmp/opencode/banos-e2e-qa-live.log
```
