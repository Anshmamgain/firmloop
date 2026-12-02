"""firmloop compiler: compile one Arduino sketch with arduino-cli and return the firmware.

Routes (an AWS Lambda function URL, or Docker with the Lambda runtime emulator):
  POST /compile {"sketch": "...", "fqbn": "esp32:esp32:XIAO_ESP32S3"}
       -> {"ok", "log", "seconds", "errors"?, "bin_b64"?, "bin_size"?, "flash_used"?}
  GET  /health  -> {"ok": true, "fqbns": [...], "default": "..."}

If COMPILER_TOKEN is set, every request must send it in the x-compiler-token header.
The handler only compiles the sketch, it never runs it. See "Security model" in the README.
"""
import base64
import hmac
import json
import os
import re
import shutil
import subprocess
import time

CLI = os.environ.get("ARDUINO_CLI", "/opt/arduino/bin/arduino-cli")
DEFAULT_FQBN = os.environ.get("DEFAULT_FQBN", "esp32:esp32:XIAO_ESP32S3")
ALLOWED_FQBNS = [f.strip() for f in os.environ.get(
    "ALLOWED_FQBNS", f"{DEFAULT_FQBN},esp32:esp32:esp32s3").split(",") if f.strip()]
PREBUILT = os.environ.get("PREBUILT_DIR", "/opt/prebuilt")  # core build for DEFAULT_FQBN, baked into the image
MAX_SKETCH_BYTES = 200_000
MAX_LOG_CHARS = 12_000
SECRET_ENV = ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN",
              "COMPILER_TOKEN", "ANTHROPIC_API_KEY")

# --- sketch guard -------------------------------------------------------------------------------
# A compiler that accepts arbitrary source can be asked to read files: `#include "/proc/self/environ"`
# prints the file in the error output, and `.incbin` embeds it in the binary. These rules reject the
# direct forms. The output scan below is the backstop for anything that gets past them.
_SPLICE = re.compile(r"\\\r?\n")  # line continuations, so `/pr\<newline>oc` is seen as `/proc`
_RULES = [
    (re.compile(r'#\s*include\s*[<"]\s*(?:[/\\~]|[A-Za-z]:)'), "includes with an absolute path"),
    (re.compile(r'#\s*include\s*[<"][^>"\n]*\.\.'), "includes with a parent path"),
    (re.compile(r"incbin|#\s*embed\b|__has_include|#\s*pragma\s+GCC\s+dependency"), "file embedding directives"),
    (re.compile(r"/(?:proc|etc|var|root|dev|sys|opt)/"), "system paths"),
]


def check_sketch(sketch) -> str | None:
    """Return why a sketch is rejected, or None when it may be compiled."""
    if not isinstance(sketch, str) or not sketch.strip():
        return "sketch is empty"
    if len(sketch.encode()) > MAX_SKETCH_BYTES:
        return f"sketch is larger than {MAX_SKETCH_BYTES // 1000} KB"
    text = _SPLICE.sub("", sketch)
    for rule, what in _RULES:
        if rule.search(text):
            return f"{what} are not allowed in a sketch"
    return None


# --- output scan --------------------------------------------------------------------------------
def _secret_chunks() -> set[bytes]:
    """20-character windows (stride 10) of every secret in this process's environment.
    Any leak of 30+ consecutive characters of a secret contains at least one window."""
    chunks = set()
    for name in SECRET_ENV:
        value = os.environ.get(name, "")
        if len(value) < 12:
            continue
        size = min(20, len(value))
        chunks.update(value[i:i + size].encode() for i in range(0, len(value) - size + 1, 10))
        chunks.add(value[-size:].encode())
    return chunks


def leaks_secret(blob: bytes) -> bool:
    return any(chunk in blob for chunk in _secret_chunks())


# --- compile ------------------------------------------------------------------------------------
_ANSI = re.compile(r"\x1b\[[0-9;]*m")


def _paths(fqbn: str) -> tuple[str, str]:
    # The default board keeps the exact paths the image was pre-built with, so arduino-cli
    # reuses the compiled core and only builds the sketch (2-7 s instead of minutes).
    if fqbn == DEFAULT_FQBN:
        return "/tmp/sketch", "/tmp/build"
    slug = re.sub(r"[^A-Za-z0-9]+", "_", fqbn)
    return f"/tmp/{slug}/sketch", f"/tmp/{slug}/build"


def _compiler_env() -> dict:
    """The compiler gets PATH, HOME and the arduino-cli settings, and nothing else:
    no cloud credentials and no token in its environment."""
    env = {k: v for k, v in os.environ.items() if k.startswith("ARDUINO_")}
    env.update(PATH=os.environ.get("PATH", "/usr/local/bin:/usr/bin:/bin"), HOME="/tmp")
    return env


def compile_sketch(body: dict) -> tuple[int, dict]:
    started = time.time()
    fqbn = body.get("fqbn") or DEFAULT_FQBN
    if fqbn not in ALLOWED_FQBNS:
        return 400, {"error": f"board {fqbn} is not enabled on this compiler", "fqbns": ALLOWED_FQBNS}
    problem = check_sketch(body.get("sketch"))
    if problem:
        return 400, {"error": problem}

    sketch_dir, build_dir = _paths(fqbn)
    if fqbn == DEFAULT_FQBN and not os.path.isdir(build_dir) and os.path.isdir(PREBUILT):
        shutil.copytree(PREBUILT, build_dir)
    os.makedirs(sketch_dir, exist_ok=True)
    os.makedirs(build_dir, exist_ok=True)
    with open(os.path.join(sketch_dir, "sketch.ino"), "w") as f:
        f.write(body["sketch"])
    merged = os.path.join(build_dir, "sketch.ino.merged.bin")
    if os.path.exists(merged):
        os.remove(merged)  # never return a stale binary from an earlier compile

    proc = subprocess.run(
        [CLI, "compile", "--no-color", "--fqbn", fqbn, "--build-path", build_dir, "--jobs", "0", sketch_dir],
        capture_output=True, text=True, env=_compiler_env(), timeout=280,
    )
    log = _ANSI.sub("", (proc.stdout + "\n" + proc.stderr).strip())
    data = b""
    ok = proc.returncode == 0 and os.path.exists(merged)
    if ok:
        with open(merged, "rb") as f:
            data = f.read()
    if leaks_secret(log.encode()) or leaks_secret(data):
        return 400, {"error": "the compiler output contained server secrets, so it was withheld"}

    result = {"ok": ok, "fqbn": fqbn, "log": log[-MAX_LOG_CHARS:], "seconds": round(time.time() - started, 1)}
    if ok:
        # The merged image is padded with 0xFF to the full flash size. Erased flash reads 0xFF,
        # so dropping the tail is safe and keeps the response under Lambda's 6 MB limit.
        end = len(data.rstrip(b"\xff"))
        data = data[: (end + 4095) // 4096 * 4096]
        result.update(bin_b64=base64.b64encode(data).decode(), bin_size=len(data))
        m = re.search(r"Sketch uses (\d+) bytes \((\d+)%\)", log)
        if m:
            result["flash_used"] = f"{int(m.group(1)):,} bytes ({m.group(2)}% of flash)"
    else:
        errors = [ln for ln in log.splitlines() if "error" in ln.lower()]
        result["errors"] = "\n".join(errors[:40]) or log[-4000:]
    return 200, result


def health(_body: dict) -> tuple[int, dict]:
    return 200, {"ok": True, "fqbns": ALLOWED_FQBNS, "default": DEFAULT_FQBN}


ROUTES = {("POST", "/compile"): compile_sketch, ("GET", "/health"): health}


def _reply(code: int, body: dict) -> dict:
    return {"statusCode": code, "headers": {"content-type": "application/json"}, "body": json.dumps(body)}


def handler(event, context):
    http = event.get("requestContext", {}).get("http", {})
    method = http.get("method", "POST")
    if method == "OPTIONS":
        return {"statusCode": 204}
    token = os.environ.get("COMPILER_TOKEN", "")
    headers = {k.lower(): v for k, v in (event.get("headers") or {}).items()}
    if token and not hmac.compare_digest(headers.get("x-compiler-token", ""), token):
        return _reply(401, {"error": "bad or missing x-compiler-token"})
    route = ROUTES.get((method, event.get("rawPath") or "/compile"))
    if not route:
        return _reply(404, {"error": "unknown route"})
    raw = event.get("body") or "{}"
    if event.get("isBase64Encoded"):
        raw = base64.b64decode(raw).decode()
    try:
        return _reply(*route(json.loads(raw)))
    except subprocess.TimeoutExpired:
        return _reply(504, {"error": "compile took longer than 280 s"})
    except Exception as e:  # surface the reason to the caller
        return _reply(500, {"error": f"{type(e).__name__}: {e}"})
