# ML Pipeline & HAM10000 Ensemble Architecture

## 1. Image Quality & Skin Validation Pipeline

Every uploaded photograph passes through a multi-stage validation check prior to ML classification:
1. **Resolution Check**: Minimum 200x200 pixels.
2. **Skin Color Ratio Filter**: Heuristic RGB & HSV skin tone distribution analysis ensuring human skin occupies at least 35% of the frame. Non-skin objects (paper, clothing, screens, furniture) are rejected automatically.
3. **Lighting & Contrast Validation**: Evaluates luminance and contrast scores to reject dark or overly blurred images.
4. **ROI Cropping**: Segments lesion Region of Interest for normalized model input.

## 2. HAM10000 7-Class Dermoscopic Taxonomy

- `nv`: Melanocytic nevi (Benign)
- `mel`: Melanoma (Suspicious / Higher Risk)
- `bkl`: Benign keratosis-like lesions (Likely Benign)
- `bcc`: Basal cell carcinoma (Higher Risk)
- `akiec`: Actinic keratoses / Bowen's disease (Intermediate Risk)
- `vasc`: Vascular lesions (Likely Benign)
- `df`: Dermatofibroma (Likely Benign)

## 3. Sub-Model Ensemble

- **Sub-Model 1 (CNN Baseline)**: 5-Layer ConvNet + BatchNorm
- **Sub-Model 2 (EfficientNet-B4)**: Compound scaled neural network
- **Sub-Model 3 (ResNet-50)**: Deep residual skip connection model
- **Sub-Model 4 (Random Forest)**: 100-tree forest over morphological feature vectors
- **Consensus Layer**: Weighted average probability calculation, model agreement classification (`High (4/4 Consensus)`, `Moderate (3/4 Consensus)`, `Low (Models Disagree)`).
