#!/usr/bin/env node

/**
 * Test script to verify TYPE handler handles navigation after pressEnter correctly
 * This simulates a login form where pressing Enter submits the form and navigates
 */

import WebSocket from 'ws';

const ws = new WebSocket('ws://localhost:3007/runner');

ws.on('open', () => {
  console.log('Connected to runner');

  // Start session
  ws.send(JSON.stringify({
    type: 'start_session',
    data: { headless: false }
  }));
});

ws.on('message', (data) => {
  const msg = JSON.parse(data.toString());
  console.log('Received:', msg);

  if (msg.type === 'session_started') {
    // Navigate to a login page (using httpbin as example)
    ws.send(JSON.stringify({
      type: 'execute',
      payload: {
        verb: 'NAVIGATE',
        id: 'nav-1',
        args: {
          url: 'https://httpbin.org/forms/post'
        }
      }
    }));
  } else if (msg.type === 'execute_result' && msg.payload.id === 'nav-1') {
    // Type into customer name field
    ws.send(JSON.stringify({
      type: 'execute',
      payload: {
        verb: 'TYPE',
        id: 'type-1',
        args: {
          selector: 'input[name="custname"]',
          text: 'Test User',
          replaceContent: true
        }
      }
    }));
  } else if (msg.type === 'execute_result' && msg.payload.id === 'type-1') {
    // Type into telephone field with pressEnter to submit form
    // This should NOT fail with "execution context destroyed"
    ws.send(JSON.stringify({
      type: 'execute',
      payload: {
        verb: 'TYPE',
        id: 'type-2',
        args: {
          selector: 'input[name="custtel"]',
          text: '555-1234',
          replaceContent: true,
          pressEnter: true  // This will submit the form and navigate
        }
      }
    }));
  } else if (msg.type === 'execute_result' && msg.payload.id === 'type-2') {
    console.log('\n✅ TEST RESULT:');
    if (msg.payload.status === 'passed') {
      console.log('SUCCESS - TYPE with pressEnter handled navigation correctly!');
      console.log('Navigation likely:', msg.payload.store?.navigationLikely);
    } else {
      console.log('FAILED - Error occurred:', msg.payload.error);
      console.log('Error details:', msg.payload.errorDetails);
    }

    // End session
    ws.send(JSON.stringify({
      type: 'end_session'
    }));
  } else if (msg.type === 'session_ended') {
    console.log('Session ended');
    ws.close();
    process.exit(0);
  }
});

ws.on('error', (err) => {
  console.error('WebSocket error:', err);
  process.exit(1);
});

ws.on('close', () => {
  console.log('Connection closed');
  process.exit(0);
});

// Timeout after 30 seconds
setTimeout(() => {
  console.error('Test timed out');
  process.exit(1);
}, 30000);
