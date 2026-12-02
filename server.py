"""firmloop: describe a device, get flashable ESP32 firmware.

Claude writes the Arduino sketch, a cloud compiler builds it, compile errors go back to Claude
(up to 3 fixes), and the browser flashes the binary over Web Serial.

  python3 server.py            then open http://127.0.0.1:8787 in Chrome or Edge

Settings come from the environment or a .env file next to this script (see .env.example):

  FIRMLOOP_CLAUDE   cli     Claude Code CLI on this machine, on your Claude subscription (default)
                    api     Anthropic API: needs ANTHROPIC_API_KEY and `pip install anthropic`
                    replay  a recorded run from examples/replay.json, for offline demos
  COMPILER_URL      the compiler: a Lambda function URL, or the local Docker container (default)
  COMPILER_TOKEN    sent as x-compiler-token when the compiler requires one
"""
import json
import os
import re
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

import prompts
from boards import BOARDS, DEFAULT_BOARD, board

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
BACKEND = os.environ.get("FIRMLOOP_CLAUDE", "cli")
CLAUDE_BIN = os.environ.get("CLAUDE_BIN", "claude")
MODEL = os.environ.get("CLAUDE_MODEL", "claude-opus-5-5")
CAP_PER_HOUR = int(os.environ.get("CLAUDE_CAP_PER_HOUR", "30"))
REPLAY = HERE / "examples" / "replay.json"
CLI_TIMEOUT = 240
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
_api_client = None


def under_cap() -> bool:
    """Cap live Claude runs per hour, so a shared demo link cannot burn your subscription."""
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


def _extract(d: dict) -> dict:
    so = d.get("structured_output")
    if isinstance(so, dict) and so.get("sketch"):
        return so
    text = d.get("result", "")
    try:
        obj = json.loads(text)
        if obj.get("sketch"):
            return obj
    except Exception:
        pass
    m = re.search(r"```(?:cpp|c\+\+|arduino|ino|c)?\n(.*?)```", text, re.S)
    if m:
        return {"sketch": m.group(1).strip() + "\n", "notes": text[: m.start()].strip()[:400]}
    raise RuntimeError("the CLI reply had no sketch")


def claude_cli(system: str, prompt: str) -> dict:
    cmd = [CLAUDE_BIN, "-p", prompt, "--model", MODEL, "--output-format", "json",
           "--system-prompt", system, "--json-schema", json.dumps(prompts.SKETCH_SCHEMA),
           "--tools", "", "--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence"]
    started = time.time()
    with tempfile.TemporaryDirectory() as cwd:  # empty folder: no project CLAUDE.md, no files
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=CLI_TIMEOUT,
                              cwd=cwd, env=_clean_env())
    try:
        d = json.loads(proc.stdout)
    except Exception:
        raise RuntimeError((proc.stderr or proc.stdout or f"exit {proc.returncode}").strip()[:300])
    if d.get("is_error"):
        raise RuntimeError(str(d.get("result", "CLI error"))[:300])
    out = _extract(d)
    used = ", ".join((d.get("modelUsage") or {}).keys()) or MODEL
    out["model"] = f"{used} via Claude Code ({time.time() - started:.0f} s)"
    return out


def claude_api(system: str, prompt: str) -> dict:
    global _api_client
    import anthropic  # optional dependency, only for FIRMLOOP_CLAUDE=api
    if _api_client is None:
        _api_client = anthropic.Anthropic()
    started = time.time()
    response = _api_client.beta.messages.create(
        model=MODEL,
        max_tokens=16000,
        system=system,
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",  # a declined request is retried on a fallback model in the same call
        output_config={"effort": "medium", "format": {"type": "json_schema", "schema": prompts.SKETCH_SCHEMA}},
        messages=[{"role": "user", "content": prompt}],
    )
    if response.stop_reason == "refusal":
        raise RuntimeError("Claude declined this request")
    text = "".join(b.text for b in response.content if b.type == "text")
    out = json.loads(text)
    out["model"] = f"{response.model} via the Anthropic API ({time.time() - started:.0f} s)"
    return out


_replay_step = 0


def replay(route: str, reason: str) -> dict:
    global _replay_step
    if not REPLAY.exists():
        raise RuntimeError(f"Claude failed ({reason}) and there is no recorded run")
    data = json.loads(REPLAY.read_text())
    if route == "/generate":
        _replay_step = 0
        out = dict(data["generate"])
    else:
        out = dict(data["fixes"][min(_replay_step, len(data["fixes"]) - 1)])
        _replay_step += 1
    out["model"] = f"REPLAY of a recorded {data.get('model', 'Claude')} run ({reason})"
    return out


def ask_claude(route: str, body: dict) -> dict:
    system = prompts.system_prompt(body.get("board"))
    prompt = prompts.generate_prompt(body) if route == "/generate" else prompts.fix_prompt(body)
    if BACKEND == "replay":
        return replay(route, "replay mode")
    try:
        if not under_cap():
            raise RuntimeError(f"limit of {CAP_PER_HOUR} live Claude runs an hour reached")
        if BACKEND == "api":
            return claude_api(system, prompt)
        with _cli_lock:  # one CLI run at a time
            return claude_cli(system, prompt)
    except Exception as e:
        reason = f"{type(e).__name__}: {e}"
        print(f"{route}: Claude failed, using the recorded run. {reason}", flush=True)
        return replay(route, f"live call failed: {reason}")


# --- HTTP ---------------------------------------------------------------------------------------
class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(HERE / "web"), **kw)

    def do_GET(self):
        if self.path.split("?")[0] == "/boards":
            boards = [{"key": k, "name": v["name"], "fqbn": v["fqbn"]} for k, v in BOARDS.items()]
            return self._send(200, {"boards": boards, "default": DEFAULT_BOARD, "claude": BACKEND})
        return super().do_GET()

    def do_POST(self):
        try:
            body = json.loads(self.rfile.read(int(self.headers.get("content-length", 0))) or b"{}")
            route = urllib.parse.urlparse(self.path).path
            if route == "/compile":
                code, out = call_compiler("/compile", {"sketch": body.get("sketch", ""),
                                                       "fqbn": board(body.get("board"))["fqbn"]})
            elif route in ("/generate", "/fix"):
                out = ask_claude(route, body)
                code = 200
                print(f"{route}: {out['model']}", flush=True)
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
    """A fresh Lambda container can spend a minute or two pulling the image on its first compile.
    Compile the reference sketch once in the background so the first real compile is fast."""
    started = time.time()
    code, out = call_compiler("/compile", {"sketch": (HERE / "compiler" / "warm" / "warm.ino").read_text()})
    state = "ready" if out.get("ok") else f"not ready: {out.get('error') or str(out.get('errors', ''))[:200]}"
    print(f"Compiler {state} ({time.time() - started:.0f} s)", flush=True)


def check_claude() -> None:
    if BACKEND == "cli":
        try:
            r = subprocess.run([CLAUDE_BIN, "auth", "status"], capture_output=True, text=True,
                               timeout=30, env=_clean_env())
            st = json.loads(r.stdout)
            print(f"Claude Code CLI: logged in={st.get('loggedIn')}", flush=True)
        except Exception as e:
            print(f"Claude Code CLI not found or not logged in ({e}). Run `claude` and /login.", flush=True)
    elif BACKEND == "api" and not os.environ.get("ANTHROPIC_API_KEY"):
        print("FIRMLOOP_CLAUDE=api but ANTHROPIC_API_KEY is not set.", flush=True)


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 8787))
    where = "local Docker" if COMPILER_URL.endswith(RIE_PATH) else urllib.parse.urlparse(COMPILER_URL).hostname
    print(f"firmloop on http://127.0.0.1:{port}  (Claude: {BACKEND}, {MODEL}; compiler: {where})", flush=True)
    check_claude()
    threading.Thread(target=warm_up, daemon=True).start()
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
