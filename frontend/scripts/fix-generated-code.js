const fs = require('fs');
const path = require('path');
const glob = require('glob');

// Find all TypeScript files in the generated directory
const files = glob.sync(path.join(__dirname, '../src/generated/**/*.ts'));

files.forEach(file => {
  let content = fs.readFileSync(file, 'utf8');

  // Fix FromJSON and ToJSON issues
  // Replace FromJSON(json['field']) with json['field']
  content = content.replace(/: FromJSON\(([^)]+)\)/g, ': $1');

  // Replace ToJSON(value['field']) with value['field']
  content = content.replace(/: ToJSON\(([^)]+)\)/g, ': $1');

  // Fix incomplete function calls like "RunTriggerFromJSON(json['trigger'], "
  // Look for pattern where function call ends with comma and newline
  content = content.replace(/: (\w+FromJSON)\(([^,)]+),\s*\n/gm, ': $1($2),\n');
  content = content.replace(/: (\w+ToJSON)\(([^,)]+),\s*\n/gm, ': $1($2),\n');

  // Write the fixed content back
  fs.writeFileSync(file, content);
});

console.log('Fixed generated code issues in', files.length, 'files');
