#!/usr/bin/env node

/**
 * Validates all step YAML files in the repo
 * Usage: node scripts/validate-steps.js
 */

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');
const glob = require('glob');
const chalk = require('chalk');

// Load schema validator
const { validateStep } = require('../runner/validator');

// Find all YAML files in shared/steps/examples
const yamlFiles = glob.sync(path.join(__dirname, '..', 'shared', 'steps', 'examples', '*.yaml'));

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
    const data = yaml.load(content);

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
