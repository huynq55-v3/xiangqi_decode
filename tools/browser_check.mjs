// Drive headless Chrome over the DevTools protocol: load the page, run checks, print console errors.
// usage: node tools/browser_check.mjs http://localhost:8080/ "<js expression returning a promise>" [timeout_s]
import { spawn } from "child_process";
const [url, expr = "document.title", tmo = "120"] = process.argv.slice(2);
const chrome = spawn("google-chrome", ["--headless=new", "--remote-debugging-port=9333", "--no-first-run", "--no-default-browser-check",
  "--user-data-dir=" + (process.env.PROFILE || "/tmp/claude-1000/xqd-chrome"), "about:blank"], { stdio: "ignore" });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ver;
for (let i = 0; i < 50 && !ver; i++) { await sleep(200); ver = await fetch("http://127.0.0.1:9333/json/list").then(r => r.json()).catch(() => null); }
const page = ver.find(t => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
let id = 0; const pending = new Map();
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  else if (m.method === "Runtime.consoleAPICalled" && ["error", "warning", "log"].includes(m.params.type))
    console.log(`[console.${m.params.type}]`, m.params.args.map(a => a.value ?? a.description).join(" "));
  else if (m.method === "Runtime.exceptionThrown") console.log("[exception]", m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  else if (m.method === "Log.entryAdded" && m.params.entry.level === "error") console.log("[log]", m.params.entry.text, m.params.entry.url || "");
};
const cmd = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await cmd("Runtime.enable"); await cmd("Log.enable"); await cmd("Page.enable");
if (process.env.W) await cmd("Emulation.setDeviceMetricsOverride", { width: +process.env.W, height: +(process.env.H || 860), deviceScaleFactor: 1, mobile: true });
await cmd("Page.navigate", { url });
await sleep(1500);
const r = await cmd("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, timeout: +tmo * 1000 });
console.log("RESULT:", JSON.stringify(r.result.result?.value ?? r.result.exceptionDetails?.exception?.description ?? r.result));
if (process.env.SHOT) { const s = await cmd("Page.captureScreenshot", { format: "png" }); (await import("fs")).writeFileSync(process.env.SHOT, Buffer.from(s.result.data, "base64")); }
chrome.kill(); process.exit(0);
