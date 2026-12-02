# firmloop

**Describe a device in plain English. Get firmware you can flash from the browser.**

Claude writes the Arduino sketch, a cloud compiler builds it for the ESP32-S3, compile errors go
straight back to Claude (up to 3 fixes), and the browser flashes the binary over USB with Web Serial.
Nothing to install for the person on the other end, not even a toolchain.

![firmloop demo: idea, sketch, forced compile error, Claude's fix, compiled firmware](docs/demo.gif)

<sub>A real run, sped up during the waits: Claude Opus 5.5 writes the sketch (15 s), a bug is planted on
purpose, the compiler rejects it with 3 errors, Claude fixes it from the compiler's own output (13 s),
and the second compile produces a 305,221-byte ESP32-S3 image. 51 s from idea to firmware.
[MP4 version](docs/demo.mp4).</sub>

## Why it's built this way

- **The compiler is the ground truth, not the model.** Claude never decides that code is correct.
  `arduino-cli` does, and its errors are the only feedback Claude gets. The loop stops when the
  compiler is happy or after 3 fixes.
- **2-7 s compiles in a serverless function.** The ESP32 core takes minutes to build from scratch. The
  Docker image compiles a reference sketch at build time, at the same paths the handler uses, and keeps
  the build folder. On a cold start the handler copies it back, so `arduino-cli` reuses the compiled
  core and only builds your sketch.
- **A 3.2 GB image instead of 8 GB.** Only ESP32-S3 boards are targeted, so the toolchains for the
  other chips are emptied, but their version folders stay so `arduino-cli` still sees a complete platform.
- **Responses fit in Lambda's 6 MB limit.** A merged image is padded with `0xFF` to the full flash size.
  Erased flash reads `0xFF` anyway, so the tail is trimmed to the next 4 KB boundary before returning it.
- **No API key needed.** By default Claude runs through the Claude Code CLI on your machine, on your own
  Claude subscription, in an empty temp folder with no tools and no saved session. Switch to the
  Anthropic API (with server-side refusal fallbacks) with one environment variable.
- **It treats source code as hostile.** A compile service is a file-read service if you're careless.
  See [Security model](#security-model).

## Quick start

You need Python 3.10+, Chrome or Edge (for Web Serial), and one way to run Claude: the
[Claude Code CLI](https://code.claude.com) logged in, or an `ANTHROPIC_API_KEY`.

**1. Run the compiler.** Locally in Docker (about 3 GB, built once):

```bash
docker build -t firmloop-compiler compiler
docker run --rm -p 9000:8080 firmloop-compiler
```

Or on AWS Lambda (arm64, logs-only IAM role, token-guarded function URL; writes `.env` for you):

```bash
AWS_PROFILE=you ./deploy/aws-lambda.sh
```

**2. Run the app** and open http://127.0.0.1:8787:

```bash
python3 server.py
```

Tick **Show the auto-fix** to plant a real bug before the first compile and watch the loop repair it.
No Claude access yet? `FIRMLOOP_CLAUDE=replay python3 server.py` replays the recorded run in
[`examples/`](examples/) while compiles stay live.

## How it works

```
 browser ──/generate──▶ server.py ──▶ Claude (Claude Code CLI or Anthropic API) ──▶ sketch
    │                                                                                  │
    │      ┌───────────────────────── up to 3 times ─────────────────────────┐         │
    └──/compile──▶ server.py ──▶ compiler (Lambda or Docker) ──▶ errors ──▶ /fix ──▶ Claude
                                         │
                                         └─ ok ──▶ merged .bin ──▶ browser ──▶ esptool-js ──▶ USB
```

| Piece | File | Notes |
|---|---|---|
| Page | [`web/index.html`](web/index.html) | Board picker, steps, sketch / log / fix history, Web Serial flashing with esptool-js |
| Local server | [`server.py`](server.py) | Serves the page, calls Claude, proxies compiles, caps live Claude runs per hour |
| Prompts and boards | [`prompts.py`](prompts.py), [`boards.py`](boards.py) | Pin facts per board, the library allow-list, a JSON schema for the reply |
| Compiler | [`compiler/app.py`](compiler/app.py), [`compiler/Dockerfile`](compiler/Dockerfile) | One Lambda handler: `POST /compile`, `GET /health` |
| Deploy | [`deploy/aws-lambda.sh`](deploy/aws-lambda.sh) | ECR, role, function, URL, `.env` |
| Tests | [`tests/`](tests/) | `python3 -m unittest discover -s tests` (no Docker needed: a fake `arduino-cli` stands in) |

### Compiler API

```http
POST /compile
x-compiler-token: <token, if COMPILER_TOKEN is set>

{"sketch": "void setup(){} void loop(){}", "fqbn": "esp32:esp32:XIAO_ESP32S3"}
```

Returns `{ok, log, seconds}` plus `bin_b64`, `bin_size`, `flash_used` on success, or `errors` (the
error lines only, ready to hand to a model) on failure.

### Boards

| Key | Board | FQBN |
|---|---|---|
| `xiao_esp32s3` (default, core pre-built) | Seeed XIAO ESP32-S3 | `esp32:esp32:XIAO_ESP32S3` |
| `esp32s3_devkitc` | Espressif ESP32-S3-DevKitC-1 | `esp32:esp32:esp32s3` |

Add a board in [`boards.py`](boards.py) with its pin facts, and enable its FQBN in the compiler's
`ALLOWED_FQBNS`. Boards other than the default build their core on their first compile in a container.

## Security model

The compiler accepts arbitrary C++ from the internet, so it is built to assume the source is hostile:

1. **It never runs the code.** It only compiles it. The build recipes come from the image, not the request.
2. **The sketch guard** rejects absolute and parent-directory includes, `.incbin`, `#embed`,
   `__has_include`, `#pragma GCC dependency`, and system paths such as `/proc/`, after joining line
   continuations so `/pr\⏎oc` doesn't slip through.
3. **The compiler process gets a scrubbed environment:** `PATH`, `HOME` and the `ARDUINO_*` settings.
   No cloud credentials, no token.
4. **Output scan, the backstop.** Macro tricks can hide a path from any pattern list. So before
   anything is returned, the compile log and the binary are searched for 20-character windows of every
   secret in the handler's own environment (AWS keys, session token, compiler token). A match withholds
   the whole response.
5. **Least privilege.** `deploy/aws-lambda.sh` creates a role that can only write CloudWatch logs, so
   even a leaked session credential can do nothing useful. The function URL requires a random token.
6. **Limits:** 200 KB per sketch, 280 s per compile, an allow-list of boards, and a cap on live Claude
   runs per hour in the local server.

## Status

- Verified live: the generate, compile, fix, recompile loop on AWS Lambda (see the demo and
  [`examples/forced-bug/`](examples/forced-bug/)). The output is a valid ESP32-S3 image: it starts with
  the `0xE9` magic byte and carries chip ID `0x0009`.
- The flash path uses esptool-js 0.7.1 over Web Serial, writing the merged image at `0x0`. It has not
  been run against a physical board in this repo yet.
- Next: ESP32-C3 and C6 boards, a per-project library allow-list, and a serial monitor that feeds
  runtime errors (not just compile errors) back to Claude.

## License

MIT, by [Ansh Mamgain](https://github.com/Anshmamgain).
