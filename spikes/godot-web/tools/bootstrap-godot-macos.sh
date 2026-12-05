#!/usr/bin/env bash
set -euo pipefail

# Fetch only into this spike. The self-contained marker keeps Godot's export-template lookup out
# of the user's global Application Support directory.
script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
project_dir="$(cd "$script_dir/.." && pwd)"
toolchain_dir="$project_dir/.toolchain"
cache_dir="$toolchain_dir/cache"
editor_dir="$toolchain_dir/godot-4.7.1-stable-macos-universal"
editor_archive="$cache_dir/Godot_v4.7.1-stable_macos.universal.zip"
templates_archive="$cache_dir/Godot_v4.7.1-stable_export_templates.tpz"
editor_url="https://github.com/godotengine/godot/releases/download/4.7.1-stable/Godot_v4.7.1-stable_macos.universal.zip"
templates_url="https://github.com/godotengine/godot/releases/download/4.7.1-stable/Godot_v4.7.1-stable_export_templates.tpz"
editor_sha512="a5c6443e193829de9a3237b57ef5e01c23839888900e241543da0dd4bac1050125e19469f0cca9a9958ac346070d98cab8e5d6aee16b181c6d06cda86bd07224"
templates_sha512="afcc83d8d3d298038f19c58744a0d660fa75dd4baa33cb55d1011bb2565a2a8c2381728924564cb909e37c205a23f21b521b23bd057993afd43ae4da0b2f9d47"

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "This task-local bootstrap is pinned for the macOS universal Godot editor." >&2
  echo "Use the matching official editor URL and the shared export-template archive on another host." >&2
  exit 1
fi

verify_sha512() {
  local file_path="$1"
  local expected="$2"
  local actual
  actual="$(shasum -a 512 "$file_path" | awk '{print $1}')"
  if [[ "$actual" != "$expected" ]]; then
    echo "SHA-512 mismatch for $file_path" >&2
    exit 1
  fi
}

fetch_if_missing() {
  local url="$1"
  local file_path="$2"
  if [[ ! -f "$file_path" ]]; then
    curl --fail --location --retry 3 --retry-delay 2 --output "$file_path" "$url"
  fi
}

mkdir -p "$cache_dir" "$editor_dir"
fetch_if_missing "$editor_url" "$editor_archive"
fetch_if_missing "$templates_url" "$templates_archive"
verify_sha512 "$editor_archive" "$editor_sha512"
verify_sha512 "$templates_archive" "$templates_sha512"

godot_binary="$(find "$editor_dir" -type f -path '*/Godot.app/Contents/MacOS/Godot' -print -quit)"
if [[ -z "$godot_binary" ]]; then
  unzip -q "$editor_archive" -d "$editor_dir"
  godot_binary="$(find "$editor_dir" -type f -path '*/Godot.app/Contents/MacOS/Godot' -print -quit)"
fi
if [[ -z "$godot_binary" || ! -x "$godot_binary" ]]; then
  echo "Could not locate the Godot executable after extracting $editor_archive" >&2
  exit 1
fi

godot_executable_dir="$(dirname "$godot_binary")"
touch "$godot_executable_dir/_sc_"
# macOS bundles resolve the self-contained data directory at the extracted bundle parent rather
# than Contents/MacOS. The 4.7 archive names the default single-threaded templates explicitly.
template_dir="$editor_dir/editor_data/export_templates/4.7.1.stable"
if [[ ! -f "$template_dir/web_nothreads_release.zip" ]]; then
  template_stage="$(mktemp -d "$toolchain_dir/templates.XXXXXX")"
  trap 'rm -rf "$template_stage"' EXIT
  unzip -q "$templates_archive" -d "$template_stage"
  if [[ ! -d "$template_stage/templates" ]]; then
    echo "The official export-template archive did not contain templates/." >&2
    exit 1
  fi
  mkdir -p "$(dirname "$template_dir")"
  mv "$template_stage/templates" "$template_dir"
fi

printf '%s\n' "$godot_binary"
