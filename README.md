<p align="center">
  <a href="https://anshmamgain.com/firmloop"><img src="docs/hero.svg" alt="firmloop: describe a device, get the 3D enclosure, the parts list and ESP32 firmware ready to flash" width="100%"></a>
</p>

<h3 align="center">One prompt in. A case you can print, parts you can order, ESP32 firmware ready to flash.</h3>

<p align="center">
  <a href="https://anshmamgain.com/firmloop"><b>Live demo</b></a> ·
  <a href="#quickstart">Quickstart</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#faq">FAQ</a>
</p>

---

A hardware startup raised $1M to turn ideas into devices. Three months later, they still could not
get from an idea to a working build. I built this for them for free, as part of my interview. They
never ran it: they wanted someone in the office, not remote. Their loss. So it is open source now.

## The problem

Going from "I want a doorbell that chimes when someone walks up" to a device on your desk takes
three tools and a lost week:

- **CAD** to design a case that actually fits the boards, with a hole where the USB port is.
- **Twenty browser tabs** to pick a microcontroller and sensors that work together, and to price them.
- **The Arduino compiler**, which rejects the first, second and third try.

## What firmloop does

Type one sentence. firmloop gives you all three, checked:

| You get | What it is | From the doorbell demo |
|---|---|---|
| **A 3D design** | An enclosure sized around the real parts, a USB-C cut-out where the board's port sits, screw posts and a lid that prints without supports. STEP for CAD, STL for your printer. | 61 x 87 x 28 mm, 44 g of PLA |
| **A parts list** | Every part with quantity, real price and a buy link, plus cables and screws, as an Excel sheet with live totals and a wiring tab. | $60.52 across 10 lines |
| **Firmware** | An Arduino sketch for the ESP32-S3, wired to the exact pins in the plan and ready to flash. Each demo also carries its compiled `.bin`, which flashes from the browser over USB. | 336,305 bytes, compiled first try |

<p align="center"><img src="docs/render-plant.png" alt="The plant monitor demo: enclosure base with the board and sensors inside, lid floating above with the screen window and light ring holes, soil probe beside it" width="70%"></p>
<p align="center"><sub>The plant monitor demo, straight from firmloop's viewer. The lid floats so you can see every part inside.</sub></p>

## Why you can trust the output

The model never gets to say "this is correct". Code checks it, and the errors go back to Claude:

- **Every pin is checked before anything is built.** I2C parts share the right bus pins, analog
  sensors land on pins with an ADC, and no two signals fight over one GPIO.
- **The compiler is the judge.** `arduino-cli` builds the sketch. Its error lines go back to Claude,
  up to 3 times, until it compiles. In the focus timer demo the first sketch failed on its own, and
  Claude fixed it from the compiler's output in 54 s.
- **The case is laid out by code, not drawn by a model.** Claude picks the parts; a deterministic
  layout places them, so the box always fits what is in it. Tests check that no part overlaps
  another or pokes through a wall.
- **Prices come from vendor pages.** Each price and link was read from the Adafruit, Seeed or DFRobot
  product page on 7 Dec 2026, and the sheet says so.

## Quickstart

**Try it in the browser:** [anshmamgain.com/firmloop](https://anshmamgain.com/firmloop). A real run
plays by itself. No sign-up, nothing to pay. Click a demo, open the 3D model, download the files.

**Build your own idea:** click **Use your own API key** and paste an Anthropic key. It goes from your
browser straight to Anthropic; no firmloop server ever sees it. On Claude Haiku 5.5 a build costs
about 1 cent. You get the 3D files, the parts sheet and the `.ino`, ready to
[flash yourself](#flash-it-yourself).

**Run it on your machine** (compiles too, on your own Claude subscription, no API key):

```bash
git clone https://github.com/Anshmamgain/firmloop && cd firmloop
docker build -t firmloop-compiler compiler      # arduino-cli + ESP32 core, about 3 GB, once
docker run --rm -p 9000:8080 firmloop-compiler &
python3 server.py                               # then open http://127.0.0.1:8787
```

`server.py` runs Claude through the [Claude Code CLI](https://code.claude.com) you are already logged
in to. Prefer AWS? `AWS_PROFILE=you ./deploy/aws-lambda.sh` puts the compiler on Lambda and writes
`.env` for you.

## Flash it yourself

Plug the XIAO ESP32-S3 in over USB-C, put the downloaded `.ino` in a folder with the same name, then:

```bash
arduino-cli core install esp32:esp32 --additional-urls https://espressif.github.io/arduino-esp32/package_esp32_index.json
arduino-cli compile --upload --fqbn esp32:esp32:XIAO_ESP32S3 -p /dev/cu.usbmodem101 my-device   # your port: arduino-cli board list
```

If the sketch uses a sensor library, install it first, for example
`arduino-cli lib install "Adafruit NeoPixel" "Adafruit SSD1306" "Adafruit BME280 Library"`. Prefer a
window? Open the `.ino` in the Arduino IDE, pick **XIAO_ESP32S3** and press Upload. A demo's `.bin`
flashes as is: `esptool.py --chip esp32s3 write_flash 0x0 flat-doorbell-chime.merged.bin`.

## How it works

```mermaid
flowchart LR
    P["Your sentence"] --> PL["Claude plans<br/>parts, pins, behaviour"]
    PL --> CK{"Plan checker"}
    CK -- "problems" --> PL
    CK --> CAD["OpenCascade in your browser<br/>STEP + STL"]
    CK --> BOM["Parts sheet<br/>.xlsx"]
    CK --> FW["Claude writes<br/>the firmware"]
    FW --> CC{"arduino-cli"}
    CC -- "errors" --> FW
    CC --> BIN[".bin<br/>flash over USB"]
```

| Piece | Where | What it does |
|---|---|---|
| Catalog | [`web/lib/catalog.js`](web/lib/catalog.js) | 27 parts with prices, links, pin facts, sizes and how to drive each one |
| Plan + checker | [`web/lib/plan.js`](web/lib/plan.js) | The JSON schema Claude fills in, and the rules every plan must pass |
| 3D design | [`web/lib/cad.js`](web/lib/cad.js), [`cad-worker.js`](web/lib/cad-worker.js) | Layout, enclosure and part models with [replicad](https://replicad.xyz) (OpenCascade in WebAssembly), in a worker |
| Viewer | [`web/lib/viewer.js`](web/lib/viewer.js) | three.js, parts drop in as they are built |
| Parts sheet | [`web/lib/sheet.js`](web/lib/sheet.js) | ExcelJS workbook: Parts, Wiring, Build |
| Pipeline | [`web/lib/pipeline.js`](web/lib/pipeline.js) | Plan, check, write, compile, fix: the same code runs live, locally and in the demo recorder |
| Compiler | [`compiler/`](compiler/) | One Lambda image: arduino-cli, the ESP32 core pre-built, a hostile-input guard |
| Demo runs | [`web/demo/`](web/demo/) | 3 real recorded runs, firmware binaries included, made with [`scripts/record.mjs`](scripts/record.mjs) |

The compiler treats every sketch as hostile: it never runs code, blocks file-reading includes, gives
the build a scrubbed environment, and scans its output for its own secrets before replying. Details
are in [`compiler/app.py`](compiler/app.py).

## FAQ

**Is the demo real?** Yes. Each demo is a recorded run of Claude Opus 5.5: the plan, the code, the
real compiler output and the firmware binary. The page replays it, so it costs nothing. The 3D model
and the Excel file are built live in your browser every time.

**What does it cost to use?** The demo is free. Your own ideas use your own Anthropic key: about
1 cent a build on Haiku, more on Sonnet or Opus. Running locally uses your Claude subscription.

**Does the hosted page compile my own idea?** No. Hosted compiling is off, so the page costs nothing
to run. The demos carry the real `.bin` from their recorded compiles. For your own idea you get the
`.ino`: flash it with the two commands in [Flash it yourself](#flash-it-yourself), or run firmloop
locally to get the compile-and-fix loop.

**Which boards and parts?** The Seeed XIAO ESP32-S3 (and the Sense version with a camera), plus 21
sensors, displays, lights, inputs, a relay, a servo, audio parts and a battery. Add a part in
[`catalog.js`](web/lib/catalog.js): its price, link, size, pins and one line on how to drive it.

**Has a firmloop device been printed and flashed?** Not yet. The firmware images are valid ESP32-S3
binaries (the tests check the magic byte and chip ID) and the case passes fit tests, but no board
has been flashed and no case printed so far. If you build one, open an issue with a photo.

**What if my idea needs a part that is not in the catalog?** Claude plans the closest version and
lists the gap; the sheet shows it as "not in catalog" so you can price it yourself.

## Tests

```bash
npm install && npm test                          # plan checker, 3D fit and export, parts sheet, demo replay
python3 -m unittest discover -s tests            # the compiler's guard, with a fake arduino-cli
```

## License

MIT. The CAD kernel ([replicad-opencascadejs](https://github.com/sgenoud/replicad), LGPL-2.1) loads
from a CDN at runtime and is not bundled.

---

<p align="center">Built by <a href="https://anshmamgain.com"><b>Ansh Mamgain</b></a></p>
