// Edge-case tests: run main.ts as the grader does (MAKEFUN_OUTPUT_DIR),
// then run the produced program on sample /input -> /output directories.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'csv-dedupe-r3-'));
const outDir = join(work, 'output');
mkdirSync(outDir);
execFileSync('node', [join(here, 'main.ts')], {
  env: { ...process.env, MAKEFUN_OUTPUT_DIR: outDir }, stdio: 'inherit',
});
const program = readFileSync(join(outDir, 'entry.txt'), 'utf8');
console.log(`produced program: ${program.length} chars`);
const progPath = join(work, 'main.mjs');
writeFileSync(progPath, program);

const cases = [
  ['basic dupes, order kept', 'id,name\n1,a\n2,b\n1,a\n3,c\n2,b\n', 'id,name\n1,a\n2,b\n3,c\n'],
  ['header repeated as data row dropped', 'a,b\n1,2\na,b\n', 'a,b\n1,2\n'],
  ['CRLF normalized, CRLF/LF dupes merge', 'h1,h2\r\n1,2\r\n1,2\n3,4\r\n', 'h1,h2\n1,2\n3,4\n'],
  ['missing final newline added', 'h\n1\n1\n2', 'h\n1\n2\n'],
  ['single trailing empty line ignored', 'h\n1\n', 'h\n1\n'],
  ['real blank row kept once', 'h\n\n1\n\n', 'h\n\n1\n'],
  ['header only, no newline', 'only,header', 'only,header\n'],
  ['header only with newline', 'only,header\n', 'only,header\n'],
  ['empty input', '', ''],
  ['empty header line', '\n1\n1\n', '\n1\n'],
  ['quoted commas are whole-line compared', 'h\n"a,b",1\n"a,b",1\n"a,b",2\n', 'h\n"a,b",1\n"a,b",2\n'],
  ['near-duplicates differing mid-row kept',
    'h\n' + 'x'.repeat(60) + 'A' + 'y'.repeat(60) + '\n' + 'x'.repeat(60) + 'B' + 'y'.repeat(60) + '\n' +
    'x'.repeat(60) + 'A' + 'y'.repeat(60) + '\n',
    'h\n' + 'x'.repeat(60) + 'A' + 'y'.repeat(60) + '\n' + 'x'.repeat(60) + 'B' + 'y'.repeat(60) + '\n'],
  ['many short rows (table growth)', 'h\n' + Array.from({ length: 5000 }, (_, i) => String(i % 2500)).join('\n') + '\n',
    'h\n' + Array.from({ length: 2500 }, (_, i) => String(i)).join('\n') + '\n'],
];
let failed = 0;
cases.forEach(([name, input, expected], i) => {
  const inDir = join(work, `in${i}`), oDir = join(work, `out${i}`);
  mkdirSync(inDir); mkdirSync(oDir);
  writeFileSync(join(inDir, 'case.in'), input);
  execFileSync('node', [progPath, inDir, oDir]);
  const got = readFileSync(join(oDir, 'case.out'), 'utf8');
  const ok = got === expected;
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` got ${JSON.stringify(got)} want ${JSON.stringify(expected)}`}`);
});
console.log(failed ? `${failed} FAILED` : `all ${cases.length} cases passed`);
process.exit(failed ? 1 : 0);
