import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "src" / "videoData.ts"
RAW_DIR = ROOT / "public" / "audio_f5_full_raw"
CHUNK_DIR = ROOT / "public" / "audio_f5_full_chunks"
TRIM_DIR = ROOT / "public" / "audio_f5_full_trimmed"
FINAL_DIR = ROOT / "public" / "audio_cloned"
REF_AUDIO = ROOT / "tmp" / "f5" / "reference_15s.wav"
REF_TEXT = "這是一段授權的聲音樣本，用於測試公共工程數位賦能教育訓練影片的旁白音色。"
PYTHON_ENV_BIN = ROOT / ".venv-f5" / "bin"
F5_CLI = PYTHON_ENV_BIN / "f5-tts_infer-cli"
FFMPEG = PYTHON_ENV_BIN / "ffmpeg"

RAW_DIR.mkdir(parents=True, exist_ok=True)
CHUNK_DIR.mkdir(parents=True, exist_ok=True)
TRIM_DIR.mkdir(parents=True, exist_ok=True)
FINAL_DIR.mkdir(parents=True, exist_ok=True)

FILTER_THIN_B = (
    "highpass=f=145,"
    "equalizer=f=160:t=q:w=1:g=-7,"
    "equalizer=f=320:t=q:w=1:g=-4,"
    "equalizer=f=3200:t=q:w=1:g=2,"
    "loudnorm=I=-18:TP=-2:LRA=11,"
    "aresample=24000"
)

SPELLING_REPLACEMENTS = [
    ("C M I S", "C M 愛 S"),
    ("P M I S", "P M 愛 S"),
    ("A I", "A 愛"),
    ("B I M", "B 愛 M"),
    ("I o T", "愛 O T"),
    ("I T", "愛 T"),
    ("P D F", "P D F"),
    ("F A Q", "F A Q"),
    ("Q R code", "Q R code"),
    ("E S G", "E S G"),
]


def extract_segments(name: str):
    text = DATA.read_text(encoding="utf-8")
    match = re.search(rf"export const {name}: Segment\[\] = \[(.*?)\];", text, re.S)
    if not match:
        raise SystemExit(f"Could not find {name}")
    block = match.group(1)
    durations = [int(item) for item in re.findall(r'(?:duration|"duration")\s*:\s*(\d+)', block)]
    narrations = [
        json.loads(f'"{item}"')
        for item in re.findall(r'(?:narration|"narration")\s*:?\s*"([^"]+)"', block)
    ]
    if len(durations) != len(narrations):
        raise SystemExit(f"duration/narration mismatch: {len(durations)} vs {len(narrations)}")
    return list(zip(durations, narrations))


def prepare_text(text: str):
    for source, replacement in SPELLING_REPLACEMENTS:
        text = text.replace(source, replacement)
    return text


def run(cmd: list[str]):
    env = {**dict(PATH=f"{PYTHON_ENV_BIN}:{Path('/usr/bin')}")}
    subprocess.run(cmd, check=True, cwd=ROOT, env={**__import__('os').environ, **env})



def split_for_f5(text: str, max_chars: int = 30):
    pieces = []
    current = ""
    for part in re.split(r"([，。；：、？])", text):
        if not part:
            continue
        candidate = current + part
        if len(candidate) > max_chars and current:
            pieces.append(current)
            current = part.lstrip("，。；：、？")
        else:
            current = candidate
    if current:
        pieces.append(current)

    compact = []
    for piece in pieces:
        piece = piece.strip("，。；：、")
        if not piece:
            continue
        if len(piece) <= max_chars:
            compact.append(piece)
            continue
        for i in range(0, len(piece), max_chars):
            compact.append(piece[i : i + max_chars])
    merged = []
    for piece in compact:
        if len(piece) <= 2 and merged and len(merged[-1] + piece) <= max_chars + 8:
            merged[-1] += piece
        else:
            merged.append(piece)
    return merged


def concat_chunks(chunks: list[Path], raw: Path):
    trimmed = []
    for chunk in chunks:
        out = TRIM_DIR / chunk.name
        run([
            str(FFMPEG), "-y",
            "-i", str(chunk),
            "-af", "silenceremove=start_periods=1:start_duration=0.08:start_threshold=-45dB:stop_periods=1:stop_duration=0.18:stop_threshold=-45dB",
            str(out),
        ])
        source_duration = audio_duration(chunk)
        trimmed_duration = audio_duration(out)
        if source_duration > 3 and trimmed_duration < max(0.8, source_duration * 0.45):
            print(
                f"  keep untrimmed {chunk.name}: trim looked too aggressive "
                f"({trimmed_duration:.2f}s / {source_duration:.2f}s)",
                flush=True,
            )
            shutil.copyfile(chunk, out)
        trimmed.append(out)
    concat_file = RAW_DIR / f"{raw.stem}_concat.txt"
    concat_file.write_text("".join(f"file '{chunk.resolve()}'\n" for chunk in trimmed), encoding="utf-8")
    run([str(FFMPEG), "-y", "-f", "concat", "-safe", "0", "-i", str(concat_file), "-c", "copy", str(raw)])


def audio_duration(path: Path) -> float:
    result = subprocess.run(["afinfo", str(path)], check=True, capture_output=True, text=True)
    match = re.search(r"estimated duration:\s*([0-9.]+)", result.stdout)
    if not match:
        raise RuntimeError(f"Could not read duration for {path}")
    return float(match.group(1))


def atempo_chain(factor: float) -> str:
    parts = []
    while factor > 2.0:
        parts.append("atempo=2.0")
        factor /= 2.0
    while factor < 0.5:
        parts.append("atempo=0.5")
        factor /= 0.5
    parts.append(f"atempo={factor:.4f}")
    return ",".join(parts)

def generate_one(index: int, duration: int, text: str):
    raw = RAW_DIR / f"full_{index:02d}_raw.wav"
    final = FINAL_DIR / f"full_{index:02d}.mp3"
    if final.exists() and final.stat().st_size > 10_000:
        print(f"skip {final.relative_to(ROOT)}")
        return
    if not raw.exists() or raw.stat().st_size < 10_000:
        chunks = []
        prepared = prepare_text(text)
        for chunk_index, chunk_text in enumerate(split_for_f5(prepared), 1):
            chunk = CHUNK_DIR / f"full_{index:02d}_chunk_{chunk_index:02d}.wav"
            chunks.append(chunk)
            if chunk.exists() and chunk.stat().st_size > 10_000:
                print(f"  skip chunk {chunk_index:02d}")
                continue
            print(f"  chunk {chunk_index:02d}: {chunk_text}", flush=True)
            run([
                str(F5_CLI),
                "--model", "F5TTS_v1_Base",
                "--ref_audio", str(REF_AUDIO),
                "--ref_text", REF_TEXT,
                "--gen_text", chunk_text,
                "--output_dir", str(CHUNK_DIR),
                "--output_file", chunk.name,
                "--nfe_step", "16",
                "--speed", "1.0",
                "--device", "mps",
            ])
        concat_chunks(chunks, raw)
    raw_duration = audio_duration(raw)
    target_duration = max(1.0, duration - 0.5)
    speed_filter = ""
    if raw_duration > target_duration:
        speed = raw_duration / target_duration
        speed_filter = f",{atempo_chain(speed)}"
        print(f"  fit duration: {raw_duration:.1f}s -> {target_duration:.1f}s, speed {speed:.3f}x")
    run([
        str(FFMPEG), "-y",
        "-i", str(raw),
        "-af", FILTER_THIN_B + speed_filter,
        "-ar", "24000",
        "-codec:a", "libmp3lame",
        "-b:a", "128k",
        str(final),
    ])
    print(f"wrote {final.relative_to(ROOT)}")


def main():
    start = int(sys.argv[1]) if len(sys.argv) > 1 else 1
    end = int(sys.argv[2]) if len(sys.argv) > 2 else 21
    for index, (duration, narration) in enumerate(extract_segments("fullSegments"), 1):
        if start <= index <= end:
            print(f"\n=== full_{index:02d} ===", flush=True)
            generate_one(index, duration, narration)


if __name__ == "__main__":
    main()
