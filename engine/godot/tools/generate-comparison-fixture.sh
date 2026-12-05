#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
workspace_root="$(cd "$script_dir/../../.." && pwd)"

if [[ $# -ne 1 ]]; then
  printf 'Usage: npm run engine:fixture:generate -- <baseline-source-root>\n' >&2
  exit 64
fi

baseline_root="$(cd "$1" && pwd)"
if [[ ! -f "$baseline_root/tsconfig.base.json" ]]; then
  printf 'Baseline source root has no tsconfig.base.json: %s\n' "$baseline_root" >&2
  exit 66
fi

exec node "$workspace_root/node_modules/tsx/dist/cli.mjs" \
  --tsconfig "$baseline_root/tsconfig.base.json" \
  "$script_dir/generate-comparison-fixture.ts" \
  "$baseline_root"
