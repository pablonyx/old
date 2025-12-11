const fs = require('fs');
const path = require('path');
const glob = require('glob');

// Find all TypeScript files in the generated directory
const files = glob.sync(path.join(__dirname, '../src/generated/**/*.ts'));

let totalFixed = 0;

files.forEach(file => {
  let content = fs.readFileSync(file, 'utf8');
  let originalContent = content;

  // Fix 1: Remove FromJSON/ToJSON wrapper functions
  content = content.replace(/: FromJSON\(([^)]+)\)/g, ': $1');
  content = content.replace(/: ToJSON\(([^)]+)\)/g, ': $1');

  // Fix 2: Fix incomplete Date constructor calls
  content = content.replace(/: \(new Date\(([^)]+)\),\s*$/gm, ': new Date($1),');
  content = content.replace(/: \(new Date\(([^)]+)\),\s*,/g, ': new Date($1),');

  // Fix 3: Fix toISOString calls with extra comma
  content = content.replace(/: \(\(([^)]+)\)\.toISOString\(\)\),\s*,/g, ': ($1).toISOString(),');

  // Fix 4: Fix object literals with extra comma after opening brace
  content = content.replace(/return \{,/g, 'return {');

  // Fix 5: Fix missing commas between object properties
  content = content.replace(/([^,\s])\n(\s+)'([^']+)':/g, '$1,\n$2\'$3\':');

  // Fix 6: Fix function calls that are incomplete (missing closing paren)
  content = content.replace(/(\w+(?:FromJSON|ToJSON))\(([^,)]+),\s*\n/gm, '$1($2),\n');

  // Fix 7: Remove trailing commas in function calls
  content = content.replace(/,\s*\)/g, ')');

  // Fix 8: Fix double commas
  content = content.replace(/,\s*,/g, ',');

  // Fix 9: Fix empty expression issues
  content = content.replace(/\(\),/g, '(),');

  // Fix 10: Clean up any remaining syntax issues with return statements
  content = content.replace(/return \{\s*,/g, 'return {');

  if (content !== originalContent) {
    fs.writeFileSync(file, content);
    totalFixed++;
  }
});

console.log(`Fixed ${totalFixed} files out of ${files.length} total files`);
