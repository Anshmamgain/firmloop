// Three ways to run the same pipeline:
//   DemoEngine   plays back a real recorded run. No AI call, no compile call, costs nothing.
//   KeyEngine    your own Anthropic API key, straight from this browser to Anthropic.
//                The key never touches firmloop's server.
//   LocalEngine  python3 server.py on your machine: Claude Code on your own subscription.

import {
  PLAN_SCHEMA, planSystem, planPrompt, planFixPrompt, sketchSystem, sketchPrompt, fixPrompt,
} from "./plan.js";
import { errorLines } from "./pipeline.js";

const SDK = "https://cdn.jsdelivr.net/npm/@anthropic-ai/sdk@1.13.0/+esm";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => performance.now() / 1000;

const CODE_FORMAT = `

Reply with the complete sketch in one \`\`\`cpp code block, then one line that starts with NOTES:
and says in one or two plain sentences how to wire it or what changed.`;

/** Pull the code (even half-written) and the notes line out of a text reply. */
export function parseCode(text) {
  const start = text.search(/```(?:cpp|c\+\+|arduino|ino|c)?\n/);
  if (start < 0) return { sketch: "", notes: "" };
  const body = text.slice(text.indexOf("\n", start) + 1);
  const end = body.indexOf("```");
  const sketch = (end < 0 ? body : body.slice(0, end)).replace(/\s+$/, "") + "\n";
  const notes = end < 0 ? "" : (body.slice(end + 3).match(/NOTES:\s*([\s\S]*)/) || [, ""])[1].trim();
  return { sketch, notes, complete: end >= 0 };
}

async function compileVia(url, sketch) {
  const t = now();
  try {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sketch }) });
    const out = await r.json();
    if (!out.ok && !out.errors && out.log) out.errors = errorLines(out.log);
    out.seconds ??= Math.round((now() - t) * 10) / 10;
    return out;
  } catch (e) {
    return { ok: false, error: `The compiler is not reachable (${e.message}).` };
  }
}

// ------------------------------------------------------------------------------------------------
export class KeyEngine {
  constructor(apiKey, model = "claude-haiku-5-5", compileUrl = "api/compile") {
    this.apiKey = apiKey;
    this.model = model;
    this.compileUrl = compileUrl;
    this.label = `${model} with your key`;
  }

  /** Opus and Sonnet retry a declined request on a fallback model inside the same call. Haiku has no fallback. */
  fallback() {
    return /haiku/.test(this.model) ? {} : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" };
  }

  async client() {
    if (!this._client) {
      const { default: Anthropic } = await import(SDK);
      this._client = new Anthropic({ apiKey: this.apiKey, dangerouslyAllowBrowser: true });
    }
    return this._client;
  }

  async _plan(prompt) {
    const t = now(), c = await this.client();
    const r = await c.beta.messages.create({
      model: this.model,
      max_tokens: 16000,
      ...this.fallback(),
      system: planSystem(),
      output_config: { effort: "medium", format: { type: "json_schema", schema: PLAN_SCHEMA } },
      messages: [{ role: "user", content: prompt }],
    });
    if (r.stop_reason === "refusal") throw new Error("Claude declined this request.");
    if (r.stop_reason === "max_tokens") throw new Error("The plan was cut off. Try a shorter idea.");
    const plan = JSON.parse(r.content.filter((b) => b.type === "text").map((b) => b.text).join(""));
    plan.seconds = Math.round((now() - t) * 10) / 10;
    return plan;
  }

  plan(idea) { return this._plan(planPrompt(idea)); }
  planFix(idea, plan, errors) { return this._plan(planFixPrompt(idea, plan, errors)); }

  async _code(prompt, onCode) {
    const t = now(), c = await this.client();
    const stream = c.beta.messages.stream({
      model: this.model,
      max_tokens: 32000,
      ...this.fallback(),
      system: sketchSystem() + CODE_FORMAT,
      output_config: { effort: "medium" },
      messages: [{ role: "user", content: prompt }],
    });
    stream.on("text", (_delta, snapshot) => onCode && onCode(parseCode(snapshot).sketch));
    const msg = await stream.finalMessage();
    if (msg.stop_reason === "refusal") throw new Error("Claude declined this request.");
    const out = parseCode(msg.content.filter((b) => b.type === "text").map((b) => b.text).join(""));
    if (!out.sketch.trim()) throw new Error("Claude's reply had no code.");
    return { ...out, seconds: Math.round((now() - t) * 10) / 10 };
  }

  sketch(plan, onCode) { return this._code(sketchPrompt(plan), onCode); }
  fix(plan, sketch, errors, onCode) { return this._code(fixPrompt(plan, sketch, errors), onCode); }
  compile(sketch) {
    if (!this.compileUrl) {
      return Promise.resolve({ ok: false, skipped: true, error: "Download the .ino and flash it with the Arduino IDE or arduino-cli (two commands on GitHub). Run firmloop locally for the compile-and-fix loop." });
    }
    return compileVia(this.compileUrl, sketch);
  }
}

// ------------------------------------------------------------------------------------------------
export class LocalEngine {
  constructor(base = "") {
    this.base = base;
    this.label = "Claude Code on this machine";
  }

  async _ask(body) {
    const r = await fetch(this.base + "api/claude", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const out = await r.json();
    if (!r.ok) throw new Error(out.error || "HTTP " + r.status);
    if (out.model) this.label = out.model;
    return out;
  }

  async plan(idea) { return this.planFrom(planPrompt(idea)); }
  async planFix(idea, plan, errors) { return this.planFrom(planFixPrompt(idea, plan, errors)); }
  async planFrom(prompt) {
    const out = await this._ask({ system: planSystem(), prompt, schema: PLAN_SCHEMA });
    return { ...out.data, seconds: out.seconds };
  }

  async _code(prompt, onCode) {
    const out = await this._ask({ system: sketchSystem() + CODE_FORMAT, prompt });
    const parsed = parseCode(out.text);
    if (!parsed.sketch.trim()) throw new Error("Claude's reply had no code.");
    if (onCode) await typeOut(parsed.sketch, onCode, 2500);
    return { ...parsed, seconds: out.seconds };
  }

  sketch(plan, onCode) { return this._code(sketchPrompt(plan), onCode); }
  fix(plan, sketch, errors, onCode) { return this._code(fixPrompt(plan, sketch, errors), onCode); }
  compile(sketch) { return compileVia(this.base + "api/compile", sketch); }
}

// ------------------------------------------------------------------------------------------------
/** Types text into onCode over about `ms` milliseconds, line by line. */
export async function typeOut(text, onCode, ms) {
  const lines = text.split("\n");
  const per = Math.max(1, Math.ceil(lines.length / (ms / 30)));
  for (let i = per; i < lines.length + per; i += per) {
    onCode(lines.slice(0, i).join("\n"));
    await sleep(30);
  }
}

/** Plays back a run saved by scripts/record.mjs, at demo speed. Shows the real recorded times. */
export class DemoEngine {
  constructor(run, speed = 1) {
    this.run = run;
    this.speed = speed;
    this.label = `Replay of a real ${run.model} run`;
    this.i = { plans: 0, codes: 0, compiles: 0 };
  }

  wait(realSeconds, min, max) {
    return sleep(Math.min(max, Math.max(min, realSeconds * 120)) / this.speed);
  }

  async plan() {
    const p = this.run.plans[this.i.plans++];
    await this.wait(p.seconds, 1600, 2600);
    return structuredClone(p);
  }
  planFix() { return this.plan(); }

  async _code(onCode) {
    const c = this.run.codes[this.i.codes++];
    await this.wait(1, 500, 700);
    if (onCode) await typeOut(c.sketch, onCode, 3200 / this.speed);
    return { sketch: c.sketch, notes: c.notes, seconds: c.seconds };
  }
  sketch(_plan, onCode) { return this._code(onCode); }
  fix(_plan, _sketch, _errors, onCode) { return this._code(onCode); }

  async compile() {
    const c = this.run.compiles[this.i.compiles++];
    await this.wait(c.seconds, 1400, 2200);
    return structuredClone(c);
  }
}
