#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
project_dir="$(cd "$script_dir/.." && pwd)"
workspace_root="$(cd "$project_dir/../.." && pwd)"
node_binary="${npm_node_execpath:-node}"

"$node_binary" "$script_dir/stage-assets.mjs"
godot_binary="$($script_dir/bootstrap-godot-macos.sh)"
export_dir="$(mktemp -d "$project_dir/.export.XXXXXX")"
trap 'rm -rf "$export_dir"' EXIT
touch "$export_dir/.gdignore"

"$godot_binary" --headless --path "$project_dir" --editor --quit
"$godot_binary" --headless --path "$project_dir" --script res://src/main.gd --check-only
"$godot_binary" --headless --path "$project_dir" --export-release "Web" "$export_dir/plantboy.html"
"$node_binary" "$script_dir/publish-web-export.mjs" "$export_dir"

printf 'Godot Web export published from %s.\n' "$workspace_root/engine/godot"
