/**
 * Step validator for the runner
 * Uses Ajv to validate steps against the shared schema
 */
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');
const Ajv = require('ajv');
const addFormats = require('ajv-formats');

// Load schema from the shared directory
const schemaPath = path.resolve(__dirname, '..', 'shared', 'steps', 'schema.yaml');
const schema = yaml.load(fs.readFileSync(schemaPath, 'utf8'));

// Create validator
const ajv = new Ajv({ allErrors: true });
addFormats(ajv);
const validate = ajv.compile(schema);

/**
 * Validates a step against the schema
 *
 * @param {Object} step - Step object to validate
 * @returns {Object} - { valid: boolean, errors: string[] }
 */
function validateStep(step) {
  // Special validation for Natural Language steps
  if (step.type === 'NATURAL_LANGUAGE' || step.type === 'natural_language' || step.type === 'NATURAL_LANGUAGE_EXECUTE') {
    // Check if it's compiled
    if (!step.isCompiled) {
      return {
        valid: false,
        errors: ['Natural Language steps must be compiled before execution. Please compile this step in Studio mode.']
      };
    }

    // Check for required compilation data
    if (!step.compiledType || !step.compiledPayload) {
      return {
        valid: false,
        errors: ['Compiled Natural Language step missing required compilation data (compiledType or compiledPayload)']
      };
    }

    // Validate that compiledPayload is valid JSON if it's a string
    if (typeof step.compiledPayload === 'string') {
      try {
        JSON.parse(step.compiledPayload);
      } catch (e) {
        return {
          valid: false,
          errors: ['Compiled Natural Language step has invalid compiledPayload JSON']
        };
      }
    }
  }

  // Continue with standard validation
  const valid = validate(step);

  if (valid) {
    return { valid: true, errors: [] };
  }

  // Format errors for better readability
  const errors = (validate.errors || []).map(err => {
    const path = err.instancePath || '';
    const property = err.params.missingProperty || err.params.additionalProperty || '';
    const message = err.message || 'Invalid schema';

    return `${path}${property ? '/' + property : ''}: ${message}`;
  });

  return { valid: false, errors };
}

// Create a dispatcher map for action types
const actionHandlers = {
  // This will be filled by the agent.js
};

/**
 * Registers a handler for a specific action type
 *
 * @param {string} actionType - The action type (e.g., 'CLICK', 'TYPE')
 * @param {Function} handler - Function to handle this action type
 */
function registerHandler(actionType, handler) {
  actionHandlers[actionType] = handler;
}

/**
 * Gets the handler for a specific action type
 *
 * @param {string} actionType - The action type
 * @returns {Function|null} - The handler function or null if not found
 */
function getHandler(actionType) {
  return actionHandlers[actionType] || null;
}

module.exports = {
  validateStep,
  registerHandler,
  getHandler,
  schema,
};
