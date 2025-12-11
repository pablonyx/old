import WebSocket from 'ws';

const control = new WebSocket('ws://localhost:9222/control');
const observe = new WebSocket('ws://localhost:9222/observe');

let frameCount = 0;
observe.on('message', (data) => {
  const msg = JSON.parse(data);
  if (msg.event === 'frame') frameCount++;
  console.log('[OBSERVE]', msg.event, msg.event === 'frame' ? `(frame ${frameCount})` : '');
});

control.on('open', async () => {
  console.log('Connected to runner-v2');

  // Test sequence
  const commands = [
    { id: '1', verb: 'NAVIGATE', args: { url: 'https://google.com' } },
    { id: '2', verb: 'CLICK', args: { targetDescription: 'Search box' } },
    { id: '3', verb: 'TYPE', args: { targetDescription: 'Search box', text: 'hello world' } }
  ];

  for (const cmd of commands) {
    console.log('[SEND]', cmd);
    control.send(JSON.stringify({
      type: 'execute',
      payload: cmd
    }));
    await new Promise(r => setTimeout(r, 1000));
  }
});

control.on('message', (data) => {
  const result = JSON.parse(data);
  console.log('[RESULT]', result);
  if (result.status === 'error') {
    console.error('Command failed:', result.error);
  }
});

setTimeout(() => {
  console.log(`\nTest complete. Received ${frameCount} frames.`);
  process.exit(0);
}, 10000);
