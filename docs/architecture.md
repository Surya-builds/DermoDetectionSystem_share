# Architecture Overview - DERMO DETECTION

Dermo Detection is a medical decision-support AI SaaS platform designed for multi-model skin lesion screening, patient longitudinal evolution tracking, and verified doctor consultations.

```
                    ┌─────────────────┐
                    │   Patient Web   │
                    └────────┬────────┘
                             │
                    ┌────────▼────────┐
                    │ React/Frontend  │
                    └────────┬────────┘
                             │
              ┌──────────────▼──────────────┐
              │      InsForge Backend       │
              │                             │
              │ Auth / JWT / OAuth          │
              │ Edge Functions              │
              │ Authorization               │
              │ Realtime                    │
              └───────┬───────────┬─────────┘
                      │           │
              ┌───────▼───┐   ┌──▼──────────┐
              │ PostgreSQL │   │   Storage   │
              │ + RLS      │   │ Skin Images │
              └────────────┘   └─────────────┘
                      │
              ┌───────▼────────────┐
              │ ML Inference Layer │
              │                    │
              │ Skin Validator     │
              │ CNN                │
              │ EfficientNet       │
              │ ResNet             │
              │ Feature Extractor  │
              │ Random Forest      │
              │ Ensemble           │
              └────────────────────┘
```

## System Components

1. **Frontend Layer**: React 18 + Vite + TypeScript + Tailwind CSS + Lucide Icons + Recharts.
2. **Backend Services (InsForge)**: PostgreSQL database with Row-Level Security (RLS) policies, InsForge Auth, Private Storage buckets.
3. **Multi-Model ML Ensemble Layer**:
   - Skin vs Non-Skin Classifier & Quality Pipeline
   - Sub-Model 1: CNN Custom Baseline
   - Sub-Model 2: EfficientNet-B4
   - Sub-Model 3: ResNet-50
   - Sub-Model 4: Random Forest Meta-Classifier on Morphological Vectors
   - Weighted Probability Consensus & Calibrated Confidence Engine
