<?php

declare(strict_types=1);

/**
 * GET /banos/api.php?lat=-33.4372&lon=-70.6506
 *
 * Endpoint 100% standalone y autónomo para "Baño Cercano".
 *
 * NO depende del backend de api-independent: no hace require de autoload,
 * no usa Config, no toca la base de datos, no requiere sesión ni auth.
 * Solo PHP puro: valida coordenadas de Santiago, consulta Overpass API
 * (pública), cachea 1 hora por zona y devuelve el JSON de elementos.
 *
 * Si el backend de api-independent se cae, este endpoint sigue vivo.
 */

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: public, max-age=3600');

// CORS con lista blanca exacta (sin bypass por prefijo)
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
$allowOrigin = '';
$allowedOrigins = [
    'https://metalgym88.djlabs.cl',
    'https://jacktravolta.github.io',
];
if (in_array($origin, $allowedOrigins, true)) {
    $allowOrigin = $origin;
} elseif (str_starts_with($origin, 'http://localhost') || str_starts_with($origin, 'http://127.0.0.1')) {
    $allowOrigin = $origin;
} elseif (str_starts_with($origin, 'https://') && str_ends_with($origin, '.djlabs.cl')) {
    $allowOrigin = $origin;
}
if ($allowOrigin !== '') {
    header('Access-Control-Allow-Origin: ' . $allowOrigin);
    header('Access-Control-Allow-Methods: GET, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type');
    header('Vary: Origin');
}

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

// ---------- Rate-limit sencillo por IP (archivo, 60 req/min) ----------
function rateLimitCheck(): void
{
    $ip = $_SERVER['REMOTE_ADDR'] ?? 'unknown';
    $rlDir = __DIR__ . '/../../storage/rate/banos/';
    if (!is_dir($rlDir)) {
        @mkdir($rlDir, 0755, true);
    }
    $rlFile = $rlDir . 'rl_' . preg_replace('/[^a-zA-Z0-9_.-]/', '_', $ip) . '.json';
    $now = time();
    $window = 60;
    $limit = 60;

    $entries = [];
    if (file_exists($rlFile)) {
        $contenido = file_get_contents($rlFile);
        $decoded = json_decode($contenido, true);
        if (is_array($decoded)) {
            $entries = $decoded;
        }
    }
    $entries = array_filter($entries, fn($t) => is_numeric($t) && ($now - $t) < $window);
    $entries = array_values($entries);

    if (count($entries) >= $limit) {
        http_response_code(429);
        echo json_encode(['error' => 'Demasiadas consultas. Espera un momento y reintenta.'], JSON_UNESCAPED_UNICODE);
        exit;
    }

    $entries[] = $now;
    $tmp = $rlFile . '.tmp.' . uniqid('', true);
    @file_put_contents($tmp, json_encode($entries), LOCK_EX);
    @rename($tmp, $rlFile);
}

rateLimitCheck();

function respond(array $payload, int $code = 200): void
{
    http_response_code($code);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

$latRaw = filter_input(INPUT_GET, 'lat', FILTER_VALIDATE_FLOAT);
$lonRaw = filter_input(INPUT_GET, 'lon', FILTER_VALIDATE_FLOAT);

if ($latRaw === false || $latRaw === null || $lonRaw === false || $lonRaw === null ||
    !isFinite($latRaw) || !isFinite($lonRaw) ||
    $latRaw < -34.5 || $latRaw > -32.5 || $lonRaw < -71.5 || $lonRaw > -70.0) {
    respond(['error' => 'Coordenadas fuera de Santiago'], 400);
}

$lat = (float) $latRaw;
$lon = (float) $lonRaw;

$clave = round($lat, 3) . '_' . round($lon, 3);
$cacheDir = __DIR__ . '/../../storage/cache/banos/';
if (!is_dir($cacheDir)) {
    @mkdir($cacheDir, 0755, true);
}
$cache = $cacheDir . 'cache_' . $clave . '.json';

// servir caché si existe, es válida y no expiró (1 hora)
if (file_exists($cache)) {
    $contenido = file_get_contents($cache);
    $decoded = json_decode($contenido, true);
    if (is_array($decoded) && (time() - filemtime($cache) < 3600)) {
        echo $contenido;
        exit;
    }
}

$query = "[out:json][timeout:20];("
    . "node[\"amenity\"=\"toilets\"](around:1200,$lat,$lon);"
    . "way[\"amenity\"=\"toilets\"](around:1200,$lat,$lon);"
    . "node[\"shop\"=\"mall\"](around:2500,$lat,$lon);"
    . "way[\"shop\"=\"mall\"](around:2500,$lat,$lon);"
    . "node[\"shop\"=\"supermarket\"](around:1500,$lat,$lon);"
    . "way[\"shop\"=\"supermarket\"](around:1500,$lat,$lon);"
    . "node[\"amenity\"=\"fast_food\"](around:1200,$lat,$lon);"
    . "node[\"amenity\"=\"cafe\"](around:1200,$lat,$lon);"
    . "node[\"amenity\"=\"restaurant\"](around:1000,$lat,$lon);"
    . "node[\"amenity\"=\"fuel\"](around:1500,$lat,$lon);"
    . "node[\"railway\"=\"station\"](around:1500,$lat,$lon);"
    . ");out center tags;";

$espejos = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
    'https://overpass.nchc.org.tw/api/interpreter',
];

$inicioTotal = microtime(true);
$presupuestoTotal = 12;
$timeoutPorEspejo = 7;

$ultimoError = 'Overpass no respondió';

foreach ($espejos as $url) {
    $transcurrido = microtime(true) - $inicioTotal;
    if ($transcurrido >= $presupuestoTotal) {
        break;
    }

    $ctx = stream_context_create([
        'http' => [
            'method'  => 'POST',
            'header'  => "Content-Type: application/x-www-form-urlencoded\r\nUser-Agent: BanoCercano/1.0\r\n",
            'content' => 'data=' . urlencode($query),
            'timeout' => $timeoutPorEspejo,
            'ignore_errors' => true,
        ]
    ]);
    $respuesta = @file_get_contents($url, false, $ctx);

    if ($respuesta !== false && is_string($respuesta)) {
        $decoded = json_decode($respuesta, true);
        if (is_array($decoded) && isset($decoded['elements']) && is_array($decoded['elements'])) {
            $tmp = $cache . '.tmp.' . uniqid('', true);
            if (@file_put_contents($tmp, $respuesta, LOCK_EX) !== false) {
                @rename($tmp, $cache);
            }
            echo $respuesta;
            exit;
        }
        $ultimoError = 'Overpass devolvió respuesta inválida';
    } else {
        $ultimoError = 'Overpass no respondió';
    }
}

respond(['error' => $ultimoError . ', reintenta en unos segundos'], 502);
