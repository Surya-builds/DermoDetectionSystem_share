import os
import glob
import json
import logging
from typing import Dict, List, Tuple, Optional
import pandas as pd
from PIL import Image
import torch
from torch.utils.data import Dataset
import torchvision.transforms as T
from sklearn.model_selection import StratifiedShuffleSplit

logger = logging.getLogger(__name__)

# Standard 7-class dermoscopic taxonomy for HAM10000 in alphabetical order
CLASSES = ['akiec', 'bcc', 'bkl', 'df', 'mel', 'nv', 'vasc']
CLASS_TO_IDX = {cls_name: idx for idx, cls_name in enumerate(CLASSES)}
IDX_TO_CLASS = {idx: cls_name for idx, cls_name in enumerate(CLASSES)}

# Clinical class descriptions
CLASS_NAMES_EXPANDED = {
    'akiec': "Actinic Keratoses and Intraepithelial Carcinoma (Pre-malignant)",
    'bcc': "Basal Cell Carcinoma (Malignant)",
    'bkl': "Benign Keratosis-like Lesions (Benign)",
    'df': "Dermatofibroma (Benign)",
    'mel': "Melanoma (Malignant)",
    'nv': "Melanocytic Nevi (Benign)",
    'vasc': "Vascular Lesions (Benign)"
}

MALIGNANT_PREMALIGNANT_CLASSES = {'mel', 'bcc', 'akiec'}
BENIGN_CLASSES = {'nv', 'bkl', 'df', 'vasc'}


def find_ham10000_images(data_dir: str) -> Dict[str, str]:
    """
    Locates all HAM10000 images under data_dir.
    Handles multiple directory structures:
    1. Split parts: data_dir/HAM10000_images_part_1 and data_dir/HAM10000_images_part_2
    2. Unified images folder: data_dir/images
    3. Flat folder: data_dir/*.jpg
    Returns a dict mapping image_id (e.g. 'ISIC_0024306') to absolute file path.
    """
    image_paths: Dict[str, str] = {}
    valid_exts = {'.jpg', '.jpeg', '.png', '.JPG', '.JPEG', '.PNG'}

    # Potential search folders
    subdirs = [
        os.path.join(data_dir, 'HAM10000_images_part_1'),
        os.path.join(data_dir, 'HAM10000_images_part_2'),
        os.path.join(data_dir, 'images'),
        os.path.join(data_dir, 'ham10000_images_part_1'),
        os.path.join(data_dir, 'ham10000_images_part_2'),
        data_dir
    ]

    for sdir in subdirs:
        if not os.path.exists(sdir):
            continue
        for entry in os.scandir(sdir):
            if entry.is_file():
                base_name, ext = os.path.splitext(entry.name)
                if ext in valid_exts:
                    image_paths[base_name] = entry.path

    logger.info(f"Discovered {len(image_paths)} unique image files in {data_dir}")
    return image_paths


def split_ham10000_by_lesion(
    metadata_df: pd.DataFrame,
    train_ratio: float = 0.70,
    val_ratio: float = 0.15,
    test_ratio: float = 0.15,
    seed: int = 42
) -> Tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """
    Splits HAM10000 into train/val/test by `lesion_id` to strictly prevent data leakage.
    HAM10000 contains multiple photographs of the same lesion under different lighting or angles.
    Splitting by image leaks identical lesions between train and test sets, artificially inflating accuracy.
    
    Stratification:
    Each lesion_id is assigned its primary diagnosis (`dx`). We stratify by `dx` at the lesion level.
    """
    assert abs((train_ratio + val_ratio + test_ratio) - 1.0) < 1e-5, "Split ratios must sum to 1.0"
    assert 'lesion_id' in metadata_df.columns, "Metadata must contain 'lesion_id'"
    assert 'dx' in metadata_df.columns, "Metadata must contain 'dx'"
    assert 'image_id' in metadata_df.columns, "Metadata must contain 'image_id'"

    # Extract unique lesion_id along with its modal diagnosis
    lesion_groups = metadata_df.groupby('lesion_id')['dx'].agg(lambda x: x.mode().iloc[0]).reset_index()

    # Step 1: Split into train (70%) and temp (30%)
    temp_ratio = val_ratio + test_ratio
    splitter_train_temp = StratifiedShuffleSplit(n_splits=1, test_size=temp_ratio, random_state=seed)
    train_idx, temp_idx = next(splitter_train_temp.split(lesion_groups['lesion_id'], lesion_groups['dx']))

    train_lesions = lesion_groups.iloc[train_idx]
    temp_lesions = lesion_groups.iloc[temp_idx].reset_index(drop=True)

    # Step 2: Split temp equally into val (15%) and test (15%)
    val_share_of_temp = val_ratio / temp_ratio
    temp_min_class_count = temp_lesions['dx'].value_counts().min()
    
    if temp_min_class_count >= 2:
        splitter_val_test = StratifiedShuffleSplit(n_splits=1, test_size=(1.0 - val_share_of_temp), random_state=seed)
        val_idx, test_idx = next(splitter_val_test.split(temp_lesions['lesion_id'], temp_lesions['dx']))
    else:
        from sklearn.model_selection import ShuffleSplit
        splitter_val_test = ShuffleSplit(n_splits=1, test_size=(1.0 - val_share_of_temp), random_state=seed)
        val_idx, test_idx = next(splitter_val_test.split(temp_lesions['lesion_id']))

    val_lesions = temp_lesions.iloc[val_idx]
    test_lesions = temp_lesions.iloc[test_idx]

    train_lesion_set = set(train_lesions['lesion_id'])
    val_lesion_set = set(val_lesions['lesion_id'])
    test_lesion_set = set(test_lesions['lesion_id'])

    # Strict disjointness verification
    assert train_lesion_set.isdisjoint(val_lesion_set), "Data leak detected: train and val share lesion_ids!"
    assert train_lesion_set.isdisjoint(test_lesion_set), "Data leak detected: train and test share lesion_ids!"
    assert val_lesion_set.isdisjoint(test_lesion_set), "Data leak detected: val and test share lesion_ids!"

    train_df = metadata_df[metadata_df['lesion_id'].isin(train_lesion_set)].copy().reset_index(drop=True)
    val_df = metadata_df[metadata_df['lesion_id'].isin(val_lesion_set)].copy().reset_index(drop=True)
    test_df = metadata_df[metadata_df['lesion_id'].isin(test_lesion_set)].copy().reset_index(drop=True)

    logger.info(
        f"Split summary by lesion_id:\n"
        f"  Train: {len(train_df)} images ({len(train_lesion_set)} lesions)\n"
        f"  Val:   {len(val_df)} images ({len(val_lesion_set)} lesions)\n"
        f"  Test:  {len(test_df)} images ({len(test_lesion_set)} lesions)"
    )

    return train_df, val_df, test_df


def save_splits(
    train_df: pd.DataFrame,
    val_df: pd.DataFrame,
    test_df: pd.DataFrame,
    out_dir: str
) -> None:
    """Saves splits to CSV files and classes to classes.json."""
    os.makedirs(out_dir, exist_ok=True)
    train_df.to_csv(os.path.join(out_dir, 'train.csv'), index=False)
    val_df.to_csv(os.path.join(out_dir, 'val.csv'), index=False)
    test_df.to_csv(os.path.join(out_dir, 'test.csv'), index=False)

    classes_path = os.path.join(out_dir, 'classes.json')
    with open(classes_path, 'w') as f:
        json.dump({
            'classes': CLASSES,
            'class_to_idx': CLASS_TO_IDX,
            'descriptions': CLASS_NAMES_EXPANDED
        }, f, indent=2)

    logger.info(f"Saved reproducible splits and classes.json to {out_dir}")


def get_transforms(img_size: int = 224) -> Tuple[T.Compose, T.Compose]:
    """
    Returns train and val/test transforms.
    Train augmentation includes:
      - RandomResizedCrop(scale 0.8-1.0)
      - RandomHorizontalFlip + RandomVerticalFlip
      - RandomRotation(30 deg)
      - ColorJitter (brightness, contrast, saturation, hue)
      - GaussianBlur
      - ImageNet Normalization
    Val/Test:
      - Resize to 256
      - CenterCrop to 224
      - ImageNet Normalization
    """
    mean = [0.485, 0.456, 0.406]
    std = [0.229, 0.224, 0.225]

    train_transform = T.Compose([
        T.RandomResizedCrop(img_size, scale=(0.8, 1.0)),
        T.RandomHorizontalFlip(p=0.5),
        T.RandomVerticalFlip(p=0.5),
        T.RandomRotation(degrees=30),
        T.ColorJitter(brightness=0.15, contrast=0.15, saturation=0.15, hue=0.05),
        T.RandomApply([T.GaussianBlur(kernel_size=(3, 3), sigma=(0.1, 1.5))], p=0.2),
        T.ToTensor(),
        T.Normalize(mean=mean, std=std)
    ])

    val_transform = T.Compose([
        T.Resize(int(img_size * 1.14)),  # e.g. 256 for 224
        T.CenterCrop(img_size),
        T.ToTensor(),
        T.Normalize(mean=mean, std=std)
    ])

    return train_transform, val_transform


class SkinLesionDataset(Dataset):
    """
    PyTorch Dataset for HAM10000 skin lesions.
    """
    def __init__(
        self,
        df: pd.DataFrame,
        image_paths: Dict[str, str],
        transform: Optional[T.Compose] = None
    ):
        self.df = df.reset_index(drop=True)
        self.image_paths = image_paths
        self.transform = transform

        # Validate that image files exist
        missing_images = []
        for img_id in self.df['image_id']:
            if img_id not in self.image_paths:
                missing_images.append(img_id)

        if missing_images:
            raise FileNotFoundError(
                f"Missing {len(missing_images)} image files referenced in metadata. "
                f"Example missing ID: {missing_images[:3]}"
            )

    def __len__(self) -> int:
        return len(self.df)

    def __getitem__(self, idx: int) -> Tuple[torch.Tensor, int, str]:
        row = self.df.iloc[idx]
        img_id = str(row['image_id'])
        img_path = self.image_paths[img_id]

        dx = str(row['dx'])
        if dx not in CLASS_TO_IDX:
            raise ValueError(f"Unknown diagnosis '{dx}' not in {CLASSES}")
        target_idx = CLASS_TO_IDX[dx]

        try:
            with Image.open(img_path) as img:
                img = img.convert('RGB')
                if self.transform is not None:
                    img_tensor = self.transform(img)
                else:
                    img_tensor = T.ToTensor()(img)
        except Exception as e:
            raise RuntimeError(f"Failed to read image at {img_path}: {e}")

        return img_tensor, target_idx, img_id
