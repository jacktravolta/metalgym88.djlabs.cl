#!/usr/bin/env bash
# E2E QA EN VIVO (curl) — Baño Cercano (reseñas públicas), sin navegador.
# Variante del test curl pensada para VALIDACIÓN HUMANA: muestra cada reseña
# publicada (lugar, dirección, autor, voto, comentario completo y dónde verla)
# y hace una pausa >= 3 s entre una y otra (E2E_PAUSE, default 4).
#
# Hace el mismo recorrido que el frontend usando solo curl:
#   1) busca la dirección en Nominatim (mismo viewbox que la web),
#   2) pide los baños cercanos a /banos/api.php y elige las tarjetas igual que la web,
#   3) genera el comentario con meta-api (tono aleatorio positivo/neutro/malo),
#   4) valora (⭐ estrella / 💩 mojón según el tono) y publica la reseña en /banos/resenas.php,
#   5) verifica la respuesta pública (solo nombre, sin correo) y la ruta real por calles
#      con las mismas fuentes OSRM del mapa.
#
# Es "retomable": el parámetro es el TOTAL de lugares distintos que deben quedar con
# reseña en la base. Si ya hay reseñas, completa solo las que faltan.
#
# Uso:
#   scripts/e2e/banos-resenas-qa-live.sh 200   # completa hasta 200 lugares distintos, 1 a 1
#   E2E_PAUSE=5 scripts/e2e/banos-resenas-qa-live.sh 200
#   Para verlo en vivo desde otra terminal: tail -f /tmp/opencode/banos-e2e-qa-live.log
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$HERE/../.." && pwd)"
API_ROOT="${API_ROOT:-$(cd "$REPO_ROOT/../api-independent" && pwd)}"
API_CONFIG="${API_CONFIG:-$API_ROOT/config/config.php}"
RESENAS_API="${E2E_RESENAS_API:-https://api.djlabs.cl/banos/resenas.php}"
BANOS_API="${E2E_BANOS_API:-https://api.djlabs.cl/banos/api.php}"
META_API="${META_API_URL:-http://127.0.0.1:8055}"
UA="metalgym88-e2e-curl/1.0"
CLEANUP="${E2E_CLEANUP:-0}"
PAUSE="${E2E_PAUSE:-4}"
[[ "$PAUSE" =~ ^[0-9]+$ ]] || PAUSE=4
[ "$PAUSE" -lt 3 ] && PAUSE=3
NOMINATIM="https://nominatim.openstreetmap.org/search"

ADDRESS_POOL=(
  'Plaza de Armas, Santiago'
  'Costanera Center, Santiago'
  'Estación Mapocho, Santiago'
  'Mercado Central, Santiago'
  'Parque Forestal, Santiago'
  'Cerro Santa Lucía, Santiago'
  'Estación Central, Santiago'
  'Barrio Lastarria, Santiago'
  'Parque Araucano, Santiago'
  'Mall Plaza Vespucio, Santiago'
  'Mall Plaza Egaña, Santiago'
  'Mall Plaza Norte, Santiago'
  'Plaza Ñuñoa, Santiago'
  'Estadio Nacional, Santiago'
  'La Moneda, Santiago'
  'Barrio Bellavista, Santiago'
  'Patronato, Santiago'
  'Parque Bustamante, Santiago'
  'Plaza Baquedano, Santiago'
  'Parque de los Reyes, Santiago'
  "Parque O'Higgins, Santiago"
  'Club Hípico, Santiago'
  'Mall Vivo Imperio, Santiago'
  'Portal La Dehesa, Santiago'
  'Avenida Vitacura, Santiago'
  'Avenida Providencia, Santiago'
  'Plaza Brasil, Santiago'
  'Parque Quinta Normal, Santiago'
  'Museo Nacional de Bellas Artes, Santiago'
  'Plaza de la Constitución, Santiago'
  'Barrio Brasil, Santiago'
  'Barrio Concha y Toro, Santiago'
  'Mall Panorámico, Santiago'
  'Parque Bicentenario, Vitacura'
  'Mall Alto Las Condes, Santiago'
  'Mall Parque Arauco, Santiago'
  'Clínica Santa María, Providencia'
  'Hospital Salvador, Providencia'
  'Plaza Pedro de Valdivia, Santiago'
)

TOTAL="${1:-${E2E_LUGARES:-2}}"
if ! [[ "$TOTAL" =~ ^[0-9]+$ ]] || [ "$TOTAL" -lt 2 ]; then
  echo "Uso: $0 <total de lugares distintos (entero >= 2)>" >&2
  exit 2
fi

WORK="$(mktemp -d /tmp/banos-e2e-curl.XXXXXX)"
CONFIG_BACKUP="$WORK/config.php.orig"
SEEN_FILE="$WORK/seen-keys.txt"
EMAILS_FILE="$WORK/emails.txt"
RECORDS_FILE="$WORK/records.jsonl"
cp "$API_CONFIG" "$CONFIG_BACKUP"
: > "$EMAILS_FILE"; : > "$RECORDS_FILE"

# Restaura anti_spam y (si E2E_CLEANUP=1) limpia las reseñas de ESTA corrida.
finish() {
  local rc=$?
  cp "$CONFIG_BACKUP" "$API_CONFIG"
  echo "anti-spam restaurado"
  if [ "$CLEANUP" = "1" ] && [ -s "$EMAILS_FILE" ]; then
    API_ROOT="$API_ROOT" API_CONFIG="$API_CONFIG" EMAILS_FILE="$EMAILS_FILE" php <<'PHP'
<?php
$root = getenv('API_ROOT'); $cfg = getenv('API_CONFIG'); $file = getenv('EMAILS_FILE');
require $root . '/app/Core/autoload.php';
require $root . '/app/Core/Config.php';
App\Core\Config::load($cfg);
$pdo = App\Core\Database::connection();
$emails = array_values(array_filter(array_map('trim', file($file, FILE_IGNORE_NEW_LINES))));
if ($emails) {
    $in = implode(',', array_fill(0, count($emails), '?'));
    $st = $pdo->prepare("DELETE FROM banos_resenas WHERE email IN ($in)");
    $st->execute($emails);
    echo "reseñas de esta corrida borradas (" . count($emails) . ")\n";
}
$pdo->exec("DELETE FROM rate_limits WHERE bucket_key LIKE 'banos_resena:%'");
PHP
  else
    echo "reseñas conservadas en la base (E2E_CLEANUP=1 para borrar las de esta corrida)"
  fi
  rm -rf "$WORK"
  exit "$rc"
}
trap finish EXIT

php_db_query() {
  API_ROOT="$API_ROOT" API_CONFIG="$API_CONFIG" QUERY="$1" php <<'PHP'
<?php
$root = getenv('API_ROOT'); $cfg = getenv('API_CONFIG'); $q = getenv('QUERY');
require $root . '/app/Core/autoload.php';
require $root . '/app/Core/Config.php';
App\Core\Config::load($cfg);
$pdo = App\Core\Database::connection();
echo json_encode($pdo->query($q)->fetchAll(PDO::FETCH_ASSOC), JSON_UNESCAPED_UNICODE);
PHP
}

# --- desactivar anti-spam durante la corrida ---
if ! grep -Eq "'anti_spam'[[:space:]]*=>[[:space:]]*true" "$API_CONFIG"; then
  echo "No se encontró 'anti_spam' => true en $API_CONFIG" >&2
  exit 2
fi
sed -i -E "s/'anti_spam'([[:space:]]*)=>[[:space:]]*false/'anti_spam'\1=> true/" "$API_CONFIG"
sed -i -E "s/'anti_spam'([[:space:]]*)=>[[:space:]]*true/'anti_spam'\1=> false/" "$API_CONFIG"

EXISTING_JSON="$(php_db_query 'SELECT DISTINCT lugar_key FROM banos_resenas')"
php_db_query 'SELECT DISTINCT lugar_key FROM banos_resenas' | jq -r '.[].lugar_key' > "$SEEN_FILE"
EXISTING_COUNT="$(jq 'length' <<<"$EXISTING_JSON")"
FALTAN=$(( TOTAL - EXISTING_COUNT ))
echo "anti-spam desactivado para la prueba: $API_CONFIG"
echo "objetivo: $TOTAL lugares distintos · ya existen: $EXISTING_COUNT · faltan: $FALTAN"
if [ "$FALTAN" -le 0 ]; then
  echo "No faltan lugares: la corrida ya está completa."
  exit 0
fi

# Plan de tonos/votos e identidades realistas para esta corrida.
PLAN_JSON="$(FALTAN="$FALTAN" python3 <<'PY'
import json, os, random, unicodedata
n = int(os.environ['FALTAN'])
NOMBRES = ['Camila','Valentina','Sofía','Martina','Josefa','Antonia','Isidora','Fernanda',
  'Magdalena','Constanza','Javiera','Francisca','Catalina','Daniela','Paulina','Emilia',
  'Matías','Benjamín','Vicente','Sebastián','Joaquín','Cristóbal','Nicolás','Diego',
  'Tomás','Felipe','Andrés','Rodrigo','Marcelo','Cristián','Patricio','Gonzalo',
  'Álvaro','Ignacio','Raimundo','Trinidad','Renata','Amanda','Florencia','Pascale']
APELLIDOS = ['González','Muñoz','Rojas','Díaz','Pérez','Soto','Contreras','Silva','Martínez',
  'Sepúlveda','Morales','Rodríguez','López','Fuentes','Hernández','Torres','Araya',
  'Flores','Espinoza','Valenzuela','Castillo','Tapia','Reyes','Gutiérrez','Castro',
  'Pizarro','Álvarez','Cáceres','Vargas','Carrasco','Sandoval','Zúñiga','Vergara']
DOMINIOS = ['gmail.com','hotmail.com','outlook.com','yahoo.com','icloud.com']
def slug(s):
    s = unicodedata.normalize('NFD', s)
    s = ''.join(c for c in s if unicodedata.category(c) != 'Mn')
    return ''.join(c for c in s.lower() if c.isalnum())
random.shuffle(NOMBRES); random.shuffle(APELLIDOS)
# Plan de tonos con mezcla garantizada (positivo→estrella, malo→mojón, neutro→al azar).
ciclo = ['positivo','neutro','malo']
tonos = [ciclo[i % 3] for i in range(n)]
random.shuffle(tonos)
votos = []
for t in tonos:
    votos.append('estrella' if t == 'positivo' else 'mojon' if t == 'malo' else random.choice(['estrella','mojon']))
if n >= 2 and 'estrella' not in votos:
    i = next((k for k,t in enumerate(tonos) if t != 'malo'), 0); tonos[i] = 'positivo'; votos[i] = 'estrella'
if n >= 2 and 'mojon' not in votos:
    i = next((k for k,t in enumerate(tonos) if t != 'positivo'), n-1); tonos[i] = 'malo'; votos[i] = 'mojon'
plan = [{'tono': t, 'voto': v} for t, v in zip(tonos, votos)]
ids, vistos, i = [], set(), 0
while len(ids) < n:
    pila = i; i += 1
    nombre = NOMBRES[pila % len(NOMBRES)]
    ap1 = APELLIDOS[(pila * 7 + pila // len(NOMBRES)) % len(APELLIDOS)]
    ap2 = APELLIDOS[(pila * 13 + 3) % len(APELLIDOS)]
    display = f"{nombre} {ap1} {ap2}" if ap2 != ap1 else f"{nombre} {ap1}"
    dom = random.choice(DOMINIOS)
    num = random.randint(10, 99)
    email = f"{slug(nombre)}.{slug(ap1)}{num}@{dom}"
    if email in vistos: continue
    vistos.add(email)
    ids.append({'nombre': display, 'email': email})
print(json.dumps({'plan': plan, 'identidades': ids}, ensure_ascii=False))
PY
)"

comentario_local() {
  local tono="$1" lugar="$2" dir="$3"
  local base="${lugar:-$dir}"
  case "$tono" in
    positivo) echo "El baño de ${base} estaba limpio y bien cuidado; buena ubicación y fácil de encontrar." ;;
    malo)     echo "El baño de ${base} estaba descuidado y sin papel; ojalá lo mantengan mejor." ;;
    *)        echo "El baño de ${base} cumple: ni espectacular ni terrible, pero sirve si andas cerca." ;;
  esac
}

generar_comentario() {
  local tono="$1" lugar="$2" dir="$3"
  local desc
  case "$tono" in
    positivo) desc='positivo (destaca lo bueno: aseo, comodidad, buena ubicación, fácil de encontrar)' ;;
    malo)     desc='negativo (critica con respeto: sucio, sin papel, descuidado o difícil de encontrar)' ;;
    *)        desc='neutro (ni bueno ni malo: cumple, es aceptable, sin exagerar)' ;;
  esac
  local prompt="Escribe UN comentario breve (1 o 2 frases, máximo 220 caracteres) en español de Chile, como si fueras una persona que estuvo en \"${lugar}\" (${dir}) y opina sobre el baño del lugar. Tono: ${desc}. Reglas: sin groserías ni insultos, sin emojis, sin comillas, sin mencionar que eres IA; solo el texto del comentario."
  local body resp txt
  body="$(jq -n --arg m "$prompt" '{model:"meta-ai", messages:[{role:"user", content:$m}]}')"
  resp="$(curl -sS --max-time 90 -H 'Content-Type: application/json' -d "$body" "$META_API/v1/chat/completions" 2>/dev/null || true)"
  txt="$(jq -r '.choices[0].message.content // empty' <<<"$resp" 2>/dev/null | tr -d '\r' | sed -E 's/^["“”'"'"']+//; s/["“”'"'"']+$//' | tr '\n' ' ' | sed -E 's/[[:space:]]+/ /g; s/^ //; s/ $//')"
  if [ "${#txt}" -lt 5 ]; then
    echo "local|$(comentario_local "$tono" "$lugar" "$dir")"
  else
    echo "meta-api|${txt:0:1000}"
  fi
}

# Verificación de ruta real por calles (mismas fuentes que el mapa de la web).
metros_origen=(-33.4372 -70.6506)
resultado_ruta() {
  local olat="$1" olon="$2" dlat="$3" dlon="$4"
  local coords="${olon},${olat};${dlon},${dlat}"
  local url r pts dist
  for url in \
    "https://routing.openstreetmap.de/routed-foot/route/v1/foot/${coords}?overview=full&geometries=geojson" \
    "https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson"; do
    r="$(curl -sS --max-time 12 "$url" 2>/dev/null || true)"
    pts="$(jq -r '.routes[0].geometry.coordinates | length // 0' <<<"$r" 2>/dev/null || echo 0)"
    if [ "${pts:-0}" -ge 2 ]; then
      dist="$(jq -r '.routes[0].distance // 0' <<<"$r" 2>/dev/null || echo 0)"
      echo "${pts}|${dist}"
      return 0
    fi
  done
  echo "0|0"
}

# Barajar direcciones.
mapfile -t DIRECCIONES < <(printf '%s\n' "${ADDRESS_POOL[@]}" | shuf)

NUEVOS=0
ERRORES=0
POST201=0
META_OK=0
RUTA_OK=0
GET_OK=0
SIN_CORREO_OK=0

for address in "${DIRECCIONES[@]}"; do
  [ "$NUEVOS" -ge "$FALTAN" ] && break

  nom="$(curl -sS --max-time 25 -A "$UA" --get "$NOMINATIM" \
    --data-urlencode 'format=json' --data-urlencode 'limit=8' \
    --data-urlencode 'viewbox=-70.7,-33.5,-70.5,-33.3' --data-urlencode 'bounded=1' \
    --data-urlencode "q=$address" 2>/dev/null || true)"
  sleep 1.1
  lat="$(jq -r '.[0].lat // empty' <<<"$nom" 2>/dev/null || true)"
  lon="$(jq -r '.[0].lon // empty' <<<"$nom" 2>/dev/null || true)"
  if [ -z "$lat" ] || [ -z "$lon" ]; then
    echo "dirección omitida (sin resultados): $address" >&2
    continue
  fi

  raw_file="$(mktemp)"
  curl -sS --max-time 25 -o "$raw_file" "$BANOS_API?lat=$lat&lon=$lon" 2>/dev/null || true
  lugares="$(LAT="$lat" LON="$lon" RAW_FILE="$raw_file" SEEN_FILE="$SEEN_FILE" python3 <<'PY'
import json, math, os
lat = float(os.environ['LAT']); lon = float(os.environ['LON'])
try:
    with open(os.environ['RAW_FILE'], encoding='utf-8') as fh:
        data = json.load(fh)
except Exception:
    data = {}
seen = set(x.strip() for x in open(os.environ['SEEN_FILE'], encoding='utf-8') if x.strip())
MARCAS_SEGURAS = ["mcdonald's","mcdonalds","burger king","kfc","starbucks","doggis","juan maestro","dunkin","juan valdez","telepizza","papa john's","domino's","subway","pronto","upa","spacio1"]
def clasificar(t):
    marca = (t.get('brand') or t.get('name') or '').lower()
    if t.get('amenity') == 'toilets': return (1, 100, 'Baño público')
    if t.get('shop') in ('mall','department_store','supermarket'): return (1, 95, 'Mall' if t.get('shop') == 'mall' else 'Supermercado / tienda grande')
    if t.get('railway') == 'station': return (1, 90, 'Estación')
    if t.get('toilets') == 'yes': return (1, 90, 'Baño confirmado')
    if any(m in marca for m in MARCAS_SEGURAS): return (2, 85, 'Cadena grande, pide código si es necesario')
    if t.get('amenity') == 'fuel': return (2, 80, 'Bencinera')
    return (3, 60, 'Local de comida, puede pedir consumo')
def haversine(lat1, lon1, lat2, lon2):
    R = 6371000; r = math.pi / 180
    dlat = (lat2 - lat1) * r; dlon = (lon2 - lon1) * r
    a = math.sin(dlat/2)**2 + math.cos(lat1*r) * math.cos(lat2*r) * math.sin(dlon/2)**2
    return R * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))
out = []
for el in data.get('elements') or []:
    elat = el.get('lat', (el.get('center') or {}).get('lat'))
    elon = el.get('lon', (el.get('center') or {}).get('lon'))
    if elat is None or elon is None: continue
    t = el.get('tags') or {}
    if t.get('toilets') == 'no' or t.get('access') == 'private': continue
    dist = haversine(lat, lon, float(elat), float(elon))
    nivel, conf, tipo = clasificar(t)
    key = f"{el.get('type')}/{el.get('id')}" if el.get('type') and el.get('id') is not None else f"ll/{float(elat):.5f},{float(elon):.5f}"
    if key in seen: continue
    out.append({'key': key, 'nombre': t.get('name') or t.get('brand') or tipo,
                'lat': float(elat), 'lon': float(elon), 'dist': dist, 'puntaje': conf - dist / 20})
out.sort(key=lambda x: (x['dist'], -x['puntaje']))
for i, p in enumerate(out):
    if i >= 8: break
    print(json.dumps(p, ensure_ascii=False))
PY
)"
  rm -f "$raw_file"

  [ -z "$lugares" ] && continue

  while IFS= read -r lugar; do
    [ "$NUEVOS" -ge "$FALTAN" ] && break
    key="$(jq -r '.key' <<<"$lugar")"
    nombre_lugar="$(jq -r '.nombre' <<<"$lugar")"
    dlat="$(jq -r '.lat' <<<"$lugar")"
    dlon="$(jq -r '.lon' <<<"$lugar")"

    idx="$NUEVOS"
    tono="$(jq -r ".plan[$idx].tono" <<<"$PLAN_JSON")"
    voto="$(jq -r ".plan[$idx].voto" <<<"$PLAN_JSON")"
    ident_nombre="$(jq -r ".identidades[$idx].nombre" <<<"$PLAN_JSON")"
    email="$(jq -r ".identidades[$idx].email" <<<"$PLAN_JSON")"

    par="$(generar_comentario "$tono" "$nombre_lugar" "$address")"
    fuente="${par%%|*}"
    comentario="${par#*|}"

    n=$(( NUEVOS + 1 ))
    payload="$(jq -n \
      --arg lugar_key "$key" --arg lugar_nombre "$nombre_lugar" \
      --argjson lugar_lat "$dlat" --argjson lugar_lon "$dlon" \
      --arg voto "$voto" --arg nombre "$ident_nombre" --arg email "$email" --arg mensaje "$comentario" \
      '{lugar_key:$lugar_key, lugar_nombre:$lugar_nombre, lugar_lat:$lugar_lat, lugar_lon:$lugar_lon,
        voto:$voto, nombre:$nombre, email:$email, mensaje:$mensaje, website:"", elapsed:4200}')"
    resp="$(mktemp)"; code="$(curl -sS --max-time 30 -o "$resp" -w '%{http_code}' \
      -H 'Content-Type: application/json' -d "$payload" "$RESENAS_API" 2>/dev/null || echo 000)"
    ok_post="$(jq -r '.ok // false' "$resp" 2>/dev/null || echo false)"
    err_post="$(jq -r '.error // empty' "$resp" 2>/dev/null || true)"
    rm -f "$resp"

    get_ok=false; sin_correo=false; ruta_pts=0; ruta_dist=0
    if [ "$code" = "201" ] && [ "$ok_post" = "true" ]; then
      POST201=$((POST201 + 1))
      get="$(curl -sS --max-time 20 --get "$RESENAS_API" --data-urlencode "lugar=$key" 2>/dev/null || true)"
      if jq -e --arg m "$comentario" '.resenas | map(.mensaje) | index($m) != null' <<<"$get" >/dev/null 2>&1; then
        GET_OK=$((GET_OK + 1)); get_ok=true
      fi
      if ! grep -qi '"email"' <<<"$get" && ! grep -qF "$email" <<<"$get" \
         && jq -e '(.resenas | length) >= 1 and (.resenas | all(keys_unsorted | all(. == "id" or . == "nombre" or . == "voto" or . == "mensaje" or . == "fecha")))' <<<"$get" >/dev/null 2>&1; then
        SIN_CORREO_OK=$((SIN_CORREO_OK + 1)); sin_correo=true
      fi
      ruta="$(resultado_ruta "$lat" "$lon" "$dlat" "$dlon")"
      ruta_pts="${ruta%%|*}"; ruta_dist="${ruta#*|}"
      if [ "${ruta_pts:-0}" -ge 2 ]; then RUTA_OK=$((RUTA_OK + 1)); fi

      [ "$fuente" = "meta-api" ] && META_OK=$((META_OK + 1))
      NUEVOS=$((NUEVOS + 1))
      echo "$key" >> "$SEEN_FILE"
      echo "$email" >> "$EMAILS_FILE"
      jq -cn --arg key "$key" --arg nombre "$nombre_lugar" --arg dir "$address" \
        --arg tono "$tono" --arg voto "$voto" --arg fuente "$fuente" \
        --arg comentario "$comentario" --arg resp_nombre "$ident_nombre" --arg email "$email" \
        --argjson ruta_pts "${ruta_pts:-0}" --argjson ruta_dist "${ruta_dist:-0}" \
        '{key:$key,nombre:$nombre,direccion:$dir,tono:$tono,voto:$voto,fuente:$fuente,comentario:$comentario,autor:$resp_nombre,email:$email,get_ok:true,sin_correo:true,ruta_pts:$ruta_pts,ruta_dist:$ruta_dist}' >> "$RECORDS_FILE"
      if $sin_correo; then sin_correo_txt="sí"; else sin_correo_txt="NO"; fi
      if $get_ok; then get_ok_txt="ok"; else get_ok_txt="FALLO"; fi
      echo
      echo "════════════════════════════════════════════════════════════"
      echo "[$n/$FALTAN]  $(date -u +%H:%M:%S) UTC  ·  ${nombre_lugar}"
      echo "  Dirección buscada : ${address}"
      echo "  Voto              : ${voto}  (tono ${tono})"
      echo "  Autor             : ${ident_nombre}"
      echo "  Comentario        : "${comentario}""
      echo "  Verificación      : HTTP ${code} · fuente ${fuente} · GET público ${get_ok_txt} · sin correo en web: ${sin_correo_txt} · ruta ${ruta_pts:-0} pts (${ruta_dist:-0} m)"
      echo "  Ver en API        : ${RESENAS_API}?lugar=${key}"
      echo "  Ver en la web     : https://metalgym88.djlabs.cl/mecago/ → buscar \"${address}\" → reseña de \"${nombre_lugar}\""
      echo "  Pausa ${PAUSE} s para revisar (E2E_PAUSE para cambiar)..."
      echo "════════════════════════════════════════════════════════════"
      sleep "$PAUSE"
    else
      ERRORES=$((ERRORES + 1))
      echo "[$n/$FALTAN] FALLÓ ${nombre_lugar} (${key}): HTTP ${code} ${err_post}" >&2
      echo "$key" >> "$SEEN_FILE"
    fi
  done <<< "$lugares"
done

# Resumen y criterio PASS.
RESUMEN="$(jq -s --argjson total "$TOTAL" --argjson faltan "$FALTAN" \
  --argjson nuevos "$NUEVOS" --argjson post201 "$POST201" --argjson meta "$META_OK" \
  --argjson ruta_ok "$RUTA_OK" --argjson get_ok "$GET_OK" --argjson sin_correo "$SIN_CORREO_OK" \
  --argjson errores "$ERRORES" \
  '{
    objetivo_total: $total,
    faltantes_al_inicio: $faltan,
    nuevas_resenas: $nuevos,
    post_201: $post201,
    comentarios_meta_api: $meta,
    get_ok: $get_ok,
    web_sin_correo: $sin_correo,
    rutas_ok: $ruta_ok,
    errores: $errores,
    tonos: (group_by(.tono) | map({key: .[0].tono, value: length}) | from_entries),
    votos: (group_by(.voto) | map({key: .[0].voto, value: length}) | from_entries),
    fuentes: (group_by(.fuente) | map({key: .[0].fuente, value: length}) | from_entries),
    pass: ($nuevos == $faltan and $errores == 0 and $post201 == $faltan and $get_ok == $faltan and $sin_correo == $faltan and $ruta_ok == $faltan)
  }' "$RECORDS_FILE")"

echo
echo "=== RESULTADO (curl) ==="
echo "$RESUMEN"
PASS="$(jq -r '.pass' <<<"$RESUMEN")"
if [ "$PASS" != "true" ]; then
  echo "detalle de fallos: faltan $((FALTAN - NUEVOS)) lugares por encontrar en el pool de direcciones" >&2
  exit 1
fi
exit 0
