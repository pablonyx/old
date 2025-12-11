const fs = require('fs');
const path = require('path');
const glob = require('glob');

// Find all TypeScript files in the generated directory
const files = glob.sync(path.join(__dirname, '../src/generated/**/*.ts'));

let totalFixes = 0;

files.forEach(file => {
  let content = fs.readFileSync(file, 'utf8');
  let originalContent = content;

  // Fix FromJSON and ToJSON issues
  // Replace FromJSON(json['field']) with json['field']
  content = content.replace(/: FromJSON\(([^)]+)\)/g, ': $1');

  // Replace ToJSON(value['field']) with value['field']
  content = content.replace(/: ToJSON\(([^)]+)\)/g, ': $1');

  // Fix incomplete function calls with missing closing parenthesis
  // Pattern: functionName(arg, \n
  content = content.replace(/(\w+(?:FromJSON|ToJSON))\(([^,)]+),\s*\n/gm, '$1($2),\n');

  // Fix missing commas after function calls
  // Look for patterns like: FunctionFromJSON(json['field'])\n        'nextField'
  content = content.replace(/(\w+(?:FromJSON|ToJSON))\(([^)]+)\)\s*\n(\s*)'([^']+)':/gm, '$1($2),\n$3\'$4\':');

  // Fix patterns where there's no comma between object properties
  // Pattern: property: value\n        'nextProperty':
  content = content.replace(/: ([^,\n]+)\n(\s*)'([^']+)':/gm, ': $1,\n$2\'$3\':');

  // Fix specific case of enum default values
  content = content.replace(/(\w+)\s*\|\s*null;$/gm, '$1 | null;');

  if (content !== originalContent) {
    fs.writeFileSync(file, content);
    totalFixes++;
  }
});

console.log(`Fixed generated code issues in ${totalFixes} files out of ${files.length} total files`);
