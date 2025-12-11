const fs = require('fs');
const path = require('path');

// Fix specific files with known issues
const fixes = [
  {
    file: path.join(__dirname, '../src/generated/src/models/MembershipRead.ts'),
    find: "'created_at': (new Date(json['created_at']), ",
    replace: "'created_at': new Date(json['created_at']),",
  },
  {
    file: path.join(__dirname, '../src/generated/src/models/TestVersionRead.ts'),
    find: /: \(new Date\(json\['[^']+'\]\),\s*$/gm,
    replace: ': new Date(json[\'$1\']),',
  }
];

// Fix files with expression errors (missing commas in object literals)
const filesToFix = [
  'MembershipRead.ts',
  'ScheduleRead.ts',
  'SuiteRunCreate.ts',
  'TestVersionRead.ts',
  'StepRead.ts',
  'BackendAppFeaturesRunsSchemasRunRequestPayload.ts',
  'MembershipUpdateRole.ts'
];

filesToFix.forEach(filename => {
  const filepath = path.join(__dirname, '../src/generated/src/models/', filename);

  if (fs.existsSync(filepath)) {
    let content = fs.readFileSync(filepath, 'utf8');

    // Fix incomplete Date constructor calls
    content = content.replace(/: \(new Date\(([^)]+)\),\s*$/gm, ': new Date($1),');

    // Fix missing commas in object literals
    // Look for lines that don't end with comma but have another property on next line
    content = content.replace(/([^,])\n(\s+)'([^']+)':/g, '$1,\n$2\'$3\':');

    // Fix cases where there's a closing parenthesis without proper syntax
    content = content.replace(/\),\s*\n(\s+)'([^']+)':/g, '),\n$1\'$2\':');

    // Fix FromJSON/ToJSON calls that are incomplete
    content = content.replace(/(\w+(?:FromJSON|ToJSON))\(([^)]+)\)\s*\n(\s+)'([^']+)':/g, '$1($2),\n$3\'$4\':');

    fs.writeFileSync(filepath, content);
    console.log(`Fixed ${filename}`);
  }
});

console.log('Done fixing specific issues');
