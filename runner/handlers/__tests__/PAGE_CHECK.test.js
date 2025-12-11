/**
 * Unit tests for PAGE_CHECK handler
 * Tests the improved implementation with comprehensive error handling,
 * logging, and assertion result structure
 */
import { handler } from '../PAGE_CHECK.js';
import assert from 'assert';

// Mock context object for testing
function createMockContext() {
  const logs = [];
  
  return {
    logs,
    vars: {},
    page: {
      url: () => 'https://example.com',
      content: () => Promise.resolve('<html><body><h1>Test Page</h1><p>This is test content</p></body></html>'),
      evaluate: (fn) => Promise.resolve(fn())
    },
    smartWait: () => Promise.resolve(),
    log: (level, message, data) => {
      logs.push({ level, message, data });
    },
    createErrorResponse: (cmd, errorCode, message, context) => ({
      id: cmd.id,
      actionId: cmd.id,
      status: 'error',
      error: message,
      errorCode,
      errorContext: context
    }),
    createFailureResponse: (cmd, expected, actual, context) => ({
      id: cmd.id,
      actionId: cmd.id, 
      status: 'failed',
      error: `Expected ${expected}, got ${actual}`,
      errorDetails: context
    })
  };
}

// Test helper to run handler and assert
async function runTest(testName, cmd, assertions) {
  console.log(`\n🧪 Testing: ${testName}`);
  
  const ctx = createMockContext();
  const result = await handler(cmd, ctx);
  
  try {
    await assertions(result, ctx);
    console.log('✅ Test passed');
  } catch (error) {
    console.log('❌ Test failed:', error.message);
    console.log('Result:', JSON.stringify(result, null, 2));
    throw error;
  }
}

// Test Suite
async function runTests() {
  console.log('🚀 Starting PAGE_CHECK handler tests\n');

  // Test 1: Basic successful text search
  await runTest('Basic text search - success', {
    id: 'test-1',
    value: 'Test Page',
    caseSensitive: false
  }, (result, ctx) => {
    assert.strictEqual(result.status, 'passed');
    assert.strictEqual(result.assertionResult.type, 'PAGE_CONTENT');
    assert.strictEqual(result.assertionResult.passed, true);
    assert.strictEqual(result.assertionResult.expected, 'Test Page');
    assert.strictEqual(result.assertionResult.searchValue, 'Test Page');
    assert(ctx.logs.some(log => log.level === 'info' && log.message.includes('Checking page content assertion')));
  });

  // Test 2: Basic failed text search
  await runTest('Basic text search - failure', {
    id: 'test-2',
    value: 'NonExistent Text',
    caseSensitive: false
  }, (result, ctx) => {
    assert.strictEqual(result.status, 'failed');
    assert.strictEqual(result.assertionResult.passed, false);
    assert.strictEqual(result.assertionResult.expected, 'NonExistent Text');
    assert(result.error.includes('not found'));
    assert(result.errorDetails.type === 'assertion_failure');
    assert(ctx.logs.some(log => log.level === 'warn' && log.message.includes('assertion failed')));
  });

  // Test 3: Case sensitivity test
  await runTest('Case sensitivity - sensitive', {
    id: 'test-3',
    value: 'test page',
    caseSensitive: true
  }, (result, ctx) => {
    assert.strictEqual(result.status, 'failed'); // Should fail since HTML has "Test Page"
    assert.strictEqual(result.assertionResult.searchContext.caseSensitive, true);
  });

  // Test 4: Case sensitivity test - insensitive
  await runTest('Case sensitivity - insensitive', {
    id: 'test-4',
    value: 'test page',
    caseSensitive: false
  }, (result, ctx) => {
    assert.strictEqual(result.status, 'passed'); // Should pass with case insensitive
    assert.strictEqual(result.assertionResult.searchContext.caseSensitive, false);
  });

  // Test 5: Missing value validation
  await runTest('Validation - missing value', {
    id: 'test-5'
    // No value provided
  }, (result, ctx) => {
    assert.strictEqual(result.status, 'error');
    assert(result.error.includes('value is required'));
    assert.strictEqual(result.errorCode, 'invalid_page_check_config');
  });

  // Test 6: Invalid value type validation
  await runTest('Validation - invalid value type', {
    id: 'test-6',
    value: 123 // Should be string
  }, (result, ctx) => {
    assert.strictEqual(result.status, 'error');
    assert(result.error.includes('value must be a string'));
    assert.strictEqual(result.errorContext.providedType, 'number');
  });

  // Test 7: Variable substitution
  console.log('\n🧪 Testing: Variable substitution');
  const ctxWithVars = createMockContext();
  ctxWithVars.vars = { name: 'Test' };
  ctxWithVars.page.content = () => Promise.resolve('<html><body><h1>Hello Test</h1></body></html>');
  
  const variableResult = await handler({
    id: 'test-7',
    value: 'Hello {{name}}',
    caseSensitive: false
  }, ctxWithVars);
  
  try {
    assert.strictEqual(variableResult.assertionResult.searchValue, 'Hello Test');
    assert.strictEqual(variableResult.status, 'passed');
    console.log('✅ Test passed');
  } catch (error) {
    console.log('❌ Test failed:', error.message);
    console.log('Result:', JSON.stringify(variableResult, null, 2));
    throw error;
  }

  // Test 8: Regular expression support
  console.log('\n🧪 Testing: Regular expression matching');
  const mockCtxWithRegexPage = createMockContext();
  mockCtxWithRegexPage.page.content = () => Promise.resolve('<html><body><p>Email: user@example.com</p></body></html>');
  
  const regexResult = await handler({
    id: 'test-8',
    value: '\\w+@\\w+\\.\\w+',
    useRegex: true,
    caseSensitive: false
  }, mockCtxWithRegexPage);
  
  try {
    assert.strictEqual(regexResult.status, 'passed');
    assert.strictEqual(regexResult.assertionResult.searchContext.useRegex, true);
    assert(regexResult.assertionResult.expected.includes('pattern:'));
    assert(regexResult.assertionResult.matchDetails.matchCount > 0);
    console.log('✅ Test passed');
  } catch (error) {
    console.log('❌ Test failed:', error.message);
    console.log('Result:', JSON.stringify(regexResult, null, 2));
    throw error;
  }

  // Test 9: Invalid regex pattern
  await runTest('Invalid regex pattern', {
    id: 'test-9',
    value: '[invalid regex',
    useRegex: true
  }, (result, ctx) => {
    assert.strictEqual(result.status, 'error');
    assert(result.error.includes('Invalid regular expression'));
    assert(result.errorContext.suggestion.includes('regex syntax'));
  });

  // Test 10: Response structure validation
  await runTest('Response structure validation', {
    id: 'test-10',
    value: 'Test Page'
  }, (result, ctx) => {
    // Verify complete response structure
    assert(result.hasOwnProperty('id'));
    assert(result.hasOwnProperty('actionId'));
    assert(result.hasOwnProperty('status'));
    assert(result.hasOwnProperty('assertionResult'));
    
    const assertionResult = result.assertionResult;
    assert(assertionResult.hasOwnProperty('type'));
    assert(assertionResult.hasOwnProperty('passed'));
    assert(assertionResult.hasOwnProperty('expected'));
    assert(assertionResult.hasOwnProperty('actual'));
    assert(assertionResult.hasOwnProperty('searchValue'));
    assert(assertionResult.hasOwnProperty('pageUrl'));
    assert(assertionResult.hasOwnProperty('searchContext'));
    assert(assertionResult.hasOwnProperty('matchDetails'));
  });

  console.log('\n🎉 All PAGE_CHECK handler tests completed successfully!');
}

// Run the tests
runTests().catch(error => {
  console.error('\n💥 Test suite failed:', error);
  process.exit(1);
});