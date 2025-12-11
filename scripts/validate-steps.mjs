#!/usr/bin/env node

/**
 * Validates all step YAML files in the repo
 * Usage: node scripts/validate-steps.mjs
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
let parse;
try {
  ({ parse } = await import('yaml'));
} catch {
  try {
    const jsYaml = await import('js-yaml');
    parse = jsYaml.load;
  } catch {
    console.warn('YAML parser not available, skipping validation');
    process.exit(0);
  }
}
let chalk;
try {
  chalk = await import('chalk');
  chalk = chalk.default || chalk;
} catch {
  chalk = { blue: (s) => s, red: (s) => s, green: (s) => s, bold: (s) => s };
}

let Ajv, addFormats;
try {
  Ajv = (await import('ajv')).default;
  addFormats = (await import('ajv-formats')).default;
} catch {
  console.warn('AJV not available, skipping validation');
  process.exit(0);
}

// Get current directory (equivalent to __dirname in CommonJS)
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load schema
const schemaPath = path.resolve(__dirname, '..', 'shared', 'steps', 'schema.yaml');
const schemaContent = fs.readFileSync(schemaPath, 'utf8');
const schema = parse(schemaContent);

// Remove the $schema reference for AJV compatibility
delete schema.$schema;

// Create validator
const ajv = new Ajv({
  allErrors: true,
  strict: false
});
addFormats(ajv);
const validate = ajv.compile(schema);

// Validator function
function validateStep(step) {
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

// Find all YAML files in shared/steps/examples
const examplesDir = path.join(__dirname, '..', 'shared', 'steps', 'examples');
const yamlFiles = fs
  .readdirSync(examplesDir)
  .filter((f) => f.endsWith('.yaml'))
  .map((f) => path.join(examplesDir, f));

// Add any other directories with test YAML files
const otherYamlFiles = [
  // Add other paths here when used in tests
  // e.g., path.join(__dirname, '..', 'backend', 'tests', 'fixtures', '*.yaml'),
];

// Track validation results
let totalFiles = 0;
let validFiles = 0;
let invalidFiles = 0;

// Function to validate a YAML file
function validateFile(filePath) {
  totalFiles++;
  console.log(chalk.blue(`Validating ${path.relative(process.cwd(), filePath)}`));

  try {
    // Read and parse YAML
    const content = fs.readFileSync(filePath, 'utf8');
    const data = parse(content);

    // Each file should have a steps array
    if (!data.steps || !Array.isArray(data.steps)) {
      console.error(chalk.red('  Error: File does not contain a steps array'));
      invalidFiles++;
      return;
    }

    // Validate each step
    let hasErrors = false;
    data.steps.forEach((step, index) => {
      const result = validateStep(step);

      if (!result.valid) {
        hasErrors = true;
        console.error(chalk.red(`  Error in step ${index + 1}:`));
        result.errors.forEach(err => {
          console.error(chalk.red(`    - ${err}`));
        });
      }
    });

    if (hasErrors) {
      invalidFiles++;
    } else {
      validFiles++;
      console.log(chalk.green('  ✓ Valid'));
    }
  } catch (error) {
    console.error(chalk.red(`  Error parsing file: ${error.message}`));
    invalidFiles++;
  }
}

// Validate all files
[...yamlFiles, ...otherYamlFiles].forEach(validateFile);

// Print summary
console.log('\n' + chalk.bold('Validation Summary:'));
console.log(`Total files:  ${totalFiles}`);
console.log(`Valid files:  ${chalk.green(validFiles)}`);
console.log(`Invalid files: ${chalk.red(invalidFiles)}`);

// Exit with error code if any files are invalid
process.exit(invalidFiles > 0 ? 1 : 0);
