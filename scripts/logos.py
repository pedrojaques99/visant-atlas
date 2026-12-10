"""Logo de cada marca vira o selo da raiz no mapa.
Lê "logos" do atlas.config.json (id -> arquivo), recorta a borda vazia, gera midia/_logos/<id>.png (256px, mantém transparência)
e grava o caminho em dados/<slug>.json (campo "logo") ou em dados/_board.json (clientes[].logo).
Uso: python scripts/logos.py
"""
import json, sys
from pathlib import Path
from PIL import Image

from lugar import ATLAS as RAIZ, config
# Mapa id -> arquivo do logo, em atlas.config.json ("logos"). Caminhos são da máquina de quem usa.
LOGOS = {k: Path(v) for k, v in config().get("logos", {}).items()}
out = RAIZ / "midia" / "_logos"; out.mkdir(parents=True, exist_ok=True)
board_p = RAIZ / "dados" / "_board.json"; board = json.loads(board_p.read_text(encoding="utf-8"))
for cid, src in LOGOS.items():
    if not src.exists(): print("falta", cid, src); continue
    im = Image.open(src).convert("RGBA")
    bbox = im.getchannel("A").point(lambda a: 255 if a > 8 else 0).getbbox()
    if bbox: im = im.crop(bbox)
    im.thumbnail((256, 256), Image.LANCZOS)
    im.save(out / f"{cid}.png")
    url = f"/midia/_logos/{cid}.png"
    mapa_p = RAIZ / "dados" / f"{cid}.json"
    if mapa_p.exists():
        m = json.loads(mapa_p.read_text(encoding="utf-8")); m["logo"] = url
        mapa_p.write_text(json.dumps(m, ensure_ascii=False, indent=2), encoding="utf-8")
    for c in board["clientes"]:
        if c["id"] == cid or c.get("mapa") == cid: c["logo"] = url
    print("ok", cid, im.size)
board_p.write_text(json.dumps(board, ensure_ascii=False, indent=2), encoding="utf-8")
