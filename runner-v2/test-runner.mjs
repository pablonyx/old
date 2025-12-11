import WebSocket from 'ws';

console.log('Testing Runner v2 WebSocket connections...\n');

// Connect to both channels
const control = new WebSocket('ws://localhost:9222/control');
const observe = new WebSocket('ws://localhost:9222/observe');

let frameCount = 0;

// Observe channel handlers
observe.on('open', () => {
  console.log('✓ Connected to OBSERVE channel');
});

observe.on('message', (data) => {
  const msg = JSON.parse(data);
  if (msg.event === 'frame') {
    frameCount++;
    if (frameCount === 1) {
      console.log('✓ Receiving frames from OBSERVE channel');
    }
  } else {
    console.log('[OBSERVE]', msg);
  }
});

// Control channel handlers
control.on('open', async () => {
  console.log('✓ Connected to CONTROL channel\n');

  // Wait for handshake
  await new Promise(resolve => setTimeout(resolve, 100));

  // Test sequence
  const commands = [
    {
      id: '1',
      verb: 'NAVIGATE',
      args: { url: 'https://example.com' }
    },
    {
      id: '2',
      verb: 'CLICK',
      args: { selector: 'a[href="/"]' }
    },
    {
      id: '3',
      verb: 'TYPE',
      args: { selector: 'body', text: 'Hello from Runner v2!' }
    }
  ];

  for (const cmd of commands) {
    console.log(`\n→ Sending ${cmd.verb} command...`);
    control.send(JSON.stringify({
      type: 'execute',
      payload: cmd
    }));

    // Wait for response
    await new Promise(resolve => {
      control.once('message', (data) => {
        const result = JSON.parse(data);
        if (result.status === 'passed') {
          console.log(`✓ ${cmd.verb} executed successfully`);
        } else {
          console.log(`✗ ${cmd.verb} failed:`, result.error);
        }
        resolve();
      });
    });
  }

  // Test screenshot
  console.log('\n→ Taking screenshot...');
  control.send(JSON.stringify({
    type: 'screenshot'
  }));

  await new Promise(resolve => {
    control.once('message', (data) => {
      const result = JSON.parse(data);
      if (result.type === 'screenshot' && result.data) {
        console.log('✓ Screenshot captured');
      }
      resolve();
    });
  });

  // Get step history
  console.log('\n→ Getting step history...');
  control.send(JSON.stringify({
    type: 'dumpSteps'
  }));

  await new Promise(resolve => {
    control.once('message', (data) => {
      const result = JSON.parse(data);
      if (result.type === 'steps' && result.steps) {
        console.log(`✓ Retrieved ${result.steps.length} executed steps`);
      }
      resolve();
    });
  });

  // Summary
  setTimeout(() => {
    console.log(`\n✅ Test complete!`);
    console.log(`   - Executed ${commands.length} commands`);
    console.log(`   - Received ${frameCount} frames`);
    process.exit(0);
  }, 1000);
});

control.on('error', (err) => {
  console.error('Control channel error:', err.message);
  process.exit(1);
});

observe.on('error', (err) => {
  console.error('Observe channel error:', err.message);
});
