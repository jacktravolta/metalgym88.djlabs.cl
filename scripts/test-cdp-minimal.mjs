/**
 * Test mínimo de conexión CDP al Chrome existente en puerto 9222
 */
import WebSocket from 'ws';

async function main() {
  const resp = await fetch('http://localhost:9222/json');
  const targets = await resp.json();
  const pageTarget = targets.find(t => t.type === 'page');
  if (!pageTarget) {
    console.log('No hay target de página');
    process.exit(1);
  }
  const wsUrl = pageTarget.webSocketDebuggerUrl;
  console.log('Conectando a:', wsUrl);

  const socket = new WebSocket(wsUrl);
  let nextId = 1;
  let pending = {};

  socket.on('open', () => {
    console.log('WebSocket abierto');
    socket.send(JSON.stringify({ id: nextId++, method: 'Runtime.enable' }));
  });

  socket.on('message', (data) => {
    try {
      const msg = JSON.parse(data);
      if (msg.id && pending[msg.id]) {
        pending[msg.id].resolve(msg);
        delete pending[msg.id];
      } else if (msg.method) {
        console.log('Evento CDP:', msg.method);
      }
    } catch {
      // Ignorar mensajes no JSON
    }
  });

  socket.on('error', (err) => {
    console.error('Error WebSocket:', err.message);
  });

  // Esperar a que Runtime.enable se procese
  await new Promise((resolve) => setTimeout(resolve, 2000));

  // Probar Runtime.evaluate
  const result = await new Promise((resolve, reject) => {
    const id = nextId++;
    pending[id] = { resolve, reject };
    socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: '1 + 1', returnByValue: true } }));
    setTimeout(() => reject(new Error('timeout en Runtime.evaluate')), 10000);
  });

  console.log('Resultado 1+1:', JSON.stringify(result.result));

  socket.close();
}

main().catch((e) => {
  console.error('Error:', e.message);
  process.exit(1);
});