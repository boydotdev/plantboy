#!/usr/bin/env node
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const chromeExecutable = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const targetUrl = process.argv[2];
const outputArgument = process.argv[3];
if (targetUrl === undefined || outputArgument === undefined) {
  throw new Error("Usage: capture-browser-comparison.mjs <comparison-url> <output.json>");
}
const parsedTarget = new URL(targetUrl);
if (!/^https?:$/u.test(parsedTarget.protocol) || parsedTarget.hostname !== "127.0.0.1") {
  throw new Error("The bounded capture runner accepts only a loopback HTTP(S) comparison URL.");
}
const expectedBackend = parsedTarget.searchParams.get("backend");
if (expectedBackend !== "pixi" && expectedBackend !== "godot") {
  throw new Error("The comparison URL must select an explicit Pixi or Godot backend.");
}
const outputPath = resolve(outputArgument);

async function availablePort() {
  const server = createServer();
  await new Promise((resolvePromise, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolvePromise);
  });
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("Could not allocate a CDP port.");
  await new Promise((resolvePromise, reject) => server.close((error) => error === undefined ? resolvePromise() : reject(error)));
  return address.port;
}

async function waitForJson(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return await response.json();
    } catch {
      // Chrome has not opened its debugging socket yet.
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 100));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function connectCdp(webSocketUrl) {
  const socket = new WebSocket(webSocketUrl);
  const pending = new Map();
  let sequence = 0;
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(String(event.data));
    if (typeof message.id !== "number") return;
    const callback = pending.get(message.id);
    if (callback === undefined) return;
    pending.delete(message.id);
    if (message.error !== undefined) callback.reject(new Error(message.error.message));
    else callback.resolve(message.result);
  });
  const opened = new Promise((resolvePromise, reject) => {
    socket.addEventListener("open", resolvePromise, { once: true });
    socket.addEventListener("error", () => reject(new Error("Chrome DevTools WebSocket failed.")), { once: true });
  });
  return {
    opened,
    send(method, params = {}) {
      sequence += 1;
      const id = sequence;
      return new Promise((resolvePromise, reject) => {
        pending.set(id, { resolve: resolvePromise, reject });
        socket.send(JSON.stringify({ id, method, params }));
      });
    },
    close() {
      socket.close();
    }
  };
}

const userDataDirectory = await mkdtemp(join(tmpdir(), "plantboy-engine-capture-"));
const port = await availablePort();
const chrome = spawn(chromeExecutable, [
  "--headless=new",
  `--remote-debugging-port=${port}`,
  `--user-data-dir=${userDataDirectory}`,
  "--no-first-run",
  "--disable-default-apps",
  "--disable-extensions",
  "--disable-background-networking",
  "--disable-background-timer-throttling",
  "--disable-renderer-backgrounding",
  "--force-device-scale-factor=1",
  "--window-size=1280,720",
  "about:blank"
], { stdio: "ignore" });
const chromeExited = new Promise((resolvePromise) => chrome.once("exit", resolvePromise));

try {
  const version = await waitForJson(`http://127.0.0.1:${port}/json/version`, 15_000);
  const targets = await waitForJson(`http://127.0.0.1:${port}/json/list`, 15_000);
  const page = targets.find((target) => target.type === "page" && typeof target.webSocketDebuggerUrl === "string");
  if (page === undefined) throw new Error("Chrome did not expose a page target.");
  const cdp = connectCdp(page.webSocketDebuggerUrl);
  await cdp.opened;
  await cdp.send("Runtime.enable");
  await cdp.send("Page.enable");
  await cdp.send("Page.navigate", { url: parsedTarget.href });
  await cdp.send("Page.bringToFront");

  const foregroundStartedAt = Date.now();
  let foregroundReady = false;
  while (Date.now() - foregroundStartedAt < 15_000) {
    const evaluation = await cdp.send("Runtime.evaluate", {
      expression: `({ href: location.href, visibilityState: document.visibilityState, readyState: document.readyState })`,
      returnByValue: true
    });
    const value = evaluation.result?.value;
    if (value?.href === parsedTarget.href && value.visibilityState === "visible" && value.readyState !== "loading") {
      foregroundReady = true;
      break;
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 100));
  }
  if (!foregroundReady) throw new Error("The comparison target did not become the visible foreground page.");
  const foregroundEvaluation = await cdp.send("Runtime.evaluate", {
    expression: `new Promise((resolve) => {
      let frames = 0;
      const timeout = setTimeout(() => resolve({ frames, visibilityState: document.visibilityState }), 2500);
      const frame = () => {
        frames += 1;
        if (frames >= 2) {
          clearTimeout(timeout);
          resolve({ frames, visibilityState: document.visibilityState });
          return;
        }
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    })`,
    returnByValue: true,
    awaitPromise: true
  });
  const foregroundRafWitness = foregroundEvaluation.result?.value;
  if (foregroundRafWitness?.visibilityState !== "visible" || foregroundRafWitness?.frames < 2) {
    throw new Error(`The foreground target did not produce visible animation frames: ${JSON.stringify(foregroundRafWitness)}`);
  }

  const startedAt = Date.now();
  let capture;
  let lastInvalidCapture;
  let invalidSince;
  let finalPageState;
  while (Date.now() - startedAt < 210_000) {
    const evaluation = await cdp.send("Runtime.evaluate", {
      expression: `(() => {
        const api = window.PlantboyEngineComparison;
        const shell = document.querySelector(".game-canvas-shell");
        const page = {
          requestedBackend: shell?.dataset.requestedBackend,
          activeBackend: shell?.dataset.sceneBackend,
          backendState: shell?.dataset.backendState,
          fallbackReason: shell?.dataset.fallbackReason,
          canvasClass: shell?.querySelector("canvas")?.className,
          visibilityState: document.visibilityState,
          engineStatus: document.querySelector(".engine-status")?.textContent,
          assetGate: document.querySelector(".asset-gate")?.textContent,
          assetLoading: document.querySelector(".asset-loading")?.textContent
        };
        if (api === undefined) return { ready: false, page, title: document.title, text: document.body?.innerText?.slice(0, 1000) ?? "" };
        const value = api.capture();
        return {
          ready: true,
          page,
          status: value.status,
          validity: value.validity,
          value: value.status === "measured-window-complete" ? value : undefined,
          invalidValue: value.status === "measured-window-invalid" ? value : undefined
        };
      })()`,
      returnByValue: true,
      awaitPromise: true
    });
    const value = evaluation.result?.value;
    finalPageState = value?.page;
    if (value?.page?.visibilityState !== undefined && value.page.visibilityState !== "visible") {
      throw new Error(`Comparison target left the foreground: ${JSON.stringify(value.page)}`);
    }
    if (value?.page?.backendState === "fallback" || value?.page?.fallbackReason !== undefined) {
      throw new Error(`Requested ${expectedBackend} entered fallback: ${JSON.stringify(value.page)}`);
    }
    if (value?.page?.activeBackend !== undefined && value.page.activeBackend !== expectedBackend) {
      throw new Error(`Requested ${expectedBackend} but ${String(value.page.activeBackend)} became active: ${JSON.stringify(value.page)}`);
    }
    if (value?.page?.requestedBackend !== undefined && value.page.requestedBackend !== expectedBackend) {
      throw new Error(`The comparison page requested an unexpected backend: ${JSON.stringify(value.page)}`);
    }
    if (value?.value !== undefined) {
      capture = value.value;
      break;
    }
    if (value?.invalidValue !== undefined) {
      lastInvalidCapture = value.invalidValue;
      invalidSince ??= Date.now();
      if (Date.now() - invalidSince >= 15_000) {
        throw new Error(`Comparison capture remained invalid after its completion grace: ${JSON.stringify(lastInvalidCapture.validity?.failures)}`);
      }
    }
    const elapsedSeconds = Math.floor((Date.now() - startedAt) / 1000);
    if (elapsedSeconds > 0 && elapsedSeconds % 15 === 0) process.stdout.write(`Capture ${elapsedSeconds}s: ${String(value?.status ?? "loading")}\n`);
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 1_000));
  }
  if (capture === undefined) {
    const diagnostic = await cdp.send("Runtime.evaluate", {
      expression: `({ title: document.title, text: document.body?.innerText?.slice(0, 4000) ?? "", url: location.href })`,
      returnByValue: true
    });
    throw new Error(`Comparison collector did not complete: ${JSON.stringify({ diagnostic: diagnostic.result?.value, failures: lastInvalidCapture?.validity?.failures })}`);
  }
  if (
    capture.schemaVersion !== 2 ||
    capture.status !== "measured-window-complete" ||
    capture.validity?.ok !== true ||
    capture.backend !== expectedBackend ||
    capture.runtime?.requestedAdapter !== expectedBackend ||
    capture.runtime?.activeAdapter !== expectedBackend ||
    capture.runtime?.fallback?.occurred !== false ||
    finalPageState?.requestedBackend !== expectedBackend ||
    finalPageState?.activeBackend !== expectedBackend ||
    finalPageState?.backendState !== "ready" ||
    finalPageState?.fallbackReason !== undefined ||
    capture.visibility?.remainedForeground !== true ||
    capture.fixtureReplay?.consumedAuthoritySamples !== capture.fixtureReplay?.expectedAuthoritySamples ||
    capture.fixtureReplay?.consumedPresentationEvents !== capture.fixtureReplay?.expectedPresentationEvents ||
    capture.inputTrace?.appliedEvents !== capture.inputTrace?.expectedEvents ||
    capture.rendererDiagnostics.length === 0 ||
    capture.rendererDiagnostics.some((diagnostic) => diagnostic.backend !== expectedBackend) ||
    capture.finalRendererDiagnostics?.backend !== expectedBackend
  ) {
    throw new Error(`The ${expectedBackend} capture failed its backend, fixture, foreground, or diagnostics contract.`);
  }
  if (expectedBackend === "godot") {
    const diagnostic = capture.finalRendererDiagnostics;
    if (
      diagnostic.bridgeFullSnapshots !== 1 ||
      diagnostic.bridgeDeltas !== capture.fixtureReplay.expectedAuthoritySamples - 1 ||
      diagnostic.bridgeDisplayFrameCalls !== 0 ||
      diagnostic.bridgeResyncs !== 0 ||
      diagnostic.bridgeRejectedMessages !== 0 ||
      diagnostic.engineAcceptedAuthorityMessages !== capture.fixtureReplay.expectedAuthoritySamples ||
      diagnostic.engineAcceptedEventCount !== capture.fixtureReplay.expectedPresentationEvents ||
      diagnostic.engineAppliedEventCount !== capture.fixtureReplay.expectedPresentationEvents ||
      capture.runtime.artifact === undefined
    ) {
      throw new Error("The Godot capture did not prove sequenced incremental authority delivery, event completion, zero display-loop crossings, or artifact identity.");
    }
  }
  cdp.close();
  await mkdir(dirname(outputPath), { recursive: true });
  const result = {
    ...capture,
    captureHarness: {
      kind: "local-headless-chrome-cdp",
      browserProduct: version.Browser,
      protocolVersion: version["Protocol-Version"],
      targetUrl: parsedTarget.href,
      nodeVersion: process.version,
      headless: true,
      activeBackend: capture.runtime.activeAdapter,
      foregroundRafWitness,
      pageState: finalPageState
    }
  };
  await writeFile(outputPath, `${JSON.stringify(result, null, 2)}\n`);
  const written = JSON.parse(await readFile(outputPath, "utf8"));
  process.stdout.write(`${written.backend} ${written.delay}: ${written.framePacing.sampleCount} intervals, p95 ${written.framePacing.p95Ms?.toFixed(3)} ms, ${written.framePacing.longFrames} long, trace ${written.framePacing.inputTraceEventsApplied}/${written.fixture.inputTraceEventCount}.\n`);
} finally {
  if (chrome.exitCode === null) chrome.kill("SIGTERM");
  await Promise.race([chromeExited, new Promise((resolvePromise) => setTimeout(resolvePromise, 5_000))]);
  if (chrome.exitCode === null) {
    chrome.kill("SIGKILL");
    await chromeExited;
  }
  await rm(userDataDirectory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
