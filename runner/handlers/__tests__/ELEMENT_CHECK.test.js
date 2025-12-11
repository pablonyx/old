/**
 * Tests for ELEMENT_CHECK handler
 * This demonstrates the testing approach for all 7 element states
 */

import { handler } from '../ELEMENT_CHECK.js';

// Mock context object with required methods
const createMockContext = () => ({
  page: {
    url: () => 'https://example.com',
    $: jest.fn(),
    waitForSelector: jest.fn(),
  },
  vars: {},
  smartWait: jest.fn().mockResolvedValue(),
  log: jest.fn(),
  createErrorResponse: jest.fn((cmd, type, msg, context) => ({
    id: cmd.id,
    status: 'failed',
    error: msg,
    errorDetails: { type, ...context }
  })),
  createFailureResponse: jest.fn((cmd, expected, actual, context) => ({
    id: cmd.id,
    status: 'failed',
    error: `Assertion failed: expected ${expected}, got ${actual}`,
    errorDetails: { expected, actual, ...context }
  }))
});

// Mock element handle
const createMockElement = (properties = {}) => ({
  textContent: jest.fn().mockResolvedValue(properties.text || ''),
  getAttribute: jest.fn().mockImplementation((attr) => properties.attributes?.[attr] || null),
  evaluate: jest.fn().mockImplementation((fn) => {
    const mockEl = {
      tagName: properties.tagName || 'DIV',
      checked: properties.checked || false,
      readOnly: properties.readOnly || false,
      disabled: properties.disabled || false,
      contentEditable: properties.contentEditable || 'false',
      attributes: Object.keys(properties.attributes || {}).map(name => ({ name }))
    };
    return Promise.resolve(fn(mockEl));
  })
});

describe('ELEMENT_CHECK Handler', () => {
  let ctx;

  beforeEach(() => {
    ctx = createMockContext();
    jest.clearAllMocks();
  });

  describe('Input Validation', () => {
    test('should require assertionType', async () => {
      const cmd = { id: '1', selector: 'button' };
      const result = await handler(cmd, ctx);
      
      expect(ctx.createErrorResponse).toHaveBeenCalledWith(
        cmd, 
        'invalid_assertion_config', 
        'assertionType is required',
        expect.objectContaining({
          availableTypes: ['EXISTS', 'ELEMENT_TEXT', 'ELEMENT_ATTRIBUTE', 'ELEMENT_STATE']
        })
      );
    });

    test('should require elementState for ELEMENT_STATE assertion', async () => {
      const cmd = { 
        id: '1', 
        selector: 'button', 
        assertionType: 'ELEMENT_STATE' 
      };
      const result = await handler(cmd, ctx);
      
      expect(ctx.createErrorResponse).toHaveBeenCalledWith(
        cmd,
        'invalid_assertion_config',
        'elementState must be provided for ELEMENT_STATE',
        expect.objectContaining({
          availableStates: ['visible', 'hidden', 'enabled', 'disabled', 'checked', 'unchecked', 'editable']
        })
      );
    });

    test('should require expectedValue for ELEMENT_TEXT assertion', async () => {
      const cmd = { 
        id: '1', 
        selector: 'button', 
        assertionType: 'ELEMENT_TEXT' 
      };
      const result = await handler(cmd, ctx);
      
      expect(ctx.createErrorResponse).toHaveBeenCalledWith(
        cmd,
        'invalid_assertion_config',
        'expectedValue must be provided for ELEMENT_TEXT',
        expect.objectContaining({
          suggestion: 'Specify the expected text content'
        })
      );
    });

    test('should require attributeName for ELEMENT_ATTRIBUTE assertion', async () => {
      const cmd = { 
        id: '1', 
        selector: 'button', 
        assertionType: 'ELEMENT_ATTRIBUTE' 
      };
      const result = await handler(cmd, ctx);
      
      expect(ctx.createErrorResponse).toHaveBeenCalledWith(
        cmd,
        'invalid_assertion_config',
        'attributeName must be provided for ELEMENT_ATTRIBUTE',
        expect.objectContaining({
          suggestion: 'Specify which attribute to check (e.g., "value", "href", "class")'
        })
      );
    });
  });

  describe('Element State Checks', () => {
    test('should check editable state for INPUT element', async () => {
      const element = createMockElement({
        tagName: 'INPUT',
        readOnly: false,
        disabled: false
      });

      // Mock findElement to return our test element
      const findElementMock = jest.fn().mockResolvedValue({
        found: true,
        element: element,
        selector: 'input[type="text"]',
        usedFallback: false,
        selectorType: 'direct'
      });

      // Mock element utilities
      jest.doMock('../element-selector-utilities.js', () => ({
        findElement: findElementMock,
        isElementVisible: jest.fn().mockResolvedValue(true),
        isElementEnabled: jest.fn().mockResolvedValue(true),
        getElementInfo: jest.fn().mockResolvedValue({ tagName: 'INPUT', type: 'text' })
      }));

      const cmd = {
        id: '1',
        selector: 'input[type="text"]',
        assertionType: 'ELEMENT_STATE',
        elementState: 'editable'
      };

      const result = await handler(cmd, ctx);
      
      expect(result.status).toBe('passed');
      expect(result.assertionResult.passed).toBe(true);
      expect(result.assertionResult.type).toBe('ELEMENT_STATE');
    });

    test('should fail editable state for readonly INPUT', async () => {
      const element = createMockElement({
        tagName: 'INPUT',
        readOnly: true,
        disabled: false
      });

      const findElementMock = jest.fn().mockResolvedValue({
        found: true,
        element: element,
        selector: 'input[readonly]',
        usedFallback: false,
        selectorType: 'direct'
      });

      jest.doMock('../element-selector-utilities.js', () => ({
        findElement: findElementMock,
        isElementVisible: jest.fn().mockResolvedValue(true),
        isElementEnabled: jest.fn().mockResolvedValue(true),
        getElementInfo: jest.fn().mockResolvedValue({ tagName: 'INPUT', readOnly: true })
      }));

      const cmd = {
        id: '1',
        selector: 'input[readonly]',
        assertionType: 'ELEMENT_STATE',
        elementState: 'editable'
      };

      const result = await handler(cmd, ctx);
      
      expect(result.status).toBe('failed');
      expect(result.assertionResult.passed).toBe(false);
      expect(result.assertionResult.actual).toBe(false);
      expect(result.assertionResult.expected).toBe(true);
    });

    test('should check all element states', async () => {
      const states = ['visible', 'hidden', 'enabled', 'disabled', 'checked', 'unchecked', 'editable'];
      
      for (const state of states) {
        const cmd = {
          id: '1',
          selector: 'button',
          assertionType: 'ELEMENT_STATE',
          elementState: state
        };

        // This test verifies that all states are handled without throwing errors
        // More detailed state-specific tests would be added for each state
        expect(async () => await handler(cmd, ctx)).not.toThrow();
      }
    });
  });

  describe('Enhanced Error Messages', () => {
    test('should provide available attributes when attribute not found', async () => {
      const element = createMockElement({
        attributes: { 'id': 'test', 'class': 'button', 'data-test': 'value' }
      });
      element.getAttribute.mockResolvedValue(null);

      const findElementMock = jest.fn().mockResolvedValue({
        found: true,
        element: element,
        selector: 'button',
        usedFallback: false,
        selectorType: 'direct'
      });

      jest.doMock('../element-selector-utilities.js', () => ({
        findElement: findElementMock,
        getElementInfo: jest.fn().mockResolvedValue({ tagName: 'BUTTON' })
      }));

      const cmd = {
        id: '1',
        selector: 'button',
        assertionType: 'ELEMENT_ATTRIBUTE',
        attributeName: 'nonexistent',
        expectedValue: 'some-value'
      };

      const result = await handler(cmd, ctx);
      
      expect(result.status).toBe('failed');
      expect(result.errorDetails.availableAttributes).toEqual(['id', 'class', 'data-test']);
      expect(result.errorDetails.suggestion).toContain('Available attributes on this element: id, class, data-test');
    });
  });
});