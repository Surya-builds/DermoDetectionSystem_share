import json
import logging
from typing import Dict, Any, Tuple
import numpy as np
import torch
import torch.nn as nn
import torch.optim as optim
from torch.utils.data import DataLoader

logger = logging.getLogger(__name__)


def compute_ece(
    probs: np.ndarray,
    labels: np.ndarray,
    n_bins: int = 15
) -> Tuple[float, Dict[str, Any]]:
    """
    Computes Expected Calibration Error (ECE) across confidence bins:
      ECE = sum_{m=1}^M (|B_m| / N) * |acc(B_m) - conf(B_m)|
    
    Args:
      probs: Array of shape (N, C) containing predicted class probabilities
      labels: Array of shape (N,) containing integer ground-truth class indices
      n_bins: Number of equal-width confidence bins between 0 and 1
    
    Returns:
      ece: Expected calibration error (scalar between 0.0 and 1.0)
      bin_details: Dictionary with confidence, accuracy, and sample count per bin
    """
    confidences = np.max(probs, axis=1)
    predictions = np.argmax(probs, axis=1)
    accuracies = (predictions == labels).astype(float)

    bin_boundaries = np.linspace(0, 1, n_bins + 1)
    ece = 0.0
    total_samples = len(labels)
    bin_stats = []

    for i in range(n_bins):
        bin_lower = bin_boundaries[i]
        bin_upper = bin_boundaries[i + 1]

        # Samples falling into the bin
        if i == n_bins - 1:
            in_bin = (confidences >= bin_lower) & (confidences <= bin_upper)
        else:
            in_bin = (confidences >= bin_lower) & (confidences < bin_upper)

        bin_count = int(np.sum(in_bin))

        if bin_count > 0:
            bin_acc = float(np.mean(accuracies[in_bin]))
            bin_conf = float(np.mean(confidences[in_bin]))
            bin_error = abs(bin_acc - bin_conf)
            ece += (bin_count / total_samples) * bin_error

            bin_stats.append({
                'bin_index': i,
                'range': [round(float(bin_lower), 3), round(float(bin_upper), 3)],
                'count': bin_count,
                'accuracy': round(bin_acc, 4),
                'confidence': round(bin_conf, 4),
                'error': round(bin_error, 4)
            })

    ece = float(round(ece, 5))
    return ece, {'n_bins': n_bins, 'bins': bin_stats}


class TemperatureScaler(nn.Module):
    """
    Post-hoc Temperature Scaling module (Guo et al., 2017).
    A single learned positive temperature scalar T softens or sharpens logits
    to calibrate confidence estimates without affecting argmax classification accuracy.
    """
    def __init__(self):
        super().__init__()
        # Initialize temperature parameter to 1.5
        self.temperature = nn.Parameter(torch.ones(1) * 1.5)

    def forward(self, logits: torch.Tensor) -> torch.Tensor:
        """Scales logits by 1 / temperature."""
        temp = self.temperature.clamp(min=1e-3)
        return logits / temp

    def fit(
        self,
        valid_loader: DataLoader,
        model: nn.Module,
        device: torch.device,
        max_iter: int = 100,
        lr: float = 0.01
    ) -> float:
        """
        Learns optimal temperature T by minimizing Negative Log Likelihood (NLL)
        on the validation set using L-BFGS.
        """
        model.eval()
        logits_list = []
        labels_list = []

        logger.info("Extracting validation logits for Temperature Scaling calibration...")
        with torch.no_grad():
            for images, targets, _ in valid_loader:
                images = images.to(device)
                outputs = model(images)
                logits_list.append(outputs.detach().cpu())
                labels_list.append(targets.cpu())

        logits = torch.cat(logits_list, dim=0)
        labels = torch.cat(labels_list, dim=0)

        nll_criterion = nn.CrossEntropyLoss()

        # Optimize temperature using L-BFGS
        optimizer = optim.LBFGS([self.temperature], lr=lr, max_iter=max_iter)

        def eval_loss():
            optimizer.zero_grad()
            scaled_logits = self.forward(logits)
            loss = nll_criterion(scaled_logits, labels)
            loss.backward()
            return loss

        optimizer.step(eval_loss)

        fitted_temp = float(self.temperature.item())
        logger.info(f"Temperature scaling converged. Optimal temperature T = {fitted_temp:.4f}")
        return fitted_temp

    def save(self, filepath: str, extra_metrics: Dict[str, Any] = None) -> None:
        """Saves temperature calibration metrics to JSON."""
        data = {
            'temperature': float(round(self.temperature.item(), 5)),
            'formula': 'calibrated_logits = raw_logits / temperature',
            'method': 'Temperature Scaling (Guo et al. 2017)',
            **(extra_metrics or {})
        }
        with open(filepath, 'w') as f:
            json.dump(data, f, indent=2)
        logger.info(f"Saved calibration artifact to {filepath}")
