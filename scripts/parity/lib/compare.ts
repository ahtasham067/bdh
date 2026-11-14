import type { Recording, Scenario } from './types.ts';

export type DiffKind = 'status' | 'type' | 'value' | 'missing' | 'extra' | 'length';

export interface Difference {
  path: string;
  kind: DiffKind;
  baseline?: unknown;
  candidate?: unknown;
}

export interface DiffOptions {
  /** Paths (e.g. `$.body.orders`) whose arrays are compared as sets. */
  unordered?: string[];
  /** Object keys the candidate may add without it counting as a difference. */
  allowExtraKeys?: string[];
}

export type Outcome = 'match' | 'expected' | 'diff' | 'missing' | 'skipped';

export interface ScenarioResult {
  suite: string;
  scenario: string;
  outcome: Outcome;
  reason?: string;
  differences: Difference[];
}

export function typeOf(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify((value as Record<string, unknown>)[key])}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value) ?? 'undefined';
}

/** Type-exact deep comparison: the string "150.0" and the number 150 are different values. */
export function diffValues(baseline: unknown, candidate: unknown, path = '$', options: DiffOptions = {}): Difference[] {
  const baselineType = typeOf(baseline);
  if (baselineType !== typeOf(candidate)) return [{ path, kind: 'type', baseline, candidate }];

  if (baselineType === 'array') {
    let left = baseline as unknown[];
    let right = candidate as unknown[];
    if (options.unordered?.includes(path)) {
      const byJson = (a: unknown, b: unknown) => stableStringify(a).localeCompare(stableStringify(b));
      left = [...left].sort(byJson);
      right = [...right].sort(byJson);
    }
    const differences: Difference[] = [];
    if (left.length !== right.length) differences.push({ path, kind: 'length', baseline: left.length, candidate: right.length });
    for (let i = 0; i < Math.min(left.length, right.length); i += 1) {
      differences.push(...diffValues(left[i], right[i], `${path}[${i}]`, options));
    }
    return differences;
  }

  if (baselineType === 'object') {
    const left = baseline as Record<string, unknown>;
    const right = candidate as Record<string, unknown>;
    const differences: Difference[] = [];
    for (const key of Object.keys(left)) {
      if (!(key in right)) differences.push({ path: `${path}.${key}`, kind: 'missing', baseline: left[key] });
      else differences.push(...diffValues(left[key], right[key], `${path}.${key}`, options));
    }
    for (const key of Object.keys(right)) {
      if (!(key in left) && !options.allowExtraKeys?.includes(key)) {
        differences.push({ path: `${path}.${key}`, kind: 'extra', candidate: right[key] });
      }
    }
    return differences;
  }

  return Object.is(baseline, candidate) ? [] : [{ path, kind: 'value', baseline, candidate }];
}

/** Compares two normalized recordings of the same scenario. */
export function compareRecordings(baseline: Recording, candidate: Recording, scenario?: Scenario): Difference[] {
  const options: DiffOptions = {
    unordered: scenario?.unordered,
    allowExtraKeys: scenario?.candidate?.allowExtraKeys,
  };
  const differences: Difference[] = [];
  if (baseline.error !== candidate.error) {
    differences.push({ path: '$.error', kind: 'value', baseline: baseline.error, candidate: candidate.error });
  }
  if (baseline.response.status !== candidate.response.status) {
    differences.push({ path: '$.status', kind: 'status', baseline: baseline.response.status, candidate: candidate.response.status });
  }
  if (baseline.response.bodyType !== candidate.response.bodyType) {
    differences.push({ path: '$.bodyType', kind: 'type', baseline: baseline.response.bodyType, candidate: candidate.response.bodyType });
  } else {
    differences.push(...diffValues(baseline.response.body, candidate.response.body, '$.body', options));
  }
  differences.push(...diffValues(baseline.response.headers, candidate.response.headers, '$.headers'));
  differences.push(...diffValues(baseline.emails ?? [], candidate.emails ?? [], '$.emails'));
  differences.push(...diffValues(baseline.db ?? {}, candidate.db ?? {}, '$.db', options));
  return differences;
}

export function classify(
  suite: string,
  scenarioId: string,
  baseline: Recording | undefined,
  candidate: Recording | undefined,
  scenario: Scenario | undefined,
): ScenarioResult {
  const base = { suite, scenario: scenarioId };
  if (!candidate && scenario?.candidate?.skip) return { ...base, outcome: 'skipped', reason: scenario.candidate.skip, differences: [] };
  if (!baseline || !candidate) {
    return { ...base, outcome: 'missing', reason: baseline ? 'no candidate recording' : 'no baseline recording', differences: [] };
  }
  const differences = compareRecordings(baseline, candidate, scenario);
  if (differences.length === 0) return { ...base, outcome: 'match', differences };
  if (scenario?.candidate?.expectedDiff) return { ...base, outcome: 'expected', reason: scenario.candidate.expectedDiff, differences };
  return { ...base, outcome: 'diff', differences };
}
