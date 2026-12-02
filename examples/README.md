# Examples

`forced-bug/` is the record of a live run on AWS Lambda (arduino-cli 1.6, esp32 core 4.0.0):

| File | What it is |
|---|---|
| `1-broken.ino` | The sketch with a planted bug: a missing `;` and `dealy(2000)` |
| `2-compile-errors.log` | The compiler's real output: 3 errors in 4.9 s |
| `3-fixed.ino` | Claude's fix, written from those errors alone |
| `4-compile-ok.log` | The second compile: 304,533 bytes, 9% of flash, 2.3 s |

`replay.json` holds the Claude side of that run. `FIRMLOOP_CLAUDE=replay python3 server.py` uses it
to demo the loop without Claude access; the page labels every replayed step.
