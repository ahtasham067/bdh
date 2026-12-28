// The local Supabase stack's ports (docs/CI.md, "Supabase's ports"), checked by supabase-ports.test.ts
// (npm run ci:test). Linux gives outgoing connections a local port from 32768 to 60999
// (net.ipv4.ip_local_port_range), so a port of the stack inside that range can be held by an image pull
// or a download when `supabase start` binds it ("address already in use", now and then). Below the range
// the kernel never picks one; scripts/ci/supabase-ports-check.sh checks a runner's range in CI.

/** The first port of Linux's default ephemeral range. */
export const EPHEMERAL_START = 32768;

/** The sections whose ports the Supabase CLI binds on this computer (others name remote servers). */
const LOCAL_SECTIONS = new Set(['api', 'db', 'db.pooler', 'studio', 'local_smtp', 'analytics', 'edge_runtime']);

/** Every port this project's config sets, so a parser that stops matching fails instead of passing. */
export const EXPECTED_KEYS = [
  'api.port',
  'db.port',
  'db.shadow_port',
  'db.pooler.port',
  'studio.port',
  'local_smtp.port',
  'analytics.port',
  'edge_runtime.inspector_port',
];

/** The ports set (not commented) in the local sections of a supabase/config.toml, by `section.key`. */
export function localPorts(toml: string): Map<string, number> {
  const ports = new Map<string, number>();
  let section = '';
  for (const raw of toml.split('\n')) {
    const line = raw.replace(/#.*/, '').trim();
    const header = /^\[\[?([^\]]+)\]\]?$/.exec(line); // [table] or [[array of tables]]
    if (header) {
      section = header[1].trim();
      continue;
    }
    const setting = /^([a-z0-9_]*port)\s*=\s*(\d+)$/.exec(line);
    if (setting && LOCAL_SECTIONS.has(section)) ports.set(`${section}.${setting[1]}`, Number(setting[2]));
  }
  return ports;
}

/** What is wrong with the ports: one message each, none when they are safe. */
export function portProblems(ports: Map<string, number>, expected: string[] = EXPECTED_KEYS): string[] {
  const problems = expected.filter((key) => !ports.has(key)).map((key) => `${key} is not set`);
  const seen = new Map<number, string>();
  for (const [key, port] of ports) {
    if (port < 1024 || port >= EPHEMERAL_START) problems.push(`${key} = ${port} is not from 1024 to ${EPHEMERAL_START - 1}`);
    const other = seen.get(port);
    if (other) problems.push(`${key} = ${port} is also ${other}`);
    seen.set(port, key);
  }
  return problems;
}
