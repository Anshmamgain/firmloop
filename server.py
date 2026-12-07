"""firmloop, run locally: describe a device, get the 3D design, the parts list and the firmware.

  python3 server.py            then open http://127.0.0.1:8787

The page does the work in the browser (the CAD kernel, the parts sheet, flashing over USB). This
server adds the two things a browser cannot do on its own:

  POST /api/claude    runs Claude through the Claude Code CLI on this machine, on your own Claude
                      subscription, in an empty temp folder with no tools and no saved session
  POST /api/compile   forwards a sketch to the compiler (the Docker image in compiler/, or AWS Lambda)

Settings come from the environment or a .env file next to this script (see .env.example):

  COMPILER_URL      a Lambda function URL, or the local Docker container (default)
  COMPILER_TOKEN    sent with each compile when the compiler requires one
  CLAUDE_MODEL      default claude-opus-5-5
  CLAUDE_CAP_PER_HOUR  default 30
"""
import json
import os
import ssl
import subprocess
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent


def load_dotenv(path: Path) -> None:
    if not path.exists():
        return
    for line in path.read_text().splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            key, value = line.split("=", 1)
            os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


load_dotenv(HERE / ".env")

RIE_PATH = "/2015-03-31/functions/function/invocations"
COMPILER_URL = os.environ.get("COMPILER_URL", "http://localhost:9000" + RIE_PATH).rstrip("/")
COMPILER_TOKEN = os.environ.get("COMPILER_TOKEN", "")
CLAUDE_BIN = os.environ.get("CLAUDE_BIN", "claude")
MODEL = os.environ.get("CLAUDE_MODEL", "claude-opus-5-5")
CAP_PER_HOUR = int(os.environ.get("CLAUDE_CAP_PER_HOUR", "30"))
CLI_TIMEOUT = 300
FQBN = "esp32:esp32:XIAO_ESP32S3"
# python.org builds of Python ship without root certificates; use the system bundle when present.
SSL_CTX = (ssl.create_default_context(cafile="/etc/ssl/cert.pem")
           if Path("/etc/ssl/cert.pem").exists() else ssl.create_default_context())


# --- compiler -----------------------------------------------------------------------------------
def call_compiler(route: str, body: dict | None = None) -> tuple[int, dict]:
    """POST to a Lambda function URL, or wrap the request in a function-URL event for the
    Lambda runtime emulator that the compiler image runs locally."""
    headers = {"content-type": "application/json"}
    if COMPILER_TOKEN:
        headers["x-compiler-token"] = COMPILER_TOKEN
        headers["x-demo-token"] = COMPILER_TOKEN  # older deployments use this header name
    method = "GET" if body is None else "POST"
    local = COMPILER_URL.endswith(RIE_PATH)
    if local:
        event = {"rawPath": route, "headers": headers, "body": json.dumps(body or {}),
                 "requestContext": {"http": {"method": method}}}
        req = urllib.request.Request(COMPILER_URL, data=json.dumps(event).encode(), method="POST")
    else:
        req = urllib.request.Request(COMPILER_URL + route, method=method, headers=headers,
                                     data=None if body is None else json.dumps(body).encode())
    try:
        with urllib.request.urlopen(req, timeout=300, context=SSL_CTX) as r:
            data = json.loads(r.read())
            if local:  # unwrap the function-URL response
                return data.get("statusCode", 500), json.loads(data.get("body") or "{}")
            return r.status, data
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read())
        except Exception:
            return e.code, {"error": f"compiler HTTP {e.code}"}
    except urllib.error.URLError as e:
        return 503, {"error": f"compiler not reachable at {COMPILER_URL}: {e.reason}"}


# --- Claude -------------------------------------------------------------------------------------
_calls: list[float] = []
_cli_lock = threading.Lock()


def under_cap() -> bool:
    """Cap live Claude runs per hour, so a shared link cannot burn your subscription."""
    now = time.time()
    _calls[:] = [t for t in _calls if now - t < 3600]
    if len(_calls) >= CAP_PER_HOUR:
        return False
    _calls.append(now)
    return True


def _clean_env() -> dict:
    """Run the CLI like a fresh terminal would: drop variables inherited from a parent Claude
    session (a proxy base URL, session ids) so the CLI uses its own login."""
    return {k: v for k, v in os.environ.items()
            if not k.startswith(("ANTHROPIC_", "CLAUDE_CODE_", "CLAUDE_AGENT_"))
            and k not in ("CLAUDECODE", "CLAUDE_PID")}


def claude_cli(system: str, prompt: str, schema: dict | None) -> dict:
    """One Claude Code CLI run with no tools. With a schema the reply is JSON that matches it."""
    cmd = [CLAUDE_BIN, "-p", prompt, "--model", MODEL, "--output-format", "json",
           "--system-prompt", system, "--tools", "", "--strict-mcp-config",
           "--disable-slash-commands", "--no-session-persistence"]
    if schema:
        cmd += ["--json-schema", json.dumps(schema)]
    started = time.time()
    with _cli_lock, tempfile.TemporaryDirectory() as cwd:  # empty folder: no CLAUDE.md, no files
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=CLI_TIMEOUT,
                              cwd=cwd, env=_clean_env())
    try:
        d = json.loads(proc.stdout)
    except Exception:
        raise RuntimeError((proc.stderr or proc.stdout or f"exit {proc.returncode}").strip()[:300])
    if d.get("is_error"):
        raise RuntimeError(str(d.get("result", "CLI error"))[:300])
    seconds = round(time.time() - started, 1)
    used = ", ".join((d.get("modelUsage") or {}).keys()) or MODEL
    out = {"model": f"{used} via Claude Code", "seconds": seconds}
    if schema:
        data = d.get("structured_output")
        if not isinstance(data, dict):
            data = json.loads(d.get("result", ""))
        out["data"] = data
    else:
        out["text"] = d.get("result", "")
    return out


# --- HTTP ---------------------------------------------------------------------------------------
class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(HERE / "web"), **kw)

    def end_headers(self):
        self.send_header("cache-control", "no-store")
        super().end_headers()

    def do_GET(self):
        if self.path.split("?")[0] == "/api/config":
            return self._send(200, {"compile": True, "claude": "cli", "model": MODEL})
        return super().do_GET()

    def do_POST(self):
        try:
            body = json.loads(self.rfile.read(int(self.headers.get("content-length", 0))) or b"{}")
            route = urllib.parse.urlparse(self.path).path
            if route == "/api/compile":
                code, out = call_compiler("/compile", {"sketch": str(body.get("sketch", "")), "fqbn": FQBN})
            elif route == "/api/claude":
                if not under_cap():
                    code, out = 429, {"error": f"limit of {CAP_PER_HOUR} Claude runs an hour reached"}
                else:
                    out = claude_cli(str(body["system"]), str(body["prompt"]), body.get("schema"))
                    code = 200
                    print(f"/api/claude: {out['model']} {out['seconds']} s", flush=True)
            else:
                code, out = 404, {"error": "unknown route"}
        except Exception as e:
            code, out = 500, {"error": f"{type(e).__name__}: {e}"}
        self._send(code, out)

    def log_message(self, fmt, *args):  # keep the terminal readable
        pass

    def _send(self, code: int, body: dict):
        data = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def warm_up() -> None:
    """A fresh Lambda container can spend a minute pulling the image on its first compile.
    Compile the reference sketch once in the background so the first real compile is fast."""
    started = time.time()
    _, out = call_compiler("/compile", {"sketch": (HERE / "compiler" / "warm" / "warm.ino").read_text(), "fqbn": FQBN})
    state = "ready" if out.get("ok") else f"not ready: {out.get('error') or str(out.get('errors', ''))[:200]}"
    print(f"Compiler {state} ({time.time() - started:.0f} s)", flush=True)


def check_claude() -> None:
    try:
        r = subprocess.run([CLAUDE_BIN, "auth", "status"], capture_output=True, text=True,
                           timeout=30, env=_clean_env())
        print(f"Claude Code CLI: logged in={json.loads(r.stdout).get('loggedIn')}", flush=True)
    except Exception as e:
        print(f"Claude Code CLI not found or not logged in ({e}). Run `claude` and /login.", flush=True)


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 8787))
    where = "local Docker" if COMPILER_URL.endswith(RIE_PATH) else urllib.parse.urlparse(COMPILER_URL).hostname
    print(f"firmloop on http://127.0.0.1:{port}  (Claude: {MODEL} via Claude Code; compiler: {where})", flush=True)
    check_claude()
    threading.Thread(target=warm_up, daemon=True).start()
    ThreadingHTTPServer.request_queue_size = 64  # the page loads ~10 modules at once; the default 5 resets some
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
