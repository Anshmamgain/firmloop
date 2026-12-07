// The plan is the contract between the three outputs: Claude picks parts and pins once, then the
// 3D design, the parts sheet and the firmware are all built from the same plan.
//
// Claude is never trusted to be right. Like the compiler for the firmware, validatePlan() checks
// the plan and its errors go back to Claude for one repair before anything is built.

import { BOARDS, PARTS, SELECTABLE, MCUS, LIBRARIES, COLORS } from "./catalog.js";

export { COLORS };
const SHARED = new Set(["SDA", "SCL", "BCLK", "LRCL", "LRC"]); // bus lines several parts may share
const CLOCKS = new Set(["BCLK", "LRCL", "LRC"]);

export const PLAN_SCHEMA = {
  type: "object",
  properties: {
    name: { type: "string", description: "2 to 4 words, the device's name" },
    summary: { type: "string", description: "One plain sentence: what it does for the person who owns it" },
    parts: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string", enum: SELECTABLE },
          qty: { type: "integer" },
          role: { type: "string", description: "What this part does in this device, under 12 words" },
        },
        required: ["id", "qty", "role"],
        additionalProperties: false,
      },
    },
    pins: {
      type: "array",
      items: {
        type: "object",
        properties: {
          part: { type: "string" },
          unit: { type: "integer", description: "1 unless the part has qty above 1" },
          signal: { type: "string" },
          gpio: { type: "integer" },
        },
        required: ["part", "unit", "signal", "gpio"],
        additionalProperties: false,
      },
    },
    missing: {
      type: "array",
      description: "Parts the idea needs that the catalog does not have. Empty when the catalog covers it.",
      items: {
        type: "object",
        properties: { name: { type: "string" }, why: { type: "string" } },
        required: ["name", "why"],
        additionalProperties: false,
      },
    },
    enclosure: {
      type: "object",
      properties: { color: { type: "string", enum: Object.keys(COLORS) } },
      required: ["color"],
      additionalProperties: false,
    },
    firmware: { type: "string", description: "What the firmware must do: behaviour, thresholds, timings, what it shows. 3 to 6 short sentences." },
  },
  required: ["name", "summary", "parts", "pins", "missing", "enclosure", "firmware"],
  additionalProperties: false,
};

export const SKETCH_SCHEMA = {
  type: "object",
  properties: {
    sketch: { type: "string", description: "The complete .ino source" },
    notes: { type: "string", description: "One or two plain sentences on wiring or what changed" },
  },
  required: ["sketch", "notes"],
  additionalProperties: false,
};

function catalogText() {
  return SELECTABLE.map((id) => {
    const p = PARTS[id];
    const sig = p.signals ? ` signals: ${p.signals.join(", ")}${p.analog ? " (analog)" : ""}` : "";
    return `- ${id}: ${p.name}. ${p.spec}.${sig}`;
  }).join("\n");
}

function boardText(b) {
  const pins = Object.entries(b.pins).map(([g, l]) => `GPIO${g} (${l})`).join(", ");
  return `Pins you may use: ${pins}. Analog-capable: GPIO${b.adc.join(", GPIO")}. I2C: SDA = GPIO${b.i2c.SDA}, SCL = GPIO${b.i2c.SCL}.`;
}

export function planSystem() {
  const b = BOARDS.xiao_esp32s3;
  return `You are a hardware engineer. You turn a device idea into a plan a beginner can build in an afternoon:
the parts to buy, how each one is wired, and what the firmware does. A program builds the 3D enclosure,
the shopping list and the firmware from your plan, so it must be exact.

Use only parts from this catalog (ids on the left):
${catalogText()}

Rules:
- Exactly one microcontroller: xiao_esp32s3, or xiao_esp32s3_sense only when the idea needs a camera,
  the on-board microphone or a microSD card.
- Pick the fewest parts that do the job well. No part "just in case".
- ${boardText(b)}
- Every signal of every part gets one pin entry. I2C parts all use the board's SDA and SCL pins.
  Two I2S parts may share BCLK and LRC/LRCL. Every other signal gets its own GPIO.
- Analog signals go on analog-capable pins.
- Parts without signals (speaker, battery) need no pin entries. The speaker plugs into the amplifier.
- The firmware only has these libraries besides the ESP32 core: ${LIBRARIES.join("; ")}.
- If the idea needs something the catalog lacks, plan the closest version and list the gap in "missing".
- Pick an enclosure colour that suits where the device lives.`;
}

export function planPrompt(idea) {
  return `Device idea: ${String(idea).trim()}\n\nReturn the plan.`;
}

export function planFixPrompt(idea, plan, errors) {
  return `Device idea: ${String(idea).trim()}

Your plan:
${JSON.stringify(plan, null, 2)}

A checker found these problems:
${errors.map((e) => "- " + e).join("\n")}

Return the full corrected plan.`;
}

/** Problems a builder would hit. Empty array = the plan is buildable. */
export function validatePlan(plan) {
  const errors = [];
  const b = BOARDS.xiao_esp32s3;
  const qty = {};
  for (const p of plan.parts || []) {
    if (!PARTS[p.id] || !SELECTABLE.includes(p.id)) errors.push(`Unknown part id "${p.id}".`);
    else if (!(p.qty >= 1)) errors.push(`${p.id} has qty ${p.qty}; it must be 1 or more.`);
    else qty[p.id] = (qty[p.id] || 0) + p.qty;
  }
  const mcus = Object.keys(qty).filter((id) => MCUS.includes(id));
  if (mcus.length !== 1 || qty[mcus[0]] !== 1) errors.push(`Use exactly one microcontroller (found ${mcus.join(", ") || "none"}).`);

  const byGpio = {};
  const seen = new Set();
  for (const pin of plan.pins || []) {
    const part = PARTS[pin.part];
    const where = `${pin.part}${(qty[pin.part] || 0) > 1 ? " #" + pin.unit : ""} ${pin.signal}`;
    if (!part || !qty[pin.part]) { errors.push(`Pin for "${pin.part}", which is not in the parts list.`); continue; }
    if (!(part.signals || []).includes(pin.signal)) { errors.push(`${pin.part} has no signal "${pin.signal}" (it has: ${(part.signals || []).join(", ") || "none"}).`); continue; }
    if (!(pin.unit >= 1 && pin.unit <= qty[pin.part])) errors.push(`${where}: unit ${pin.unit} but qty is ${qty[pin.part]}.`);
    if (!(pin.gpio in b.pins)) { errors.push(`${where}: GPIO${pin.gpio} is not a usable pin on the ${b.name}.`); continue; }
    if (part.analog && !b.adc.includes(pin.gpio)) errors.push(`${where}: analog signal on GPIO${pin.gpio}, which has no ADC.`);
    if (pin.signal in b.i2c && part.bus === "i2c" && b.i2c[pin.signal] !== pin.gpio) errors.push(`${where}: I2C ${pin.signal} must be GPIO${b.i2c[pin.signal]}.`);
    const k = `${pin.part}|${pin.unit}|${pin.signal}`;
    if (seen.has(k)) errors.push(`${where} is assigned twice.`);
    seen.add(k);
    (byGpio[pin.gpio] ||= []).push(pin);
  }
  for (const [g, list] of Object.entries(byGpio)) {
    if (list.length < 2) continue;
    const names = new Set(list.map((p) => p.signal));
    const sharedBus = list.every((p) => SHARED.has(p.signal)) && (names.size === 1 || [...names].every((n) => CLOCKS.has(n) && n !== "BCLK") || [...names].every((n) => n === "BCLK"));
    if (!sharedBus) errors.push(`GPIO${g} is used by ${list.map((p) => `${p.part} ${p.signal}`).join(" and ")}.`);
  }
  for (const [id, n] of Object.entries(qty)) {
    for (const s of PARTS[id].signals || []) {
      for (let u = 1; u <= n; u++) {
        if (!seen.has(`${id}|${u}|${s}`)) errors.push(`${id}${n > 1 ? " #" + u : ""} ${s} has no pin.`);
      }
    }
  }
  if (qty.amp_i2s && !qty.speaker) errors.push("The amplifier needs a speaker (add speaker).");
  if (qty.speaker && !qty.amp_i2s) errors.push("The speaker needs the amp_i2s amplifier.");
  return errors;
}

// ---- firmware prompts ------------------------------------------------------------------------
export function sketchSystem() {
  const b = BOARDS.xiao_esp32s3;
  return `You write Arduino firmware for the ${b.name} (arduino-esp32 core, FQBN ${b.fqbn}).
The firmware is compiled with arduino-cli and flashed by a beginner, so it must compile first time.

Libraries installed on the compiler (use nothing else outside the ESP32 core):
${LIBRARIES.map((l) => "- " + l).join("\n")}
ESP32 core libraries such as Wire, SPI, WiFi, WebServer, Preferences, ESP_I2S are available.

${b.name} facts: ${b.facts}

Write one complete .ino file. Put every pin number in a named constant at the top, exactly as the pin
map says. Print clear, human readable lines on Serial. Handle a missing sensor with a helpful message
instead of hanging. Never block for long in loop(). Keep comments short.`;
}

export function pinTable(plan) {
  const b = BOARDS.xiao_esp32s3;
  const qty = Object.fromEntries((plan.parts || []).map((p) => [p.id, p.qty]));
  return (plan.pins || []).map((p) => {
    const unit = qty[p.part] > 1 ? ` #${p.unit}` : "";
    return `- ${PARTS[p.part]?.name || p.part}${unit}: ${p.signal} -> GPIO${p.gpio} (${b.pins[p.gpio] || "?"})`;
  }).join("\n");
}

function drivers(plan) {
  return [...new Set((plan.parts || []).map((p) => p.id))]
    .filter((id) => PARTS[id]?.driver)
    .map((id) => `- ${PARTS[id].name}: ${PARTS[id].driver}`).join("\n");
}

export function sketchPrompt(plan) {
  return `Device: ${plan.name}. ${plan.summary}

What the firmware must do:
${plan.firmware}

Parts:
${(plan.parts || []).map((p) => `- ${p.qty} x ${PARTS[p.id]?.name || p.id}: ${p.role}`).join("\n")}

Pin map (use exactly these GPIO numbers):
${pinTable(plan)}

How to drive each part with the installed libraries:
${drivers(plan)}

Write the firmware.`;
}

export function fixPrompt(plan, sketch, errors) {
  return `Device: ${plan.name}. ${plan.summary}

Pin map:
${pinTable(plan)}

This sketch failed to compile:
\`\`\`cpp
${sketch}
\`\`\`

Compiler errors:
\`\`\`
${String(errors).slice(-6000)}
\`\`\`

Return the full corrected sketch. The compiler checks it again.
In notes, say in one sentence what you fixed.`;
}

/** Planted bug for the "show the auto-fix" demo: a missing semicolon and a misspelled call. */
export function breakSketch(src) {
  return src.replace(/Serial\.begin\((\d+)\);/, "Serial.begin($1)").replace(/delay\(/, "dealy(");
}

export function slug(name) {
  return String(name || "device").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "device";
}
