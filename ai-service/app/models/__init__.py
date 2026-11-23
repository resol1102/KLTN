import importlib

from ..config import Settings
from .base import EmbeddingModel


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
