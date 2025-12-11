const fs = require('fs');
const path = require('path');

const files = [
  'ScheduleRead.ts',
  'SuiteRunCreate.ts',
  'TestVersionRead.ts'
];

files.forEach(filename => {
  const filepath = path.join(__dirname, '../src/generated/src/models/', filename);

  if (fs.existsSync(filepath)) {
    let content = fs.readFileSync(filepath, 'utf8');

    // Fix toISOString calls with extra parenthesis
    content = content.replace(/: \(\(([^)]+)\)\.toISOString\(\),\s*/g, ': ($1).toISOString(),');

    // Fix toISOString calls missing closing parenthesis
    content = content.replace(/: \(\(([^)]+) as any\)\.toISOString\(\),\s*/g, ': ($1 as any).toISOString(),');

    // Fix any remaining syntax issues
    content = content.replace(/,\s*\n(\s+)\}/g, '\n$1}');

    fs.writeFileSync(filepath, content);
    console.log(`Fixed ${filename}`);
  }
});

console.log('Done fixing toISOString issues');
