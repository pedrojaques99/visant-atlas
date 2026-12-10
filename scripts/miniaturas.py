"""Gera miniaturas dos nós que apontam pra arquivo/pasta do cliente e grava `img` no JSON.

Uso: python scripts/miniaturas.py <slug-da-marca> [--refaz]
Aceita como `fonte`: pasta (1ª imagem, recursivo), .png/.jpg, .pdf (pág. 1), .mp4 (frame em 2s), .zip (1ª imagem de dentro).
"""
import io, json, subprocess, sys, zipfile
from pathlib import Path

import fitz  # PyMuPDF
from PIL import Image

from lugar import ATLAS as RAIZ
IMGS = (".png", ".jpg", ".jpeg", ".webp")
LADO = 480


def primeira_imagem(pasta: Path):
    for p in sorted(pasta.rglob("*")):
        if p.suffix.lower() in IMGS and "logo" not in p.name.lower():
            return Image.open(p)
    for p in sorted(pasta.rglob("*.pdf")):
        return do_pdf(p)
    return None


def do_pdf(p: Path):
    doc = fitz.open(p)
    pix = doc[0].get_pixmap(dpi=60)
    return Image.open(io.BytesIO(pix.tobytes("png")))


def do_video(p: Path):
    png = subprocess.run(["ffmpeg", "-v", "error", "-ss", "2", "-i", str(p), "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-"], capture_output=True).stdout
    return Image.open(io.BytesIO(png)) if png else None


def do_zip(p: Path):
    z = zipfile.ZipFile(p)
    nomes = sorted(n for n in z.namelist() if n.lower().endswith(IMGS))
    return Image.open(io.BytesIO(z.read(nomes[-1]))) if nomes else None


def abrir(p: Path):
    if p.is_dir():
        return primeira_imagem(p)
    ext = p.suffix.lower()
    if ext in IMGS:
        return Image.open(p)
    return {".pdf": do_pdf, ".mp4": do_video, ".zip": do_zip}.get(ext, lambda _: None)(p)


def main():
    slug = sys.argv[1]
    refaz = "--refaz" in sys.argv
    arq = RAIZ / "dados" / f"{slug}.json"
    mapa = json.loads(arq.read_text(encoding="utf-8"))
    base = Path(mapa["base"])
    saida = RAIZ / "midia" / slug
    saida.mkdir(parents=True, exist_ok=True)
    for no in mapa["nos"]:
        fonte = no.get("fonte")
        if not fonte or "·" in fonte or no["tipo"] not in ("peca", "elemento", "referencia"):
            continue
        destino = saida / f"{no['id']}.jpg"
        if destino.exists() and not refaz:
            no["img"] = f"/midia/{slug}/{destino.name}"
            continue
        caminho = base / fonte
        try:
            im = abrir(caminho) if caminho.exists() else None
        except Exception as e:  # um arquivo ruim não derruba o resto
            print(f"  ! {no['id']}: {e}")
            im = None
        if im is None:
            print(f"  - {no['id']}: sem imagem em {fonte}")
            continue
        im = im.convert("RGB")
        im.thumbnail((LADO, LADO))
        im.save(destino, quality=82)
        no["img"] = f"/midia/{slug}/{destino.name}"
        print(f"  ✓ {no['id']}")
    arq.write_text(json.dumps(mapa, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
