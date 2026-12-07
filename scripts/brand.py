#!/usr/bin/env python3
"""Draws firmloop's README hero (animated SVG) and the 1280x640 social preview (SVG; the PNG is
exported from it in a browser). The 3D image is a real frame from the doorbell demo, captured
from the page's own viewer, and every number comes from the recorded run in web/demo/.

  pip install fonttools brotli pillow && python3 scripts/brand.py
"""
import base64
import io
import json
from pathlib import Path

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
FONT = ROOT / "scripts" / "fonts" / "Archivo.ttf"
C = {"paper": "#f2efe6", "card": "#fffdf8", "ink": "#0f1f1a", "mute": "#5f6b66", "line": "#d6d9cf",
     "board": "#12604a", "copper": "#e0802f", "code": "#0f1f1a", "codeink": "#d9e6dc"}

LOGO = (  # web/logo.svg, drawn into a 64x64 box
    '<g fill="#e0802f"><rect x="4" y="19.5" width="10" height="5" rx="1.6"/><rect x="4" y="29.5" width="10" height="5" rx="1.6"/>'
    '<rect x="4" y="39.5" width="10" height="5" rx="1.6"/><rect x="50" y="19.5" width="10" height="5" rx="1.6"/>'
    '<rect x="50" y="29.5" width="10" height="5" rx="1.6"/><rect x="50" y="39.5" width="10" height="5" rx="1.6"/></g>'
    '<rect x="11" y="11" width="42" height="42" rx="10" fill="#12604a"/>'
    '<path d="M41.2 25.4 A11 11 0 1 0 43 34.6" fill="none" stroke="#f2efe6" stroke-width="4.6" stroke-linecap="round"/>'
    '<path d="M36.6 22.6 L42.4 24.6 L41.6 30.6" fill="none" stroke="#f2efe6" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"/>'
    '<circle cx="32" cy="32" r="3.2" fill="#e0802f"/>'
)


class Face:
    def __init__(self, family, wght, wdth=100):
        self.family = family
        self.font = instantiateVariableFont(TTFont(FONT), {"wght": wght, "wdth": wdth}, inplace=False)
        self.upm = self.font["head"].unitsPerEm
        self.cmap = self.font.getBestCmap()
        self.hmtx = self.font["hmtx"]
        self.used = set()

    def w(self, text, size, spacing=0.0):
        self.used.update(text)
        bad = [c for c in text if ord(c) not in self.cmap]
        if bad:
            raise SystemExit(f"Archivo has no glyph for {bad!r}")
        return sum(self.hmtx[self.cmap[ord(c)]][0] for c in text) * size / self.upm + spacing * len(text)

    def css(self):
        opts = Options()
        opts.flavor = "woff2"
        opts.layout_features = ["kern", "liga"]
        sub = Subsetter(opts)
        sub.populate(text="".join(sorted(self.used)) + " ")
        buf = io.BytesIO()
        self.font.save(buf)
        buf.seek(0)
        f = TTFont(buf)
        sub.subset(f)
        f.flavor = "woff2"
        out = io.BytesIO()
        f.save(out)
        return f"@font-face{{font-family:'{self.family}';src:url(data:font/woff2;base64,{base64.b64encode(out.getvalue()).decode()}) format('woff2');}}"


def esc(s):
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def render_b64(name, width, bg):
    im = Image.open(DOCS / f"render-{name}.png").convert("RGBA")
    im.thumbnail((width, width * 2), Image.LANCZOS)
    flat = Image.new("RGB", im.size, bg)
    flat.paste(im, mask=im.getchannel("A"))
    out = io.BytesIO()
    flat.save(out, "JPEG", quality=88, optimize=True)
    return im.size, base64.b64encode(out.getvalue()).decode()


def fade(begin, dur=0.6, dy=0):
    rise = (f'<animateTransform attributeName="transform" type="translate" from="0 {dy}" to="0 0" begin="{begin:.2f}s" '
            f'dur="{dur}s" fill="freeze" calcMode="spline" keySplines="0.2 0.8 0.2 1" keyTimes="0;1"/>') if dy else ""
    move = f' transform="translate(0 {dy})"' if dy else ""
    return (f'<g opacity="0"{move}><animate attributeName="opacity" from="0" to="1" begin="{begin:.2f}s" dur="{dur}s" fill="freeze"/>{rise}', "</g>")


def dots(x0, y0, cols, rows, gap, color, opacity):
    return "".join(f'<circle cx="{x0 + i * gap}" cy="{y0 + j * gap}" r="2.2" fill="{color}" opacity="{opacity}"/>'
                   for i in range(cols) for j in range(rows))


def chip(f, x, y, n, title, value, begin=None):
    f["s"].w(str(n), 18)
    tw = f["s"].w(title, 16)
    vw = f["b"].w(value, 22)
    w = max(tw, vw) + 92
    body = (f'<rect x="{x}" y="{y}" width="{w:.0f}" height="74" rx="16" fill="{C["card"]}" stroke="{C["line"]}" stroke-width="2"/>'
            f'<rect x="{x + 16}" y="{y + 19}" width="36" height="36" rx="10" fill="{C["board"]}"/>'
            f'<text x="{x + 34}" y="{y + 44}" text-anchor="middle" font-family="FLs" font-size="18" fill="#fff">{n}</text>'
            f'<text x="{x + 68}" y="{y + 31}" font-family="FLs" font-size="16" fill="{C["mute"]}">{esc(title)}</text>'
            f'<text x="{x + 68}" y="{y + 57}" font-family="FLb" font-size="22" fill="{C["ink"]}">{esc(value)}</text>')
    if begin is None:
        return body, w
    a, z = fade(begin, 0.5, 10)
    return a + body + z, w


def faces():
    return {"x": Face("FLx", 800, 112), "h": Face("FLh", 750, 100), "s": Face("FLs", 650, 100), "b": Face("FLb", 500, 100), "m": Face("FLm", 450, 100)}


def demo():
    run = json.loads((ROOT / "web" / "demo" / "doorbell.json").read_text())
    ok = next(c for c in run["compiles"] if c["ok"])
    mm = " x ".join(str(v) for v in run["check"]["enclosure_mm"])
    return run, f"{mm} mm", f"${run['check']['parts_total_usd']:.2f} total", "Ready to flash"


def hero():
    f = faces()
    W, H = 1600, 820
    run, cad, parts, fw = demo()
    (iw, ih), img = render_b64("doorbell", 760, C["paper"])
    out = [f'<rect width="{W}" height="{H}" rx="28" fill="{C["paper"]}"/>', dots(1100, 60, 12, 4, 34, C["copper"], 0.22)]

    a, z = fade(0.05, 0.5)
    f["x"].w("firmloop", 56, -1)
    out.append(f'{a}<g transform="translate(76 66) scale(1.15)">{LOGO}</g>'
               f'<text x="164" y="124" font-family="FLx" font-size="56" letter-spacing="-1" fill="{C["ink"]}">firmloop</text>{z}')
    for i, (line, col) in enumerate([("Describe a device.", C["ink"]), ("Get everything to build it.", C["board"])]):
        a, z = fade(0.25 + i * 0.15, 0.6, 12)
        f["h"].w(line, 64, -1.5)
        out.append(f'{a}<text x="76" y="{248 + i * 76}" font-family="FLh" font-size="64" letter-spacing="-1.5" fill="{col}">{esc(line)}</text>{z}')
    sub = ["A printable 3D enclosure, a priced parts list", "and ESP32 firmware ready to flash, from one prompt."]
    a, z = fade(0.6, 0.6)
    out.append(a)
    for i, line in enumerate(sub):
        f["b"].w(line, 26)
        out.append(f'<text x="78" y="{392 + i * 38}" font-family="FLb" font-size="26" fill="{C["mute"]}">{esc(line)}</text>')
    out.append(z)

    prompt = "a doorbell that chimes when someone walks up"
    pw = f["m"].w(prompt, 22)
    a, z = fade(0.9, 0.4)
    out.append(f'{a}<rect x="76" y="486" width="{pw + 96:.0f}" height="64" rx="32" fill="{C["card"]}" stroke="{C["board"]}" stroke-width="2"/>'
               f'<text x="104" y="527" font-family="FLs" font-size="22" fill="{C["copper"]}">&gt;</text>'
               f'<clipPath id="type"><rect x="128" y="490" width="0" height="56"><animate attributeName="width" from="0" to="{pw + 4:.0f}" begin="1.2s" dur="1.8s" fill="freeze"/></rect></clipPath>'
               f'<text x="130" y="526" clip-path="url(#type)" font-family="FLm" font-size="22" fill="{C["ink"]}">{esc(prompt)}</text>'
               f'<rect x="{132 + pw:.0f}" y="506" width="3" height="26" fill="{C["board"]}" opacity="0"><animate attributeName="opacity" values="0;1;0" begin="3s" dur="1s" repeatCount="indefinite"/></rect>{z}')

    x = 76
    for i, (n, title, value) in enumerate([(1, "3D design", cad), (2, "Parts list", parts), (3, "Firmware", fw)]):
        body, w = chip(f, x, 590, n, title, value, 3.2 + i * 0.35)
        out.append(body)
        x += w + 16
    assert x < 840, f"chip row ends at {x:.0f}, into the render"

    scale = min(700 / iw, 700 / ih)
    dw, dh = iw * scale, ih * scale
    a, z = fade(3.4, 0.9, 24)
    out.append(f'{a}<image x="{1180 - dw / 2:.0f}" y="{430 - dh / 2:.0f}" width="{dw:.0f}" height="{dh:.0f}" href="data:image/jpeg;base64,{img}"/>{z}')

    css = "".join(face.css() for face in f.values() if face.used)
    title = "firmloop: describe a device, get the 3D enclosure, the parts list and ESP32 firmware ready to flash."
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" role="img" aria-label="{esc(title)}">'
            f'<title>{esc(title)}</title><style>{css}</style>{"".join(out)}</svg>\n')


def social():
    f = faces()
    W, H = 1280, 640
    run, cad, parts, fw = demo()
    (iw, ih), img = render_b64("doorbell", 640, C["paper"])
    out = [f'<rect width="{W}" height="{H}" fill="{C["paper"]}"/>', dots(900, 44, 11, 3, 30, C["copper"], 0.22)]
    f["x"].w("firmloop", 50, -1)
    out.append(f'<g transform="translate(64 58) scale(1.05)">{LOGO}</g>'
               f'<text x="144" y="112" font-family="FLx" font-size="50" letter-spacing="-1" fill="{C["ink"]}">firmloop</text>')
    for i, (line, col) in enumerate([("Describe a device.", C["ink"]), ("Get everything", C["board"]), ("to build it.", C["board"])]):
        f["h"].w(line, 62, -1.5)
        out.append(f'<text x="64" y="{238 + i * 72}" font-family="FLh" font-size="62" letter-spacing="-1.5" fill="{col}">{esc(line)}</text>')
    for i, line in enumerate(["3D enclosure  +  parts list  +  ESP32 firmware", "github.com/Anshmamgain/firmloop"]):
        face, size, col = (f["s"], 24, C["ink"]) if i == 0 else (f["b"], 22, C["mute"])
        face.w(line, size)
        out.append(f'<text x="66" y="{486 + i * 50}" font-family="{face.family}" font-size="{size}" fill="{col}">{esc(line)}</text>')
    scale = min(560 / iw, 560 / ih)
    dw, dh = iw * scale, ih * scale
    out.append(f'<image x="{965 - dw / 2:.0f}" y="{340 - dh / 2:.0f}" width="{dw:.0f}" height="{dh:.0f}" href="data:image/jpeg;base64,{img}"/>')
    css = "".join(face.css() for face in f.values() if face.used)
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">'
            f'<style>{css}</style>{"".join(out)}</svg>\n')


if __name__ == "__main__":
    (DOCS / "hero.svg").write_text(hero())
    (DOCS / "social-preview.svg").write_text(social())
    for p in ("hero.svg", "social-preview.svg"):
        print(p, round((DOCS / p).stat().st_size / 1024), "KB")
