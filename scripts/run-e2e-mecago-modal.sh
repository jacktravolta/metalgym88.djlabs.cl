#!/bin/bash
# ============================================================================
# Script para lanzar Chrome con CDP y ejecutar el QA E2E del botón Mecago
# ============================================================================
set -e

FRONT_URL="http://localhost:8001/"
CDP_PORT=9231
CHROME_BIN="/opt/google/chrome-beta/chrome"
CHROME_USER_DATA="/tmp/chrome-mecago-qa-shell-$$"
QA_SCRIPT="/home/test/test/metalgym88.djlabs.cl/scripts/e2e-mecago-modal.js"

echo "============================================================================"
echo "  Lanzando Chrome con CDP en puerto $CDP_PORT"
echo "============================================================================"

# Limpiar user-data-dir anterior
rm -rf "$CHROME_USER_DATA" 2>/dev/null || true

# Lanzar Chrome en background
"$CHROME_BIN" \
  --headless=new \
  --remote-debugging-port="$CDP_PORT" \
  --user-data-dir="$CHROME_USER_DATA" \
  --no-sandbox \
  --disable-gpu \
  --disable-dev-shm-usage \
  --window-size=390,844 \
  --force-device-scale-factor=2.5 \
  --no-first-run \
  --no-default-browser-check \
  --disable-restore-session-state \
  --disable-session-crashed-bubble \
  --disable-background-networking \
  --disable-extensions \
  --disable-translate \
  --disable-features=TranslateUI \
  "$FRONT_URL" \
  > /tmp/chrome-shell-launch.log 2>&1 &

CHROME_PID=$!
echo "Chrome PID: $CHROME_PID"

# Esperar a que CDP esté disponible
echo "Esperando a que CDP esté disponible en puerto $CDP_PORT..."
for i in $(seq 1 30); do
  if curl -s "http://localhost:$CDP_PORT/json" > /dev/null 2>&1; then
    echo "CDP disponible en puerto $CDP_PORT"
    break
  fi
  sleep 1
done

# Obtener el webSocketDebuggerUrl del target de la página
echo "Obteniendo webSocketDebuggerUrl del target de la página..."
WS_URL=""
for i in $(seq 1 30); do
  WS_URL=$(curl -s "http://localhost:$CDP_PORT/json" 2>/dev/null | python3 -c "
import sys, json
try:
    data = json.load(sys.stdin)
    for t in data:
        if t.get('type') == 'page' and 'localhost:8001' in str(t.get('url', '')):
            print(t['webSocketDebuggerUrl'])
            break
except:
    pass
" 2>/dev/null)
  if [ -n "$WS_URL" ]; then
    echo "webSocketDebuggerUrl: $WS_URL"
    break
  fi
  sleep 1
done

if [ -z "$WS_URL" ]; then
  echo "ERROR: No se pudo obtener webSocketDebuggerUrl"
  kill $CHROME_PID 2>/dev/null || true
  exit 1
fi

echo "============================================================================"
echo "  Ejecutando QA E2E del botón Mecago"
echo "============================================================================"
node "$QA_SCRIPT" "$WS_URL"

EXIT_CODE=$?

# Limpiar Chrome
kill $CHROME_PID 2>/dev/null || true

exit $EXIT_CODE