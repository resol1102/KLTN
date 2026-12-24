import importlib
import logging

from ..config import Settings
from .base import EmbeddingModel, VideoSegmentModel

log = logging.getLogger("ai.models")


def create_model(settings: Settings) -> EmbeddingModel:
    """Factory. Swap the model by changing AI_EMBED_MODEL only.

    - pe_core                         Meta Perception Encoder
    - dummy                           fake model for tests
    - custom:package.module:ClassName your own class (see base.EmbeddingModel);
                                      constructed with no arguments.
    """
    choice = settings.embed_model.strip()
    if choice == "pe_core":
        from .pe_core import PECoreModel

        return PECoreModel(settings.pe_config, settings.device or None)
    if choice == "dummy":
        from .dummy import DummyModel

        return DummyModel()
    if choice.startswith("custom:"):
        try:
            _, module_path, class_name = choice.split(":", 2)
        except ValueError as error:
            raise ValueError("AI_EMBED_MODEL must look like custom:package.module:ClassName") from error
        model = getattr(importlib.import_module(module_path), class_name)()
        for attribute in ("name", "dim", "embed_text", "embed_images"):
            if not hasattr(model, attribute):
                raise TypeError(f"Custom model is missing required attribute '{attribute}'")
        return model
    raise ValueError(f"Unsupported AI_EMBED_MODEL: {choice}")


def create_spwa_model(settings: Settings) -> VideoSegmentModel | None:
    """Factory for the optional SPWA temporal video-segment retrieval branch."""
    mode = settings.spwa_mode.strip().lower()
    if mode in {"off", "false", "0", "none", ""}:
        return None
    if mode == "dummy" or (mode == "auto" and settings.embed_model.strip() == "dummy"):
        from .spwa import DummySPWAModel

        return DummySPWAModel(max_frames=settings.spwa_max_frames, max_words=settings.spwa_max_words)
    if mode in {"spwa", "true", "1"}:
        from .spwa import SPWAModel

        return SPWAModel(
            model_path=settings.spwa_model_path,
            clip_name=settings.spwa_clip_name,
            max_frames=settings.spwa_max_frames,
            max_words=settings.spwa_max_words,
            device=settings.device or None,
        )
    if mode == "auto":
        try:
            from .spwa import SPWAModel

            return SPWAModel(
                model_path=settings.spwa_model_path,
                clip_name=settings.spwa_clip_name,
                max_frames=settings.spwa_max_frames,
                max_words=settings.spwa_max_words,
                device=settings.device or None,
            )
        except Exception as error:
            log.warning("SPWA disabled (fallback to PE-Core 2-channel): %s", error)
            return None
    raise ValueError(f"Unsupported SPWA_MODE: {settings.spwa_mode}")
