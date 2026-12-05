import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";

const workspaceRoot = resolve(import.meta.dirname, "..");

// Allowed dependency edges, matched against the exact import specifier. Subpath
// specifiers (for example "@plantboy/persistence/sqlite") are NOT implied by a
// package-root entry: each one must be listed deliberately, so a lane's private
// subpath cannot leak into another workspace unnoticed.
const allowedImports = new Map([
  ["packages/contracts", new Set()],
  ["packages/content", new Set(["@plantboy/contracts"])],
  [
    "packages/sim",
    new Set(["@plantboy/contracts", "@plantboy/content"])
  ],
  ["packages/protocol", new Set(["@plantboy/contracts"])],
  [
    "packages/persistence",
    new Set(["@plantboy/contracts", "@plantboy/protocol"])
  ],
  ["packages/renderer", new Set(["@plantboy/contracts"])],
  ["packages/engine-client", new Set(["@plantboy/contracts", "@plantboy/renderer"])],
  ["packages/ui", new Set(["@plantboy/contracts"])],
  ["packages/audio", new Set(["@plantboy/contracts"])],
  [
    "apps/web",
    new Set([
      "@plantboy/contracts",
      // The web shell renders authored content directly: catalog descriptions,
      // render-frame bindings, lore, and the content/tuning revision constants
      // baked into build-revision.ts. Presentation reading authored data keeps
      // the dependency direction intact (content imports no app code).
      "@plantboy/content",
      "@plantboy/sim",
      "@plantboy/protocol",
      "@plantboy/persistence",
      "@plantboy/renderer",
      "@plantboy/engine-client",
      "@plantboy/ui",
      "@plantboy/audio"
    ])
  ],
  [
    "apps/server",
    new Set([
      "@plantboy/contracts",
      "@plantboy/content",
      "@plantboy/sim",
      "@plantboy/protocol",
      "@plantboy/persistence",
      // The sqlite lane is the server's documented persistence surface
      // (CONTRIBUTING ownership table: "#1267 server/protocol — server
      // packages/persistence"). Listed as an exact subpath on the server only
      // so apps/web cannot pull the Node/sqlite lane into the browser bundle.
      "@plantboy/persistence/sqlite"
    ])
  ]
]);

const simForbiddenTokens = [
  /\bMath\.random\b/u,
  /\bDate\b/u,
  /\bdocument\b/u,
  /\bwindow\b/u,
  /\bfetch\b/u,
  /\bWebSocket\b/u,
  /\blocalStorage\b/u,
  /\bsessionStorage\b/u,
  /\bindexedDB\b/u,
  /\bprocess\b/u
];
const importPattern = /(?:import|export)\s+(?:type\s+)?(?:[^"']*?\s+from\s+)?["']([^"']+)["']/gu;

// Blanks // and /* */ comments so prose (e.g. "fail-safe window", "TOCTOU
// windows") cannot trip the simulation-boundary token regexes, and so
// commented-out imports do not count as dependency edges. String, template,
// and regex literals are tracked so comment markers inside them are ignored;
// their contents are otherwise left intact and still subject to the checks.
// Newlines are preserved, so any future line reporting would stay accurate.
function stripComments(source) {
  let out = "";
  let state = "code";
  let inCharClass = false;
  // Last non-whitespace character emitted in code state, used to decide
  // whether a "/" starts a regex literal or is a division operator.
  let lastSignificant = "";

  const regexCanFollow = (prev) =>
    prev === "" || /[[({,;:=!&|?+\-*%^~<>]/u.test(prev) ||
    /\b(?:return|typeof|instanceof|in|of|new|delete|void|case|do|else|yield|await)$/u.test(prev);

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    const next = source[index + 1];

    if (state === "code") {
      if (char === "/" && next === "/") {
        state = "line";
        out += "  ";
        index += 1;
      } else if (char === "/" && next === "*") {
        state = "block";
        out += "  ";
        index += 1;
      } else if (char === "/" && regexCanFollow(lastSignificant)) {
        state = "regex";
        inCharClass = false;
        out += char;
        lastSignificant = char;
      } else if (char === "'" || char === '"') {
        state = char === "'" ? "single" : "double";
        out += char;
        lastSignificant = char;
      } else if (char === "`") {
        state = "template";
        out += char;
        lastSignificant = char;
      } else {
        out += char;
        if (/\S/u.test(char)) {
          lastSignificant = /[\w$]/u.test(char)
            ? (/[\w$]/u.test(lastSignificant.at(-1) ?? "") ? lastSignificant + char : char)
            : char;
        }
      }
    } else if (state === "line") {
      if (char === "\n") {
        state = "code";
        out += char;
      } else {
        out += " ";
      }
    } else if (state === "block") {
      if (char === "*" && next === "/") {
        state = "code";
        out += "  ";
        index += 1;
      } else {
        out += char === "\n" ? "\n" : " ";
      }
    } else if (state === "single" || state === "double") {
      if (char === "\\" && next !== undefined) {
        out += char + next;
        index += 1;
      } else {
        out += char;
        if ((state === "single" && char === "'") || (state === "double" && char === '"') || char === "\n") {
          state = "code";
          lastSignificant = char;
        }
      }
    } else if (state === "template") {
      if (char === "\\" && next !== undefined) {
        out += char + next;
        index += 1;
      } else {
        out += char;
        if (char === "`") {
          state = "code";
          lastSignificant = char;
        }
      }
    } else if (state === "regex") {
      if (char === "\\" && next !== undefined) {
        out += char + next;
        index += 1;
      } else {
        out += char;
        if (char === "[") {
          inCharClass = true;
        } else if (char === "]") {
          inCharClass = false;
        } else if ((char === "/" && !inCharClass) || char === "\n") {
          state = "code";
          lastSignificant = char;
        }
      }
    }
  }

  return out;
}

async function sourceFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const child = resolve(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await sourceFiles(child)));
    } else if (/\.(?:ts|tsx|mts)$/u.test(entry.name)) {
      files.push(child);
    }
  }

  return files;
}

const failures = [];

for (const [workspace, allowed] of allowedImports) {
  const sourceRoot = resolve(workspaceRoot, workspace, "src");
  const files = await sourceFiles(sourceRoot);

  for (const file of files) {
    const source = stripComments(await readFile(file, "utf8"));
    for (const match of source.matchAll(importPattern)) {
      const imported = match[1];
      if (imported?.startsWith("@plantboy/") && !allowed.has(imported)) {
        failures.push(`${file}: ${workspace} cannot import ${imported}`);
      }
    }

    if (workspace === "packages/sim") {
      for (const token of simForbiddenTokens) {
        if (token.test(source)) {
          failures.push(`${file}: simulation boundary forbids ${token}`);
        }
      }
      for (const match of source.matchAll(importPattern)) {
        const imported = match[1];
        if (imported?.startsWith("node:")) {
          failures.push(`${file}: simulation boundary cannot import ${imported}`);
        }
      }
    }
  }
}

if (failures.length > 0) {
  process.stderr.write(`${failures.join("\n")}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write("Dependency direction is valid.\n");
}
