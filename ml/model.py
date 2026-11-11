import logging
from typing import Tuple
import torch
import torch.nn as nn
import timm

logger = logging.getLogger(__name__)


def get_device(requested_device: str = "auto") -> torch.device:
    """
    Selects the best available computational device.
    Prioritizes CUDA -> MPS (Apple Silicon) -> CPU.
    """
    if requested_device != "auto":
        dev = torch.device(requested_device)
        logger.info(f"Using explicitly requested device: {dev}")
        return dev

    if torch.cuda.is_available():
        dev = torch.device("cuda")
        logger.info(f"Hardware acceleration enabled: NVIDIA CUDA ({torch.cuda.get_device_name(0)})")
    elif torch.backends.mps.is_available():
        dev = torch.device("mps")
        logger.info("Hardware acceleration enabled: Apple Silicon MPS (Metal Performance Shaders)")
    else:
        dev = torch.device("cpu")
        logger.info("Running on standard CPU (no CUDA/MPS detected)")

    return dev


class SkinLesionClassifier(nn.Module):
    """
    Skin Lesion Classifier using `timm` transfer learning backbone.
    Supports warm-up head training by freezing the backbone, then fine-tuning end-to-end.
    """
    def __init__(
        self,
        model_name: str = "efficientnet_b0",
        num_classes: int = 7,
        pretrained: bool = True,
        drop_rate: float = 0.2
    ):
        super().__init__()
        self.model_name = model_name
        self.num_classes = num_classes

        logger.info(f"Building model '{model_name}' (pretrained={pretrained}, num_classes={num_classes})")
        self.backbone = timm.create_model(
            model_name,
            pretrained=pretrained,
            num_classes=num_classes,
            drop_rate=drop_rate
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.backbone(x)

    def freeze_backbone(self) -> None:
        """
        Freezes all backbone feature extractor layers, leaving only the final classifier head trainable.
        """
        classifier_layer = self.backbone.get_classifier()
        classifier_param_ids = set()

        if isinstance(classifier_layer, nn.Module):
            classifier_param_ids = {id(p) for p in classifier_layer.parameters()}

        frozen_count = 0
        trainable_count = 0
        for p in self.backbone.parameters():
            if id(p) in classifier_param_ids:
                p.requires_grad = True
                trainable_count += p.numel()
            else:
                p.requires_grad = False
                frozen_count += p.numel()

        logger.info(
            f"Backbone frozen for head warm-up. "
            f"Trainable head params: {trainable_count:,} | Frozen backbone params: {frozen_count:,}"
        )

    def unfreeze_backbone(self) -> None:
        """
        Unfreezes all parameters across the entire network for full end-to-end fine-tuning.
        """
        total_params = 0
        for p in self.backbone.parameters():
            p.requires_grad = True
            total_params += p.numel()

        logger.info(f"Backbone unfrozen for full fine-tuning. Total trainable params: {total_params:,}")


def compute_class_weights(labels_series, num_classes: int = 7) -> torch.Tensor:
    """
    Computes inverse class frequencies for weighted cross-entropy:
      w_c = N / (num_classes * N_c)
    This addresses severe class imbalance in HAM10000 (e.g. nv makes up ~67% of data,
    while df, vasc, and akiec are severely underrepresented).
    """
    counts = labels_series.value_counts().to_dict()
    total_samples = len(labels_series)

    weights = []
    for c in range(num_classes):
        c_count = counts.get(c, 0)
        if c_count > 0:
            w = total_samples / (num_classes * float(c_count))
        else:
            w = 1.0
        weights.append(w)

    weights_tensor = torch.tensor(weights, dtype=torch.float32)
    # Normalize so mean weight is 1.0
    weights_tensor = weights_tensor / weights_tensor.mean()
    return weights_tensor
