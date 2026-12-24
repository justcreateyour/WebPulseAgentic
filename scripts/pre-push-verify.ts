/**
 * WebPulse Pre-Push Verification Runner (Safe / Non-Destructive)
 * Runs local typecheck, unit tests, Tier 1 regression, and smoke checks in order.
 */
import { spawnSync } from 'node:child_process';

interface Step {
  name: string;
  cmd: string;
  args: string[];
}

const steps: Step[] = [
  { name: 'TypeScript check (tsc --noEmit)', cmd: 'npx', args: ['tsc', '--noEmit'] },
  { name: 'Unit tests (wikiParser + realityCheck)', cmd: 'node', args: ['--import', 'tsx', '--test', 'src/utils/wikiParser.test.ts', 'src/utils/realityCheck.test.ts'] },
  { name: 'Tier 1 regression test', cmd: 'npx', args: ['tsx', 'scripts/regression-test.ts'] },
  { name: 'Smoke test', cmd: 'npx', args: ['tsx', 'scripts/smoke-test.ts'] },
];

let failedCount = 0;

console.log('═══ WebPulse Pre-Push Verification ═══');
for (const step of steps) {
  console.log(`\n▶ ${step.name}`);
  const res = spawnSync(step.cmd, step.args, { stdio: 'inherit', shell: false });
  if (res.status === 0) {
    console.log(`  ✔ PASSED: ${step.name}`);
  } else {
    failedCount++;
    console.log(`  ✖ FAILED (code=${res.status ?? 'unknown'}): ${step.name}`);
  }
}

console.log('\n═══ Pre-Push Summary ═══');
console.log(`Total steps: ${steps.length} | Failed: ${failedCount}`);
process.exitCode = failedCount > 0 ? 1 : 0;
