/**
 * Integration test for AI healing functionality
 */

import { jest } from '@jest/globals';
import { handler as clickHandler } from '../handlers/CLICK.js';

// Mock the fetch function for AI healing requests
global.fetch = jest.fn();

describe('AI Healing Integration', () => {
  let mockCtx;
  let mockCmd;
  
  beforeEach(() => {
    // Reset fetch mock
    global.fetch.mockReset();
    
    // Create mock context
    mockCtx = {
      page: {
        $: jest.fn(),
        $$: jest.fn(),
        evaluate: jest.fn(),
        waitForSelector: jest.fn(),
      },
      backend: {
        url: 'http://test-backend',
        healStep: jest.fn(),
      },
      log: jest.fn(),
      createErrorResponse: jest.fn((cmd, code, msg, details) => ({
        error: code,
        message: msg,
        details
      })),
      createSuccessResponse: jest.fn((cmd, msg, details) => ({
        success: true,
        message: msg,
        ...details
      })),
      interpolateString: jest.fn(str => str),
      __healedSteps: new Set(),
    };
    
    // Create mock command
    mockCmd = {
      id: 'test-step-123',
      command: 'click',
      selector: '#old-button',
      disableAiRecovery: false,
    };
  });
  
  it('should attempt healing when element not found and healing is enabled', async () => {
    // Mock element not found initially
    mockCtx.page.$.mockResolvedValue(null);
    mockCtx.page.$$.mockResolvedValue([]);
    
    // Mock successful healing response
    mockCtx.backend.healStep.mockResolvedValue({
      selector: '#new-button',
      confidence: 0.85,
      reason: 'Found button with updated ID',
    });
    
    // Mock element found after healing
    const mockElement = {
      evaluate: jest.fn().mockResolvedValue(true),
      click: jest.fn().mockResolvedValue(undefined),
    };
    
    // First call returns null, second call (after healing) returns element
    mockCtx.page.$
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(mockElement);
    
    // Execute the handler
    const result = await clickHandler(mockCmd, mockCtx);
    
    // Verify healing was attempted
    expect(mockCtx.backend.healStep).toHaveBeenCalledWith({
      step_type: 'CLICK',
      original_selector: '#old-button',
      error_context: expect.stringContaining('not found'),
    });
    
    // Verify success response includes healing info
    expect(result.healed).toBe(true);
    expect(result.healingReason).toBe('Found button with updated ID');
    expect(result.originalSelector).toBe('#old-button');
    expect(result.confidence).toBe(0.85);
    
    // Verify the step was marked as healed
    expect(mockCtx.__healedSteps.has('test-step-123')).toBe(true);
  });
  
  it('should not attempt healing when disableAiRecovery is true', async () => {
    // Disable AI recovery
    mockCmd.disableAiRecovery = true;
    
    // Mock element not found
    mockCtx.page.$.mockResolvedValue(null);
    mockCtx.page.$$.mockResolvedValue([]);
    
    // Execute the handler
    const result = await clickHandler(mockCmd, mockCtx);
    
    // Verify healing was NOT attempted
    expect(mockCtx.backend.healStep).not.toHaveBeenCalled();
    
    // Verify error response
    expect(result.error).toBe('element_not_found');
    expect(result.healed).toBeUndefined();
  });
  
  it('should not attempt healing twice for the same step', async () => {
    // Mark step as already healed
    mockCtx.__healedSteps.add('test-step-123');
    
    // Mock element not found
    mockCtx.page.$.mockResolvedValue(null);
    mockCtx.page.$$.mockResolvedValue([]);
    
    // Execute the handler
    const result = await clickHandler(mockCmd, mockCtx);
    
    // Verify healing was NOT attempted
    expect(mockCtx.backend.healStep).not.toHaveBeenCalled();
    
    // Verify error response
    expect(result.error).toBe('element_not_found');
  });
  
  it('should handle healing failure gracefully', async () => {
    // Mock element not found
    mockCtx.page.$.mockResolvedValue(null);
    mockCtx.page.$$.mockResolvedValue([]);
    
    // Mock healing failure
    mockCtx.backend.healStep.mockRejectedValue(new Error('AI healing failed'));
    
    // Execute the handler
    const result = await clickHandler(mockCmd, mockCtx);
    
    // Verify healing was attempted
    expect(mockCtx.backend.healStep).toHaveBeenCalled();
    
    // Verify error response (should fall back to original error)
    expect(result.error).toBe('element_not_found');
    expect(result.healed).toBeUndefined();
  });
  
  it('should include healing badge in success response', async () => {
    // Mock element not found initially
    mockCtx.page.$.mockResolvedValue(null);
    
    // Mock successful healing
    mockCtx.backend.healStep.mockResolvedValue({
      selector: '#healed-button',
      confidence: 0.92,
      reason: 'Found by text content',
    });
    
    // Mock element found and clicked after healing
    const mockElement = {
      evaluate: jest.fn().mockResolvedValue(true),
      click: jest.fn().mockResolvedValue(undefined),
    };
    mockCtx.page.$
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(mockElement);
    
    // Execute the handler
    const result = await clickHandler(mockCmd, mockCtx);
    
    // Verify success response includes healing badge
    expect(result.message).toContain('🔧 Healed');
    expect(result.healed).toBe(true);
    expect(result.healingReason).toBe('Found by text content');
  });
});