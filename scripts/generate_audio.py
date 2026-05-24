import json
import re
import subprocess
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "src" / "videoData.ts"
AUDIO = ROOT / "public" / "audio"
AUDIO.mkdir(parents=True, exist_ok=True)


def extract_segments(name: str):
    text = DATA.read_text(encoding="utf-8")
    match = re.search(rf"export const {name}: Segment\[\] = \[(.*?)\];", text, re.S)
    if not match:
        raise SystemExit(f"Could not find {name}")
    block = match.group(1)
    narrations = re.findall(r'(?:narration|"narration")\s*:?\s*"([^"]+)"', block)
    return [json.loads(f'"{item}"') for item in narrations]


def make_audio(kind: str, narrations: list[str]):
    for index, text in enumerate(narrations, 1):
        stem = f"{kind}_{index:02d}"
        m4a = AUDIO / f"{stem}.m4a"
        subprocess.run(["say", "-v", "Meijia", "-r", "190", "-o", str(m4a), text], check=True)
        print(m4a.relative_to(ROOT))


targets = set(sys.argv[1:] or ["full", "short"])
if "full" in targets:
    make_audio("full", extract_segments("fullSegments"))
if "short" in targets:
    make_audio("short", extract_segments("shortSegments"))
