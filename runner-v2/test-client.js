const WebSocket = require('ws');

const ws = new WebSocket('ws://localhost:9222/control');

ws.on('open', () => {
  console.log('Connected to Runner v2 control channel');

  // Test NAVIGATE command
  const command = {
    type: 'execute',
    payload: {
      id: 'test-1',
      verb: 'NAVIGATE',
      args: {
        url: 'https://example.com'
      }
    }
  };

  console.log('Sending command:', JSON.stringify(command, null, 2));
  ws.send(JSON.stringify(command));
});

ws.on('message', (data) => {
  console.log('Received:', JSON.parse(data));
});

ws.on('error', (error) => {
  console.error('WebSocket error:', error);
});

ws.on('close', () => {
  console.log('Connection closed');
});
