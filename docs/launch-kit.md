# firmloop launch kit

## Name

**firmloop** stays. It passes the say-it test (two plain syllables, spelled the way it sounds), it
is already public and linked from github.com/Anshmamgain and anshmamgain.com, and the loop (the
compiler checks the code, errors go back to Claude) is still the part nobody else has.

Alternates considered:

- **kitloop**: says "you get the whole kit", but sounds like a toy brand.
- **protoprompt**: says "prompt to prototype", but it is three syllables and easy to mistype.

## One-liner

Describe a device. Get the 3D enclosure, the parts list and compiled ESP32 firmware.

## GitHub description (under 350 characters)

Describe a device, get the 3D enclosure, a priced parts list and compiled ESP32 firmware. Claude
picks the parts and writes the code, OpenCascade builds the case in your browser, and compile
errors loop back to Claude until it builds.

## Topics

esp32, firmware, arduino, 3d-printing, cad, opencascade, enclosure, bom, hardware, iot, claude,
llm, ai-agents, web-serial, threejs

## Social preview

`docs/social-preview.png` (1280 x 640). GitHub has no API for it: upload it once in the repo's
Settings > General > Social preview.

## README first screen

Patterns taken from strong first screens (ollama, excalidraw, WLED, ESPHome, shadcn/ui): the name
and a picture of the product in the first view, one promise line, then a short row of links (live
demo first). The pain comes right after, in two lines a reader can check against their own week.

## X thread (draft, his voice)

1/ A hardware startup raised $1M to turn ideas into devices. 3 months in, they still couldn't. I
built it for them for free as part of my interview. They wanted someone in the office. Their loss.
It's open source now: firmloop.

2/ Type "a doorbell that chimes when someone walks up". You get a 3D printable case sized to the
parts, a parts list with real prices and buy links ($60.52), and ESP32 firmware that already
compiled.

3/ The model never decides it's right. Code checks every pin. The compiler checks the code. Errors
go back to Claude until it builds. In one demo the first sketch failed on its own and Claude fixed
it from the compiler's output in 54 s.

4/ The CAD runs in your browser (OpenCascade in WebAssembly). The demo replays real runs, free.
Bring your own key for your own idea: about 1 cent a build.

5/ Try it: anshmamgain.com/firmloop
Code: github.com/Anshmamgain/firmloop
