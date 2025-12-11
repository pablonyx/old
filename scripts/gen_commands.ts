import fs from 'fs';
import path from 'path';
import yaml from 'yaml';
import prettier from 'prettier';

// Paths configuration
const SPEC_PATH = 'spec/steps_spec.yaml';
const OUT_TS_DIR = 'frontend/generated';
const OUT_PY_DIR = 'backend/generated';

/* ------------------------------------------------- *
 * 0) read once, reuse everywhere                   *
 * ------------------------------------------------- */
const spec = yaml.parse(fs.readFileSync(SPEC_PATH, 'utf8'));

/* helper */
function snakeToTitle(s) {return s.replace(/_/g,' ').replace(/\b\w/g,m=>m.toUpperCase());}

/* ------------------------------------------------- *
 * 1) generate meta.yaml for backend & UI           *
 * ------------------------------------------------- */

const metaOut = Object.entries<any>(spec)
  .filter(([k]) => k !== 'version')
  .map(([verb, def]) => {
    /* helper to normalise fields ------------------- */
    const normFields = Object.entries<any>(def.fields || {}).map(
      ([name, cfg]) => {
        /* enum(foo,bar) → ['foo','bar'] */
        const isEnum = cfg.type.startsWith('enum(');
        const values = isEnum
          ? cfg.type.slice(5, -1).split(',').map((v: string) => v.trim())
          : undefined;

        return {
          name,
          label: cfg.label ?? snakeToTitle(name),
          kind: cfg.ui                               // manual UI override wins
            ?? (isEnum        ? 'enum'
            :  cfg.type === 'boolean' ? 'boolean'
            :  cfg.type === 'number'  ? 'number'
            :                           'string'),
          required: !cfg.optional,
          /* ⚠️  new — drives dropdown options in the editor */
          options: values,
          showWhen: cfg.showWhen,  // Pass through conditional visibility
          placeholder: cfg.placeholder,  // Also include placeholder if present
          help: cfg.help,  // And help text if present
          supportsVariables: cfg.supportsVariables,  // Pass through variable support flag
        };
      }
    );

    return {
      id:   verb.toLowerCase(),   // ui id
      type: verb,                // DSL verb
      ...def.meta,               // title / description / …
      fields: normFields,        // ⬅️  what the editor will read
    };
  });

fs.mkdirSync('shared/steps', { recursive: true });
fs.mkdirSync('backend/shared/steps', { recursive: true });
fs.writeFileSync('shared/steps/meta.yaml', yaml.stringify(metaOut));
fs.writeFileSync('backend/shared/steps/meta.yaml', yaml.stringify(metaOut));

/* ------------------------------------------------- *
 * 2) generate json-schema from fields              *
 * ------------------------------------------------- */
const verbs = Object.keys(spec).filter(k=>k!=='version');
const schemaOut:any = {
  $schema:'https://json-schema.org/draft/2020-12/schema',
  title:'Test Step Schema',
  type:'object',
  /* keep the legacy lookup happy ⤵︎ */
  properties:{ type:{ enum: verbs } },
  oneOf:[]
};

for (const [verb, def] of Object.entries<any>(spec).filter(([k])=>k!=='version')) {
  const props:any = { type:{const:verb} };
  const req   = ['type'];                         // always require type
  for (const [name, cfg] of Object.entries<any>(def.fields||{})) {
    /* ---------- primitive vs enum ---------- */
    if (cfg.type.startsWith('enum(')) {                // <- new
      const values = cfg.type.slice(5, -1).split(',').map(s => s.trim());
      props[name] = { type: 'string', enum: values };
    } else {
      props[name] = { type: cfg.type };                // string | boolean | number
    }
    if (!cfg.optional) req.push(name);
    if (cfg.enum) props[name].enum = cfg.enum.split(/[, ]/);
    if (cfg.default!==undefined) props[name].default = cfg.default;
  }
  schemaOut.oneOf.push({ type:'object', properties:props, required:req });
}


fs.writeFileSync('shared/steps/schema.yaml', yaml.stringify(schemaOut));
fs.writeFileSync('backend/shared/steps/schema.yaml', yaml.stringify(schemaOut));

/* ------------------------------------------------- *
 * 3) Generate TypeScript types --------------------- *
 * ------------------------------------------------- */
const tsTypes: string[] = [];
for (const [verb, def] of Object.entries<any>(spec)) {
  if (verb === 'version') continue;
  const fields = def.fields ?? {};
  const fieldLines = Object
    .entries(fields)
    .map(([k, v]: any) => `  ${k}: ${v.type === 'boolean' ? 'boolean' : 'string'};`);
  tsTypes.push(`export interface ${verb}Action {\n  type: '${verb}';\n${fieldLines.join('\n')}\n}`);
}
const tsFile = [
  '// AUTO-GENERATED – do not edit',
  '/* eslint-disable */',
  tsTypes.join('\n\n'),
  '',
  'export type Action =\n  | ' + Object
    .keys(spec)
    .filter(k => k !== 'version')
    .map(k => `${k}Action`).join('\n  | '),
  ''
].join('\n');
fs.mkdirSync(OUT_TS_DIR, { recursive: true });
fs.writeFileSync(`${OUT_TS_DIR}/commandTypes.ts`, tsFile);

/* ------------------------------------------------- *
 * 4) Generate compile() helper --------------------- *
 * ------------------------------------------------- */
// Helper to remember DSL → runner mapping
const verbAlias: Record<string,string> = {};

// First pass: build verbAlias for all verbs
Object.entries<any>(spec)
  .filter(([k]) => k !== 'version')
  .forEach(([verb, def]) => {
    const runnerVerb =
      def.runnerVerb ??                // explicit override
      (def.compile && Array.isArray(def.compile) &&
       def.compile[0] &&
       typeof def.compile[0].type === 'string'
         ? def.compile[0].type.toUpperCase()
         : verb.toUpperCase());

    verbAlias[runnerVerb] = verb;      // e.g. GOTO -> NAVIGATE
  });

const compileCases = Object.entries<any>(spec)
  .filter(([k]) => k !== 'version')
  .filter(([verb, def]) => def.compile !== undefined) // Skip steps without compile section
  .map(([verb, def]) => {
    const compiled = JSON.stringify(def.compile, null, 2)
      .replace(/"\$([^"]+)"/g, (_, p1) => `action.${p1}`);
    return `    case '${verb}':\n      return ${compiled};`;
  }).join('\n');

const compileTs = `
  // AUTO-GENERATED – do not edit
  /* eslint-disable */
  import type { Action } from './commandTypes';

  export function compile(action: Action): any[] {
    switch (action.type) {
${compileCases}
      default:
        throw new Error(\`Unknown verb \${action}\`);
    }
  }
`;

// Format the TS code - using a synchronous approach for now
// In a more complete implementation, we would use prettier.format async API
fs.writeFileSync(`${OUT_TS_DIR}/compile.ts`, compileTs);

/* ------------------------------------------------- *
 * 4b) Emit alias map for the runner  -------------- *
 * ------------------------------------------------- */
fs.writeFileSync('runner/shared/verbAlias.json',
                 JSON.stringify(verbAlias, null, 2));

/* ------------------------------------------------- *
 * 9) Generate runner handler stub for NATURAL_LANGUAGE *
 * ------------------------------------------------- */
const NATURAL_LANG_HANDLER = `// AUTO-GENERATED stub for natural language execution
export const command = 'NATURAL_LANGUAGE_EXECUTE';

export async function handler(cmd, ctx) {
  // If step is already compiled, execute the compiled version
  if (cmd.isCompiled && cmd.compiledType && cmd.compiledPayload) {
    try {
      const compiledPayload = JSON.parse(cmd.compiledPayload);
      const compiledCmd = {
        ...cmd,
        type: cmd.compiledType.toLowerCase(),
        ...compiledPayload
      };

      // Get the handler for the compiled step type
      const compiledHandler = ctx.getHandler?.(cmd.compiledType);
      if (compiledHandler) {
        return await compiledHandler(compiledCmd, ctx);
      }
    } catch (err) {
      ctx.log('error', 'Failed to execute compiled natural language step', err.message);
      return { id: cmd.id, actionId: cmd.id, status: 'error', error: 'compilation_execution_failed' };
    }
  }

  // If not compiled, this should not happen in production runs
  ctx.log('error', 'Natural language step not compiled', cmd.description);
  return {
    id: cmd.id,
    actionId: cmd.id,
    status: 'error',
    error: 'natural_language_step_not_compiled',
    message: 'Natural language steps must be compiled in Studio mode before execution'
  };
}
`;

if (!fs.existsSync('runner/handlers/NATURAL_LANGUAGE_EXECUTE.js')) {
  fs.writeFileSync('runner/handlers/NATURAL_LANGUAGE_EXECUTE.js', NATURAL_LANG_HANDLER);
}

/* ------------------------------------------------- *
 * 5) Generate minimal Pydantic models -------------- *
 * ------------------------------------------------- */
const pyDecls = Object.entries<any>(spec)
  .filter(([k]) => k !== 'version')
  .map(([verb, def]) => {
    const fields = def.fields ?? {};
    const pyLines = Object
      .entries(fields)
      .map(([k, v]: any) => `    ${k}: ${v.type === 'boolean' ? 'bool' : 'str'}`);
    return `class ${verb}Command(BaseModel):\n    type: Literal['${verb}']\n${pyLines.join('\n')}\n`;
  }).join('\n');

const pyFile = [
  '# AUTO-GENERATED – do not edit',
  'from pydantic import BaseModel',
  'from typing import Literal',
  '',
  pyDecls,
  ''
].join('\n');
fs.mkdirSync(OUT_PY_DIR, { recursive: true });
fs.writeFileSync(`${OUT_PY_DIR}/command_models.py`, pyFile);

/* ------------------------------------------------- *
 * 5b) Generate Python compiler function ------------ *
 * ------------------------------------------------- */
const compileCasesPython = Object.entries<any>(spec)
  .filter(([k]) => k !== 'version')
  .filter(([verb, def]) => def.compile !== undefined) // Skip steps without compile section
  .map(([verb, def]) => {
    // Process the compiled output similar to TS, but format for Python
    const compiled = JSON.stringify(def.compile, null, 2)
      .replace(/"\$([^"]+)"/g, (_, p1) => `action["${p1}"]`);
    return `    if t == "${verb}":\n        return ${compiled}`;
  }).join('\n');

const pyCompilerFile = `# AUTO-GENERATED – do not edit
from typing import List, Dict, Any, Union

def compile(action: Dict[str, Any]) -> List[Dict[str, Any]]:
    """
    Compile a high-level step definition into a list of low-level runner commands.
    This is the Python equivalent of the TypeScript compile() function.

    Args:
        action: A dictionary representing a high-level step (e.g. {"type": "CLICK", ...})

    Returns:
        A list of low-level runner commands
    """
    t = action["type"]
${compileCasesPython}
    raise ValueError(f"Unknown verb {t}")
`;

fs.writeFileSync(`${OUT_PY_DIR}/compiler.py`, pyCompilerFile);

// Fix the typo in __innit__.py -> __init__.py and add imports
if (fs.existsSync(`${OUT_PY_DIR}/__innit__.py`)) {
  fs.renameSync(`${OUT_PY_DIR}/__innit__.py`, `${OUT_PY_DIR}/__init__.py`);
}

// Create or append to __init__.py
const initPy = `# AUTO-GENERATED – do not edit
from .compiler import compile  # re-export for convenience
`;
fs.writeFileSync(`${OUT_PY_DIR}/__init__.py`, initPy);

/* ------------------------------------------------- *
 * 6) Generate runner events typings ---------------- *
 * ------------------------------------------------- */
const runnerEventsTs = `// AUTO-GENERATED - do not edit
/* eslint-disable */

/**
 * Log event emitted by the runner
 */
export interface RunnerLog {
  event: 'log';
  level: string;
  message: string;
  ts: string;
  data?: any;
}

/**
 * Network event emitted by the runner
 */
export interface RunnerNetwork {
  event: 'network';
  phase: 'request' | 'response' | 'failed';
  url: string;
  method: string;
  status?: number;
  contentType?: string;
  error?: string;
  ts: string;
}

/**
 * Command execution result emitted by the runner
 */
export interface RunResult {
  event: 'command_status';
  actionId: string;
  status: 'passed' | 'error' | 'unknown_command';
  error?: string;
  store?: Record<string, string>;
  stored_vars?: Record<string, string>;
}

/**
 * Frame event emitted by the runner (video capture)
 */
export interface RunnerFrame {
  event: 'frame';
  data: string;  // base64 encoded image
  metadata?: {
    timestamp: number;
    width: number;
    height: number;
  };
}

/**
 * Union type of all runner events
 */
export type RunnerEvent = RunnerLog | RunnerNetwork | RunResult | RunnerFrame;
`;

fs.writeFileSync(`${OUT_TS_DIR}/runnerEvents.ts`, runnerEventsTs);

/* ------------------------------------------------- *
 * 7) Generate runner handler stubs ----------------- *
 * ------------------------------------------------- */
const HANDLER_DIR = 'runner/handlers';
for (const verb of Object.keys(spec).filter(k => k !== 'version')) {
  const file = `${HANDLER_DIR}/${verb}.js`;
  if (!fs.existsSync(file)) {
    fs.mkdirSync(HANDLER_DIR, { recursive: true });
    fs.writeFileSync(file, `// AUTO-GENERATED stub. Fill out and remove this header.
export const command = '${verb}';
export async function handler(cmd, ctx) {
  ctx.log('warn','${verb} handler not implemented');
  return { id: cmd.id, actionId: cmd.id, status:'error', error:'not_implemented' };
}
`);
  }
}

/* ------------------------------------------------- *
 * 8) (optional) emit stepsMeta.ts for offline UI   *
 * ------------------------------------------------- */
const stepsMetaTs =
  `// AUTO-GENERATED\nexport const stepsMeta = ${JSON.stringify(metaOut, null, 2)} as const;`;
fs.writeFileSync(`${OUT_TS_DIR}/stepsMeta.ts`, stepsMetaTs);
