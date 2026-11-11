import os
import sys

# Ensure project root is in sys.path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

import json
import argparse
from PIL import Image
import torch
import torchvision.transforms as T

from ml.dataset import CLASSES, CLASS_NAMES_EXPANDED, MALIGNANT_PREMALIGNANT_CLASSES
from ml.model import SkinLesionClassifier, get_device


def get_inference_transform(img_size: int = 224) -> T.Compose:
    return T.Compose([
        T.Resize(int(img_size * 1.14)),
        T.CenterCrop(img_size),
        T.ToTensor(),
        T.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225])
    ])


def main():
    parser = argparse.ArgumentParser(description="Predict skin lesion diagnosis from an image file")
    parser.add_argument('--image_path', type=str, required=True, help="Path to lesion image (JPEG/PNG)")
    parser.add_argument('--checkpoint', type=str, default='ml/artifacts/best_model.pt', help="Path to trained checkpoint")
    parser.add_argument('--calibration', type=str, default='ml/artifacts/calibration.json', help="Path to calibration.json")
    parser.add_argument('--classes', type=str, default='ml/artifacts/classes.json', help="Path to classes.json")
    parser.add_argument('--model', type=str, default='efficientnet_b0', help="Model architecture")
    parser.add_argument('--device', type=str, default='auto', help="'auto', 'cuda', 'mps', or 'cpu'")
    args = parser.parse_args()

    if not os.path.exists(args.image_path):
        raise FileNotFoundError(f"Image not found at '{args.image_path}'")
    if not os.path.exists(args.checkpoint):
        raise FileNotFoundError(f"Checkpoint not found at '{args.checkpoint}'. Train the model first.")

    device = get_device(args.device)

    # 1. Load Classes
    classes_list = CLASSES
    if os.path.exists(args.classes):
        with open(args.classes, 'r') as f:
            cdata = json.load(f)
            classes_list = cdata.get('classes', CLASSES)

    # 2. Load Model
    model = SkinLesionClassifier(
        model_name=args.model,
        num_classes=len(classes_list),
        pretrained=False
    ).to(device)

    model.load_state_dict(torch.load(args.checkpoint, map_location=device))
    model.eval()

    # 3. Load Calibration Temperature
    temperature = 1.0
    if os.path.exists(args.calibration):
        with open(args.calibration, 'r') as f:
            cal_data = json.load(f)
            temperature = float(cal_data.get('temperature', 1.0))

    # 4. Load and Preprocess Image
    try:
        with Image.open(args.image_path) as img:
            img = img.convert('RGB')
            transform = get_inference_transform(224)
            img_tensor = transform(img).unsqueeze(0).to(device)
    except Exception as e:
        raise RuntimeError(f"Failed to load or preprocess image '{args.image_path}': {e}")

    # 5. Forward Pass
    with torch.no_grad():
        raw_logits = model(img_tensor)
        calibrated_logits = raw_logits / max(temperature, 1e-4)
        probs = torch.softmax(calibrated_logits, dim=1).squeeze(0).cpu().numpy()

    # 6. Build Results Dictionary
    pred_idx = int(probs.argmax())
    predicted_class = classes_list[pred_idx]
    confidence = float(round(probs[pred_idx] * 100, 2))
    uncertainty = float(round((1.0 - probs[pred_idx]) * 100, 2))

    class_probabilities = {
        cls_code: float(round(prob, 5))
        for cls_code, prob in zip(classes_list, probs)
    }

    is_high_risk = predicted_class in MALIGNANT_PREMALIGNANT_CLASSES

    output_payload = {
        "status": "success",
        "image_path": os.path.abspath(args.image_path),
        "model_architecture": args.model,
        "calibrated_with_temperature": round(temperature, 4),
        "prediction": {
            "class_code": predicted_class,
            "diagnosis_name": CLASS_NAMES_EXPANDED.get(predicted_class, predicted_class),
            "confidence_percentage": confidence,
            "uncertainty_percentage": uncertainty,
            "is_malignant_or_premalignant": is_high_risk,
            "clinical_triage": "Prompt Biopsy / Specialist Consultation Recommended" if is_high_risk else "Routine Dermatological Monitoring"
        },
        "class_probabilities": class_probabilities
    }

    print(json.dumps(output_payload, indent=2))


if __name__ == '__main__':
    main()
