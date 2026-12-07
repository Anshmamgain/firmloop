// POST /api/compile {sketch}: forwards a sketch to the firmloop compiler (compiler/, deployed to
// AWS Lambda by deploy/aws-lambda.sh). Off unless COMPILER_URL is set. The token stays here,
// never in the page. Rate limited per visitor, since compiles cost the host a little money.
const LIMIT_PER_HOUR = Number(process.env.COMPILES_PER_HOUR || 20);
const MAX_SKETCH = 200_000;
const seen = new Map(); // ip -> timestamps, per warm instance

function allowed(ip) {
  const now = Date.now(), list = (seen.get(ip) || []).filter((t) => now - t < 3_600_000);
  if (list.length >= LIMIT_PER_HOUR) return false;
  list.push(now);
  seen.set(ip, list);
  return true;
}

export default async function handler(req, res) {
  res.setHeader("cache-control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "POST a sketch" });
  const url = process.env.COMPILER_URL;
  if (!url) return res.status(503).json({ ok: false, error: "This deployment has no compiler switched on." });
  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "unknown";
  if (!allowed(ip)) return res.status(429).json({ ok: false, error: `Limit of ${LIMIT_PER_HOUR} compiles an hour reached. Run firmloop locally for more.` });
  const sketch = String((req.body && req.body.sketch) || "");
  if (!sketch || sketch.length > MAX_SKETCH) return res.status(400).json({ ok: false, error: "Send a sketch under 200 KB." });
  const token = process.env.COMPILER_TOKEN || "";
  const r = await fetch(url.replace(/\/$/, "") + "/compile", {
    method: "POST",
    headers: { "content-type": "application/json", "x-compiler-token": token, "x-demo-token": token },
    body: JSON.stringify({ sketch, fqbn: "esp32:esp32:XIAO_ESP32S3" }),
  });
  const out = await r.json().catch(() => ({ ok: false, error: `compiler HTTP ${r.status}` }));
  res.status(r.ok ? 200 : r.status).json(out);
}
