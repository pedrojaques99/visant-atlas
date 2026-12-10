"""Mesmo contrato do lugar.mjs pros scripts Python: ATLAS_DIR (padrão ./workspace) e o atlas.config.json."""
import json, os
from pathlib import Path

RAIZ_CODIGO = Path(__file__).resolve().parent.parent
ATLAS = (RAIZ_CODIGO / os.environ.get("ATLAS_DIR", "workspace")).resolve()

def config():
    arq = ATLAS / "atlas.config.json"
    return json.loads(arq.read_text(encoding="utf-8")) if arq.exists() else {}
