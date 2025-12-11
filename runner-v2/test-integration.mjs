#!/usr/bin/env node
import WebSocket from 'ws';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const RUNNER_URL = 'ws://localhost:9222';

async function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function testProtocol() {
  console.log('🧪 Testing runner-v2 backwards compatibility...\n');

  const ws = new WebSocket(RUNNER_URL);

  await new Promise((resolve, reject) => {
    ws.on('open', resolve);
    ws.on('error', reject);
  });

  console.log('✅ Connected to runner\n');

  // Test 1: Old protocol (Studio format)
  console.log('📤 Test 1: Old protocol (type: goto)');
  ws.send(JSON.stringify({
    type: 'goto',
    url: 'https://example.com',
    id: 'test-old-1'
  }));

  await wait(1000);

  // Test 2: New protocol (type: execute)
  console.log('📤 Test 2: New protocol (type: execute)');
  ws.send(JSON.stringify({
    type: 'execute',
    payload: {
      id: 'test-new-1',
      verb: 'GOTO',
      args: { url: 'https://google.com' },
      targetTab: 0
    }
  }));

  await wait(1000);

  // Test 3: Mixed old protocol with nested payload
  console.log('📤 Test 3: Old protocol with payload wrapper');
  ws.send(JSON.stringify({
    type: 'click',
    payload: {
      selector: 'button',
      targetDescription: 'Submit button'
    },
    id: 'test-old-2'
  }));

  await wait(1000);

  // Test 4: Old protocol direct fields
  console.log('📤 Test 4: Old protocol with direct fields');
  ws.send(JSON.stringify({
    type: 'type',
    selector: 'input[name="search"]',
    text: 'hello world',
    id: 'test-old-3'
  }));

  await wait(1000);

  // Listen for responses
  ws.on('message', (data) => {
    try {
      const msg = JSON.parse(data.toString());
      console.log('📥 Received:', JSON.stringify(msg, null, 2));
    } catch (e) {
      console.log('📥 Received (raw):', data.toString());
    }
  });

  await wait(2000);

  console.log('\n✅ Integration test complete!');
  ws.close();
  process.exit(0);
}

testProtocol().catch(err => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
