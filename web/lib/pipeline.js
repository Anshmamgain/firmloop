// One prompt in, one plan, one firmware out. The same pipeline runs in the browser (live, with
// your own key or the local server) and in scripts/record.mjs (which saves a run for the demo).
//
// An engine has: plan(idea), planFix(idea, plan, errors), sketch(plan, onCode), fix(plan, sketch,
// errors, onCode), compile(sketch). Each returns its result with a `seconds` field.

import { validatePlan, breakSketch } from "./plan.js";

export const MAX_FIXES = 3;

export async function run(engine, idea, { plant = false, on = {} } = {}) {
  const emit = (name, ...args) => on[name] && on[name](...args);

  // 1. Plan: parts, pins, enclosure colour, firmware behaviour. Checked, then repaired once.
  emit("step", "plan", "run");
  let plan = await engine.plan(idea);
  let errors = validatePlan(plan);
  if (errors.length) {
    emit("planErrors", errors);
    plan = await engine.planFix(idea, plan, errors);
    errors = validatePlan(plan);
    if (errors.length) throw new Error("The plan still has problems: " + errors.join(" "));
  }
  emit("step", "plan", "ok", plan.seconds);
  emit("plan", plan);

  // 2. Firmware: write, compile, feed compiler errors back, up to MAX_FIXES times.
  emit("step", "code", "run");
  let { sketch, notes, seconds } = await engine.sketch(plan, (code) => emit("code", code));
  if (plant) {
    sketch = breakSketch(sketch);
    notes += " A bug was planted on purpose to show the auto-fix.";
  }
  emit("step", "code", "ok", seconds);
  emit("sketch", sketch, notes, "write");

  for (let attempt = 0; ; attempt++) {
    emit("step", "compile", "run", null, attempt);
    const res = await engine.compile(sketch);
    emit("compiled", res, attempt);
    if (res.skipped) return { plan, sketch, compile: res, fixes: attempt };
    if (res.ok) {
      emit("step", "compile", "ok", res.seconds, attempt);
      return { plan, sketch, compile: res, fixes: attempt };
    }
    emit("step", "compile", "bad", res.seconds, attempt);
    if (!res.errors && !res.log) throw new Error(res.error || "The compiler is not reachable.");
    if (attempt >= MAX_FIXES) throw new Error(`Still failing after ${MAX_FIXES} fixes.`);
    emit("step", "fix", "run", null, attempt);
    const fixed = await engine.fix(plan, sketch, res.errors || res.log, (code) => emit("code", code));
    emit("step", "fix", "ok", fixed.seconds, attempt);
    sketch = fixed.sketch;
    emit("sketch", sketch, fixed.notes, "fix");
  }
}

/** Pull the error lines out of a compile log, for compilers that return only the log. */
export function errorLines(log) {
  const lines = String(log || "").split("\n").filter((l) => /error|undefined reference|not declared/i.test(l));
  return lines.length ? lines.join("\n") : String(log || "").slice(-3000);
}
