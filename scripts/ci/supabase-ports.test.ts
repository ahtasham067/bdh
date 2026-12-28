import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, test } from 'node:test';
import { EPHEMERAL_START, localPorts, portProblems } from './supabase-ports.ts';

const read = (file: string) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');

describe("the local Supabase stack's ports", () => {
  test('every port of supabase/config.toml is set, unique and below the ephemeral range', () => {
    assert.deepEqual(portProblems(localPorts(read('supabase/config.toml'))), []);
  });

  test(".env.example's SUPABASE_URL is the stack's API", () => {
    const url = /^SUPABASE_URL=(.*)$/m.exec(read('.env.example'))?.[1];
    assert.ok(url, '.env.example has SUPABASE_URL');
    assert.equal(Number(new URL(url).port), localPorts(read('supabase/config.toml')).get('api.port'));
  });

  test('a port in the ephemeral range, a repeated one or a missing one fails', () => {
    const toml = ['[api]', 'port = 40000', '[db]', 'port = 26422', 'shadow_port = 26422'].join('\n');
    assert.deepEqual(portProblems(localPorts(toml), ['api.port', 'db.port', 'db.shadow_port', 'studio.port']), [
      'studio.port is not set',
      `api.port = 40000 is not from 1024 to ${EPHEMERAL_START - 1}`,
      'db.shadow_port = 26422 is also db.port',
    ]);
  });

  test('comments and the ports of remote servers are not read', () => {
    const toml = ['[api]', '# port = 40000', 'port = 26421 # the API', '[auth.email.smtp]', 'port = 587', '[local_smtp]', '# pop3_port = 26426'].join('\n');
    assert.deepEqual([...localPorts(toml)], [['api.port', 26421]]);
  });

  test('an array of tables ends the section before it', () => {
    const toml = ['[analytics]', 'port = 26427', '[[remote.hosts]]', 'port = 40000'].join('\n');
    assert.deepEqual([...localPorts(toml)], [['analytics.port', 26427]]);
  });
});

describe("CI's check of the runner's ephemeral range (supabase-ports-check.sh)", () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'supabase-ports-'));
  const script = fileURLToPath(new URL('./supabase-ports-check.sh', import.meta.url));
  const run = (range: string, config = fileURLToPath(new URL('../../supabase/config.toml', import.meta.url))) => {
    const rangeFile = path.join(dir, 'range');
    writeFileSync(rangeFile, `${range}\n`);
    const result = spawnSync('bash', [script], { encoding: 'utf8', env: { ...process.env, EPHEMERAL_RANGE_FILE: rangeFile, SUPABASE_CONFIG: config } });
    return { status: result.status, output: result.stdout + result.stderr };
  };

  test("passes with Linux's default range", () => {
    const { status, output } = run('32768\t60999');
    assert.equal(status, 0, output);
    assert.match(output, /The highest Supabase port: 26429\./);
  });

  test('fails with an annotation when the range reaches the ports', () => {
    const { status, output } = run('20000\t60999');
    assert.equal(status, 1);
    assert.match(output, /::error title=Supabase's ports in the ephemeral range::/);
  });

  test('reads only local, uncommented ports, as the parser does, and fails when it finds none', () => {
    const config = path.join(dir, 'config.toml');
    writeFileSync(
      config,
      ['[api]', '  port = 26421 # the API', '# port = 50000', '[auth.email.smtp]', 'port = 50000', '[[remote.hosts]]', 'port = 50000'].join('\n'),
    );
    assert.match(run('32768\t60999', config).output, /The highest Supabase port: 26421\./);
    writeFileSync(config, '[auth.email.smtp]\nport = 587\n');
    assert.equal(run('32768\t60999', config).status, 1);
  });
});
