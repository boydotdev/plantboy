#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
project_dir="$(cd "$script_dir/.." && pwd)"
godot_binary="$($script_dir/bootstrap-godot-macos.sh)"

# Keep generated output out of Godot's resource scan. Without this guard a previous splash image
# can be re-imported and accidentally folded into the next PCK.
mkdir -p "$project_dir/build"
: > "$project_dir/build/.gdignore"
# The first headless launch imports the copied proof GLBs into this project's ignored .godot cache.
"$godot_binary" --headless --path "$project_dir" --editor --quit
"$godot_binary" --headless --path "$project_dir" --export-release "Web" "$project_dir/build/index.html"
node "$script_dir/measure-web-build.mjs" "$project_dir/build" "$project_dir/BUILD_MEASUREMENTS.json"
