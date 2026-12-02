#!/usr/bin/env python3
"""Stands in for arduino-cli in tests: `compile ... --build-path DIR SKETCH_DIR`.
Fails like gcc when the sketch calls dealy(); otherwise writes a padded merged binary."""
import os
import sys

args = sys.argv[1:]
build = args[args.index("--build-path") + 1]
sketch = open(os.path.join(args[-1], "sketch.ino")).read()
if "dealy(" in sketch:
    print("/tmp/sketch/sketch.ino:23:3: error: 'dealy' was not declared in this scope; did you mean 'delay'?",
          file=sys.stderr)
    sys.exit(1)
if "LEAK" in sketch:  # simulate a binary that embedded the server's token
    payload = os.environ.get("ARDUINO_FAKE_LEAK", "").encode()
else:
    payload = b""
os.makedirs(build, exist_ok=True)
with open(os.path.join(build, "sketch.ino.merged.bin"), "wb") as f:
    f.write(b"\xe9" + b"\x00" * 5000 + payload + b"\xff" * 100_000)
print("Sketch uses 304533 bytes (9%) of program storage space. Maximum is 3342336 bytes.")
