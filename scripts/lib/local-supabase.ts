import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export interface LocalSupabase {
  API_URL: string;
  DB_URL: string;
  PUBLISHABLE_KEY: string;
  SECRET_KEY: string;
}

/** Connection details of the stack started by `supabase start` in this repository. */
export function localSupabase(): LocalSupabase {
  const result = spawnSync('supabase', ['status', '-o', 'json'], { cwd: REPO_ROOT, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`supabase status failed (is the local stack running?): ${result.stderr}`);
  return JSON.parse(result.stdout) as LocalSupabase;
}
