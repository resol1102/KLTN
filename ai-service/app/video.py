import logging
import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from PIL import Image

log = logging.getLogger("ai.video")


def youtube_id(url: str) -> str | None:
    try:
        parsed = urlparse(url)
    except Exception:
        return None
    host = (parsed.hostname or "").lower()
    if host in {"youtu.be"}:
        return parsed.path.strip("/").split("/")[0] or None
    if host.endswith("youtube.com") or host.endswith("youtube-nocookie.com"):
        if parsed.path == "/watch":
            return (parse_qs(parsed.query).get("v") or [None])[0]
        match = re.match(r"^/(embed|shorts|v)/([\w-]{6,})", parsed.path)
        if match:
            return match.group(2)
    if re.fullmatch(r"[\w-]{11}", url or ""):
        return url
    return None


def _ffmpeg() -> str:
    try:
        import imageio_ffmpeg

        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        found = shutil.which("ffmpeg")
        if not found:
            raise RuntimeError("ffmpeg not found: pip install imageio-ffmpeg or install ffmpeg")
        return found


def download_trailer(url: str, directory: Path) -> Path:
    """Download a low-resolution video-only (or progressive) stream <=480p; no audio/merge needed for keyframes."""
    import yt_dlp

    options = {
        "format": "bestvideo[height<=480][ext=mp4]/bestvideo[height<=480]/best[height<=480]/bestvideo/best",
        "outtmpl": str(directory / "trailer.%(ext)s"),
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "socket_timeout": 30,
        "retries": 3,
    }
    with yt_dlp.YoutubeDL(options) as ydl:
        ydl.download([url])
    files = sorted(directory.glob("trailer.*"))
    if not files:
        raise RuntimeError("trailer download produced no file")
    return files[0]


def extract_keyframes(video: Path, every_sec: float, max_frames: int) -> list[tuple[float, Image.Image]]:
    out_dir = video.parent / "frames"
    out_dir.mkdir(exist_ok=True)
    command = [
        _ffmpeg(), "-y", "-loglevel", "error", "-i", str(video),
        "-vf", f"fps=1/{every_sec},scale=-2:448",
        "-frames:v", str(max_frames), "-q:v", "3",
        str(out_dir / "%04d.jpg"),
    ]
    subprocess.run(command, check=True, timeout=300)
    frames = []
    for number, path in enumerate(sorted(out_dir.glob("*.jpg"))):
        with Image.open(path) as image:
            frames.append((round(number * every_sec + every_sec / 2, 1), image.convert("RGB").copy()))
    return frames


def trailer_keyframes(url: str, every_sec: float, max_frames: int) -> list[tuple[float, Image.Image]]:
    with tempfile.TemporaryDirectory(prefix="trailer_") as tmp:
        directory = Path(tmp)
        return extract_keyframes(download_trailer(url, directory), every_sec, max_frames)
