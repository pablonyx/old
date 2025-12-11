#!/usr/bin/env node

/**
 * Test script for AI Wait functionality
 *
 * This script tests the AI-powered wait step by:
 * 1. Setting up a test page with dynamic content
 * 2. Using AI wait to detect when content appears
 * 3. Verifying the wait completes successfully
 */

import { chromium } from 'playwright';
import { createContext } from './dist/core/context.js';
import { execute as executeWait } from './dist/handlers/WAIT.js';
import { createLLMClient } from './dist/core/llmClient.js';

// Simple logger implementation
const logger = {
  info: (msg, data) => console.log(`[INFO] ${msg}`, data || ''),
  warn: (msg, data) => console.log(`[WARN] ${msg}`, data || ''),
  error: (msg, data) => console.error(`[ERROR] ${msg}`, data || ''),
  debug: (msg, data) => console.log(`[DEBUG] ${msg}`, data || '')
};

async function runTest() {
  // Check if ANTHROPIC_API_KEY is set
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error('❌ ANTHROPIC_API_KEY environment variable is not set');
    process.exit(1);
  }

  const browser = await chromium.launch({ headless: false });
  const page = await browser.newPage();

  try {
    // Test 1: Wait for content that appears after delay
    console.log('\n🧪 Test 1: AI Wait for Dynamic Content');

    // Navigate to a test page that loads content dynamically
    await page.goto('data:text/html,<html><body><h1>Test Page</h1><div id="content">Loading...</div><script>setTimeout(() => { document.getElementById("content").innerHTML = "Content loaded successfully!"; }, 3000);</script></body></html>');

    // Create a minimal context
    const ctx = {
      page,
      logger,
      runId: 'test-run-1',
      stepRepo: { getAll: async () => [] },
      elementCache: {},
      store: new Map(),
      locateElement: async () => '#content',
      waitDomSettle: async () => {},
      interpolateString: (s) => s,
      stealth: {}
    };

    // Test AI wait
    const waitCommand = {
      id: 'wait-1',
      verb: 'WAIT',
      args: {
        useAi: true,
        condition: 'Wait until the loading message disappears and success content appears',
        duration: 10000
      }
    };

    console.log('⏳ Starting AI wait...');
    const result = await executeWait(waitCommand, ctx);

    if (result.status === 'passed') {
      console.log('✅ AI Wait completed successfully!');
      console.log('   Total wait time:', result.store.totalWaitTime, 'ms');
      console.log('   Iterations:', result.store.iterations);
      console.log('   Final reasoning:', result.store.finalReasoning);
      console.log('   Confidence:', result.store.confidence);
    } else {
      console.log('❌ AI Wait failed:', result.error);
    }

    // Verify the content actually changed
    const finalContent = await page.textContent('#content');
    console.log('   Final content:', finalContent);

    // Test 2: Wait for condition that won't be met (timeout test)
    console.log('\n🧪 Test 2: AI Wait Timeout Test');

    await page.goto('data:text/html,<html><body><h1>Static Page</h1><div>This content never changes</div></body></html>');

    const timeoutCommand = {
      id: 'wait-2',
      verb: 'WAIT',
      args: {
        useAi: true,
        condition: 'Wait for a success message that will never appear',
        duration: 5000  // Short timeout for testing
      }
    };

    console.log('⏳ Starting AI wait (expecting timeout)...');
    const timeoutResult = await executeWait(timeoutCommand, ctx);

    if (timeoutResult.status === 'error') {
      console.log('✅ Timeout handled correctly');
      console.log('   Error:', timeoutResult.error);
      console.log('   Timed out after:', timeoutResult.store.totalWaitTime, 'ms');
    } else {
      console.log('❌ Expected timeout but got success');
    }

  } catch (error) {
    console.error('❌ Test failed:', error);
  } finally {
    await browser.close();
  }
}

// Run the test
console.log('🚀 Starting AI Wait Test Suite');
console.log('   Using model: claude-sonnet-4-20250514');
console.log('   API Key:', process.env.ANTHROPIC_API_KEY ? 'Set ✓' : 'Not set ✗');

runTest().catch(console.error);
