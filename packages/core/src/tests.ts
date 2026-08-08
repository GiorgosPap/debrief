import type { TestOutcome } from './types.js';

interface Runner {
  framework: string;
  pattern: RegExp;
}

/**
 * Recognising a test run from the command line alone is what lets the timeline
 * say "Testing" instead of "Running a shell command".
 */
const RUNNERS: Runner[] = [
  { framework: 'jest', pattern: /\bjest\b/ },
  { framework: 'vitest', pattern: /\bvitest\b/ },
  { framework: 'mocha', pattern: /\bmocha\b/ },
  { framework: 'pytest', pattern: /\bpytest\b|python3?\s+-m\s+pytest/ },
  { framework: 'unittest', pattern: /python3?\s+-m\s+unittest/ },
  { framework: 'tox', pattern: /^\s*tox\b/ },
  { framework: 'go', pattern: /\bgo\s+test\b/ },
  { framework: 'cargo', pattern: /\bcargo\s+(test|nextest)\b/ },
  { framework: 'maven', pattern: /\bmvn\b[^|;]*\b(test|verify)\b/ },
  { framework: 'gradle', pattern: /\bgradlew?\b[^|;]*\btest\b/ },
  { framework: 'rspec', pattern: /\brspec\b/ },
  { framework: 'phpunit', pattern: /\bphpunit\b/ },
  { framework: 'dotnet', pattern: /\bdotnet\s+test\b/ },
  { framework: 'ctest', pattern: /\bctest\b/ },
  { framework: 'npm', pattern: /\b(npm|pnpm|yarn|bun)\s+(run\s+)?tests?\b/ },
  { framework: 'make', pattern: /\bmake\s+tests?\b/ },
];

/** Returns the framework name when `command` looks like a test invocation. */
export function detectTestCommand(command: string): string | undefined {
  const normalized = command.replace(/\s+/g, ' ').trim();
  for (const runner of RUNNERS) {
    if (runner.pattern.test(normalized)) return runner.framework;
  }
  return undefined;
}

function outcome(
  framework: string,
  passed: number,
  failed: number,
  skipped: number,
): TestOutcome {
  return { framework, passed, failed, skipped, total: passed + failed + skipped };
}

function num(value: string | undefined): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Best-effort extraction of pass/fail counts from runner output.
 *
 * Each runner prints its own summary dialect, so this tries the specific
 * formats first and only then falls back to loose keyword counting.
 */
export function parseTestOutput(output: string, framework = 'tests'): TestOutcome | undefined {
  if (!output) return undefined;
  const text = stripAnsi(output);

  // jest / vitest: "Tests: 2 failed, 34 passed, 36 total"
  const jest = /Tests:?\s+([^\n]*?)(?:\n|$)/i.exec(text);
  if (jest?.[1] && /(passed|failed)/i.test(jest[1])) {
    const line = jest[1];
    const passed = num(/(\d+)\s+passed/i.exec(line)?.[1]);
    const failed = num(/(\d+)\s+failed/i.exec(line)?.[1]);
    const skipped =
      num(/(\d+)\s+skipped/i.exec(line)?.[1]) + num(/(\d+)\s+todo/i.exec(line)?.[1]);
    if (passed + failed + skipped > 0) return outcome(framework, passed, failed, skipped);
  }

  // pytest, including the bare `-q` form: "13 passed in 207.37s (0:03:27)"
  const quiet = [...text.split('\n')]
    .reverse()
    .find(
      (line) =>
        /\b\d+\s+(passed|failed|errors?)\b/i.test(line) && /\bin\s+\d+(\.\d+)?\s*s\b/i.test(line),
    );
  if (quiet) {
    const passed = num(/(\d+)\s+passed/i.exec(quiet)?.[1]);
    const failed =
      num(/(\d+)\s+failed/i.exec(quiet)?.[1]) + num(/(\d+)\s+errors?\b/i.exec(quiet)?.[1]);
    const skipped =
      num(/(\d+)\s+skipped/i.exec(quiet)?.[1]) + num(/(\d+)\s+deselected/i.exec(quiet)?.[1]);
    if (passed + failed + skipped > 0) return outcome(framework, passed, failed, skipped);
  }

  // pytest, decorated form: "===== 1 failed, 12 passed, 2 skipped in 3.45s ====="
  const pytest = /=+\s*([^=\n]*\b(?:passed|failed|error)\b[^=\n]*?)\s*(?:in\s[\d.]+s\s*)?=+/i.exec(
    text,
  );
  if (pytest?.[1]) {
    const line = pytest[1];
    const passed = num(/(\d+)\s+passed/i.exec(line)?.[1]);
    const failed =
      num(/(\d+)\s+failed/i.exec(line)?.[1]) + num(/(\d+)\s+errors?\b/i.exec(line)?.[1]);
    const skipped =
      num(/(\d+)\s+skipped/i.exec(line)?.[1]) + num(/(\d+)\s+deselected/i.exec(line)?.[1]);
    if (passed + failed + skipped > 0) return outcome(framework, passed, failed, skipped);
  }

  // cargo: "test result: FAILED. 12 passed; 1 failed; 0 ignored"
  const cargo = /test result:\s*\w+\.\s*([^\n]*)/i.exec(text);
  if (cargo?.[1]) {
    const line = cargo[1];
    const passed = num(/(\d+)\s+passed/i.exec(line)?.[1]);
    const failed = num(/(\d+)\s+failed/i.exec(line)?.[1]);
    const skipped = num(/(\d+)\s+ignored/i.exec(line)?.[1]);
    if (passed + failed + skipped > 0) return outcome(framework, passed, failed, skipped);
  }

  // rspec: "24 examples, 1 failure, 2 pending"
  const rspec = /(\d+)\s+examples?,\s*(\d+)\s+failures?(?:,\s*(\d+)\s+pending)?/i.exec(text);
  if (rspec) {
    const total = num(rspec[1]);
    const failed = num(rspec[2]);
    const skipped = num(rspec[3]);
    return outcome(framework, Math.max(total - failed - skipped, 0), failed, skipped);
  }

  // dotnet: "Failed: 0, Passed: 12, Skipped: 1"
  const dotnet = /Failed:\s*(\d+),\s*Passed:\s*(\d+)(?:,\s*Skipped:\s*(\d+))?/i.exec(text);
  if (dotnet) {
    return outcome(framework, num(dotnet[2]), num(dotnet[1]), num(dotnet[3]));
  }

  // mocha: "12 passing" / "2 failing"
  const passing = /(\d+)\s+passing/i.exec(text);
  const failing = /(\d+)\s+failing/i.exec(text);
  if (passing || failing) {
    const pending = /(\d+)\s+pending/i.exec(text);
    return outcome(framework, num(passing?.[1]), num(failing?.[1]), num(pending?.[1]));
  }

  // go: per-test PASS/FAIL markers
  const goPass = text.match(/^\s*--- PASS:/gm)?.length ?? 0;
  const goFail = text.match(/^\s*--- FAIL:/gm)?.length ?? 0;
  const goSkip = text.match(/^\s*--- SKIP:/gm)?.length ?? 0;
  if (goPass + goFail + goSkip > 0) return outcome(framework, goPass, goFail, goSkip);

  return undefined;
}

export function stripAnsi(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\u001B\[[0-9;]*[A-Za-z]/g, '');
}

export function emptyOutcome(): TestOutcome {
  return { framework: 'tests', passed: 0, failed: 0, skipped: 0, total: 0 };
}

export function mergeOutcomes(a: TestOutcome, b: TestOutcome): TestOutcome {
  return {
    framework: a.total > 0 ? a.framework : b.framework,
    passed: a.passed + b.passed,
    failed: a.failed + b.failed,
    skipped: a.skipped + b.skipped,
    total: a.total + b.total,
  };
}
