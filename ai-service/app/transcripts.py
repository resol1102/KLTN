import logging

log = logging.getLogger("ai.transcripts")


def fetch_youtube_transcript(video_id: str, languages: tuple[str, ...] = ("en", "vi")) -> list[tuple[float, str]]:
    """Return [(start_seconds, text)] using public captions. Empty list when unavailable."""
    try:
        from youtube_transcript_api import YouTubeTranscriptApi
    except Exception:
        return []
    try:
        if hasattr(YouTubeTranscriptApi, "get_transcript"):  # <1.0
            rows = YouTubeTranscriptApi.get_transcript(video_id, languages=list(languages))
            return [(float(r["start"]), str(r["text"])) for r in rows]
        fetched = YouTubeTranscriptApi().fetch(video_id, languages=list(languages))  # >=1.0
        return [(float(s.start), str(s.text)) for s in fetched]
    except Exception as error:
        log.info("no transcript for %s: %s", video_id, error)
        return []


def segments_from_plain_text(text: str) -> list[tuple[float, str]]:
    """A transcript stored as plain text has no timing: expose it as one untimed segment."""
    text = (text or "").strip()
    return [(-1.0, text)] if text else []
