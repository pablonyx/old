#!/usr/bin/env node

/**
 * Generates TypeScript types from the shared step schema
 *
 * Usage:
 *   pnpm tsx scripts/gen-step-types.ts
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import YAML from 'js-yaml';
import { compile } from 'json-schema-to-typescript';

// Get current directory (equivalent to __dirname in CommonJS)
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Paths
const SCHEMA_PATH = path.resolve(__dirname, '..', 'shared', 'steps', 'schema.yaml');
const META_PATH = path.resolve(__dirname, '..', 'shared', 'steps', 'meta.yaml');
const OUTPUT_DIR = path.resolve(__dirname, '..', 'frontend', 'src', 'shared', 'models');
const TYPES_OUTPUT = path.join(OUTPUT_DIR, 'Step.ts');
const META_OUTPUT = path.join(OUTPUT_DIR, 'StepMeta.ts');

// Ensure output directory exists
if (!fs.existsSync(OUTPUT_DIR)) {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
}

async function main() {
  try {
    // Read schema file
    const schemaYaml = fs.readFileSync(SCHEMA_PATH, 'utf8');
    const schema = YAML.load(schemaYaml) as Record<string, any>;

    // Remove $schema property for json-schema-to-typescript compatibility
    delete schema.$schema;

    // Read metadata file
    const metaYaml = fs.readFileSync(META_PATH, 'utf8');
    const meta = YAML.load(metaYaml) as Array<Record<string, any>>;

    // Generate TypeScript types from schema
    const types = await compile(schema, 'Step', {
      bannerComment: '',
      style: {
        singleQuote: true,
        semi: true,
        printWidth: 100,
        tabWidth: 2,
        trailingComma: 'all',
      },
    });

    // Generate ActionType enum
    const actionTypes = schema.properties.type.enum;
    const actionTypeEnum = `export type ActionType = ${actionTypes.map((t: string) => `'${t}'`).join(' | ')};\n\n`;

    // Generate Step metadata interface and constant
    const metaInterface = `export interface StepMeta {
  id: string;
  type: ActionType;
  title: string;
  description: string;
  category: string;
}\n\n`;

    // Generate export of metadata as a constant
    const metaExport = `export const STEP_META: StepMeta[] = ${JSON.stringify(meta, null, 2)};\n`;

    // Write the TypeScript types file
    fs.writeFileSync(TYPES_OUTPUT, `${actionTypeEnum}${types}`);
    console.log(`✅ Generated types: ${TYPES_OUTPUT}`);

    // Write the metadata file
    fs.writeFileSync(META_OUTPUT, `import { ActionType } from './Step';\n\n${metaInterface}${metaExport}`);
    console.log(`✅ Generated metadata: ${META_OUTPUT}`);

  } catch (error) {
    console.error('Error generating types:', error);
    process.exit(1);
  }
}

main();
