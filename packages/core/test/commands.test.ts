import { describe, expect, it } from 'vitest';
import { classifyCommand, detectTestCommand, parseTestOutput } from '../src/index';

describe('classifying shell commands', () => {
  it.each([
    ['ls -la src', 'inspect'],
    ['cat package.json', 'inspect'],
    ['echo "--- config ---"; cat tsconfig.json', 'inspect'],
    ['git status --short', 'inspect'],
    ['git diff --cached', 'inspect'],
    ['find . -name "*.py" 2>/dev/null', 'search'],
    ['rg "TODO" --type ts', 'search'],
    ['cd /repo && ls app', 'inspect'],
    ['node --version', 'inspect'],
    ['git commit -m "feat: add auth"', 'run'],
    ['mkdir -p build && touch build/out', 'run'],
    ['echo "hello" > out.txt', 'run'],
    ['npm run build', 'run'],
    ['pytest -q', 'test'],
    ['npm test', 'test'],
    ['cargo nextest run', 'test'],
  ])('reads %s as %s', (command, expected) => {
    expect(classifyCommand(command)).toBe(expected);
  });

  it('recognises the common test runners', () => {
    expect(detectTestCommand('python -m pytest tests/ -q')).toBe('pytest');
    expect(detectTestCommand('npx jest --coverage')).toBe('jest');
    expect(detectTestCommand('go test ./...')).toBe('go');
    expect(detectTestCommand('mvn -B test')).toBe('maven');
    expect(detectTestCommand('./gradlew test')).toBe('gradle');
    expect(detectTestCommand('git status')).toBeUndefined();
  });
});

describe('reading test output', () => {
  it('understands jest', () => {
    expect(parseTestOutput('Tests:       2 failed, 34 passed, 36 total')).toMatchObject({
      passed: 34,
      failed: 2,
    });
  });

  it('understands pytest in both its formats', () => {
    expect(parseTestOutput('===== 1 failed, 12 passed, 2 skipped in 3.45s =====')).toMatchObject({
      passed: 12,
      failed: 1,
      skipped: 2,
    });
    expect(parseTestOutput('.....  [100%]\n13 passed in 207.37s (0:03:27)')).toMatchObject({
      passed: 13,
      failed: 0,
      total: 13,
    });
  });

  it('understands cargo, go, rspec, mocha and dotnet', () => {
    expect(parseTestOutput('test result: FAILED. 12 passed; 1 failed; 0 ignored')).toMatchObject({
      passed: 12,
      failed: 1,
    });
    expect(parseTestOutput('--- PASS: TestA\n--- PASS: TestB\n--- FAIL: TestC')).toMatchObject({
      passed: 2,
      failed: 1,
    });
    expect(parseTestOutput('24 examples, 1 failure, 2 pending')).toMatchObject({
      passed: 21,
      failed: 1,
      skipped: 2,
    });
    expect(parseTestOutput('  12 passing (2s)\n  1 failing')).toMatchObject({
      passed: 12,
      failed: 1,
    });
    expect(parseTestOutput('Failed: 0, Passed: 12, Skipped: 1')).toMatchObject({
      passed: 12,
      failed: 0,
      skipped: 1,
    });
  });

  it('returns nothing when the output is not a test run', () => {
    expect(parseTestOutput('total 24\ndrwxr-xr-x  4 dev staff 128 Jan 1 09:00 .')).toBeUndefined();
    expect(parseTestOutput('')).toBeUndefined();
  });
});
