#!/usr/bin/env bash
# CI check (docs/CI.md, "Supabase's ports"), run by the database, smoke and end-to-end jobs before
# `supabase start`: the runner's ephemeral port range (net.ipv4.ip_local_port_range, from which the kernel
# gives outgoing connections their local port) must start above every port the local stack binds, or an
# image pull or a download can hold one of them when the stack starts. It reads the ports as
# scripts/ci/supabase-ports.ts does: set, not commented, in the sections bound on this computer.
# EPHEMERAL_RANGE_FILE and SUPABASE_CONFIG are for its test (scripts/ci/supabase-ports.test.ts).
set -euo pipefail

range_file=${EPHEMERAL_RANGE_FILE:-/proc/sys/net/ipv4/ip_local_port_range}
config=${SUPABASE_CONFIG:-supabase/config.toml}

read -r low high < "$range_file"
top=$(awk '
  { line = $0; sub(/#.*/, "", line) }
  line ~ /^[[:space:]]*\[/ { section = line; gsub(/^[[:space:]]*\[+|\]+[[:space:]]*$/, "", section); next }
  section ~ /^(api|db|db\.pooler|studio|local_smtp|analytics|edge_runtime)$/ && line ~ /^[[:space:]]*[a-z0-9_]*port[[:space:]]*=[[:space:]]*[0-9]+[[:space:]]*$/ {
    sub(/^[^=]*=[[:space:]]*/, "", line)
    if (line + 0 > top) top = line + 0
  }
  END { if (top) print top }
' "$config")

echo "Ephemeral ports: $low-$high. The highest Supabase port: ${top:-none found}."
if [ -z "$top" ] || [ "$top" -ge "$low" ]; then
  echo "::error title=Supabase's ports in the ephemeral range::The runner gives outgoing connections $low-$high and $config uses up to ${top:-no readable port} (docs/CI.md, \"Supabase's ports\")."
  exit 1
fi
