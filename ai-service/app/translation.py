import logging
import re
import threading
import time
from functools import lru_cache

log = logging.getLogger("ai.translation")

_MAX_CALL_CHARS = 4500  # Google's free endpoint limit is 5000 chars/request


class Translator:
    """Detect language, translate to English if needed. Failures degrade to the original text.

    Providers: deep_translator (default) | googletrans | none
    """

    def __init__(self, provider: str = "deep_translator", target: str = "en", min_interval: float = 0.25):
        self.provider = provider
        self.target = target
        self._min_interval = min_interval
        self._lock = threading.Lock()
        self._last_call = 0.0
        self._backend = None
        if provider == "none":
            return
        if provider == "deep_translator":
            from deep_translator import GoogleTranslator

            self._backend = GoogleTranslator(source="auto", target=target)
        elif provider == "googletrans":
            import googletrans

            self._backend = googletrans.Translator()
        else:
            raise ValueError(f"Unsupported TRANSLATOR_PROVIDER: {provider}")

    @staticmethod
    def detect(text: str) -> str:
        try:
            from langdetect import DetectorFactory, detect

            DetectorFactory.seed = 0
            return detect(text)
        except Exception:
            return "en"

    def _translate_raw(self, text: str) -> str:
        # Google's free endpoint allows ~5 req/sec; throttle + retry once on 429.
        for attempt in range(2):
            with self._lock:
                wait = self._min_interval - (time.monotonic() - self._last_call)
                if wait > 0:
                    time.sleep(wait)
                self._last_call = time.monotonic()
            try:
                if self.provider == "deep_translator":
                    return self._backend.translate(text) or text
                # googletrans: sync in <=4.0.0rc1, coroutine in newer releases
                result = self._backend.translate(text, dest=self.target)
                if hasattr(result, "__await__"):
                    import asyncio

                    result = asyncio.run(result)
                return result.text or text
            except Exception as error:
                if attempt == 0 and "too many requests" in str(error).lower():
                    time.sleep(1.5)
                    continue
                raise
        return text

    def to_english(self, text: str) -> str:
        text = (text or "").strip()
        if not text or self._backend is None:
            return text
        return self._cached(text)

    @lru_cache(maxsize=4096)
    def _cached(self, text: str) -> str:
        if self.detect(text) == self.target:
            return text
        pieces = _split_for_translation(text)
        try:
            return " ".join(self._translate_raw(piece) for piece in pieces).strip()
        except Exception as error:  # network / rate-limit: keep going with original text
            log.warning("translation failed (%s); using original text", error)
            return text


def _split_for_translation(text: str) -> list[str]:
    if len(text) <= _MAX_CALL_CHARS:
        return [text]
    sentences = re.split(r"(?<=[.!?。\n])\s+", text)
    pieces, current = [], ""
    for sentence in sentences:
        while len(sentence) > _MAX_CALL_CHARS:
            pieces.append(sentence[:_MAX_CALL_CHARS])
            sentence = sentence[_MAX_CALL_CHARS:]
        if len(current) + len(sentence) + 1 > _MAX_CALL_CHARS:
            pieces.append(current)
            current = sentence
        else:
            current = f"{current} {sentence}".strip()
    if current:
        pieces.append(current)
    return pieces
