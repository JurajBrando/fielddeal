"""art.py <app icon.png> <LICENSE> <NOTICE> <out folder>: the installer's icon, pictures and licence page."""
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
icon, licence, notice, out = map(Path, sys.argv[1:5])
out.mkdir(parents=True, exist_ok=True)
im = Image.open(icon).convert("RGBA")
im.save(out / "fielddeal.ico", sizes=[(s, s) for s in (16, 24, 32, 48, 64, 128, 256)])
green, cream = (14, 91, 71), (246, 245, 241)
side = Image.new("RGB", (164, 314), green)
m = im.resize((84, 84), Image.LANCZOS)
box = Image.new("RGB", (84, 84), green); box.paste(m, (0, 0), m)
side.paste(box, (40, 66))
def font(size):
    for f in sys.argv[5:] or []:
        return ImageFont.truetype(f, size)
    return ImageFont.load_default(size)
d = ImageDraw.Draw(side)
d.text((82, 172), "FieldDeal", font=font(24), fill="white", anchor="mm")
d.rectangle((62, 194, 102, 196), fill=(244, 169, 60))
side.save(out / "side.bmp")
head = Image.new("RGB", (150, 57), "white")
m = im.resize((40, 40), Image.LANCZOS); head.paste(m, (102, 8), m)
head.save(out / "head.bmp")
intro = """FieldDeal

FieldDeal is made of free software and comes with NO WARRANTY of any kind. You run it on your own computer, so your data, and making backups of it, are up to you.

Its parts and their licences:
 - Field service: a modified version of Crewtavo, GNU AGPL-3.0 (below), with the terms in NOTICE.txt
 - ERP: Odoo Community and its add-ons, GNU LGPL-3.0, AGPL-3.0 and GPL-3.0
 - B2B: AgentSDR, MIT licence
 - The system they run in: Ubuntu, PostgreSQL, Supabase Auth, PostgREST, Node.js, Python and others, each under its own licence, inside the installed system

FieldDeal shows links to partners' products and its maker may earn a commission from them.

The source code: https://github.com/JurajBrando/fielddeal

____________________________________________________________

"""
def windows(p, text): p.write_bytes(b"\xef\xbb\xbf" + text.replace("\r\n", "\n").replace("\n", "\r\n").encode())
windows(out / "LICENSE.txt", intro + licence.read_text())
windows(out / "NOTICE.txt", notice.read_text())
