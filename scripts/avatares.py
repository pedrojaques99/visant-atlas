"""Baixa a foto de cada pessoa do time (avatarUrl em dados/_board.json, vinda do Linear) pra midia/_pessoas/<id>.jpg
e grava o campo "foto". Sem foto no Linear, a pessoa fica com as iniciais. Uso: npm run avatares"""
import json, io, urllib.request
from pathlib import Path
from PIL import Image, ImageOps

from lugar import ATLAS as RAIZ
arq = RAIZ / "dados" / "_board.json"; b = json.loads(arq.read_text(encoding="utf-8"))
out = RAIZ / "midia" / "_pessoas"; out.mkdir(parents=True, exist_ok=True)
for p in b["pessoas"]:
    if not p.get("avatarUrl"): continue
    dado = urllib.request.urlopen(urllib.request.Request(p["avatarUrl"], headers={"User-Agent": "visant-atlas"}), timeout=20).read()
    im = ImageOps.fit(Image.open(io.BytesIO(dado)).convert("RGB"), (128, 128), Image.LANCZOS)
    im.save(out / f"{p['id']}.jpg", quality=88)
    p["foto"] = f"/midia/_pessoas/{p['id']}.jpg"; print("ok", p["id"])
arq.write_text(json.dumps(b, ensure_ascii=False, indent=2), encoding="utf-8")
