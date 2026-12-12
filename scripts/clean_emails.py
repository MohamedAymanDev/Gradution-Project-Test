"""Clean and split the Spam/Ham email dataset (P6, T3).

What changed from the delivered version:
  * kagglehub is imported inside the function, so importing this module no
    longer needs network or the package;
  * the output path defaults to data/emails/emails.csv, matching the tree in
    this folder, instead of data/emails.csv;
  * --input lets you run it on a CSV you already have (offline), which is how
    emails_with_split.csv was produced;
  * the label column is normalised to lowercase and the split is written as a
    column, so P7 can score by split.

Usage:
    python clean_emails.py                       # downloads from Kaggle
    python clean_emails.py --input raw.csv       # offline, from a local file
"""

from __future__ import annotations

import argparse
import os

import numpy as np
import pandas as pd


def clean_and_split_emails(
    input_path: str | None = None,
    output_path: str = "data/emails/emails.csv",
    seed: int = 42,
) -> pd.DataFrame:
    """Load, clean, deduplicate and split the dataset 70/15/15 per label."""
    if input_path:
        df = pd.read_csv(input_path)
    else:
        import kagglehub  # imported here: only needed when downloading

        dataset_dir = kagglehub.dataset_download("venky73/spam-mails-dataset")
        csv_files = [os.path.join(dataset_dir, f) for f in os.listdir(dataset_dir) if f.endswith(".csv")]
        if not csv_files:
            raise FileNotFoundError("No CSV file found in the downloaded dataset directory.")
        df = pd.read_csv(csv_files[0])

    text_col = [c for c in df.columns if "text" in c.lower() or "message" in c.lower()][0]
    label_col = [c for c in df.columns if "label" in c.lower() and "num" not in c.lower()][0]

    df = df[[text_col, label_col]].rename(columns={text_col: "text", label_col: "label"})
    df["text"] = df["text"].astype(str).str.strip()
    df["label"] = df["label"].astype(str).str.strip().str.lower()
    df = df[df["text"].str.len() > 5].dropna().drop_duplicates(subset=["text"]).reset_index(drop=True)

    rng = np.random.default_rng(seed)
    splits = [""] * len(df)
    for _, group in df.groupby("label"):
        indices = group.index.to_numpy().copy()
        rng.shuffle(indices)
        n = len(indices)
        n_train, n_val = int(round(0.70 * n)), int(round(0.15 * n))
        splits[indices[:n_train]] = "train"
        splits[indices[n_train:n_train + n_val]] = "val"
        splits[indices[n_train + n_val:]] = "test"

    df["split"] = splits
    os.makedirs(os.path.dirname(output_path) or ".", exist_ok=True)
    df.to_csv(output_path, index=False, encoding="utf-8")
    return df


def main() -> None:
    parser = argparse.ArgumentParser(description="Clean and split the spam/ham email dataset.")
    parser.add_argument("--input", default=None, help="existing raw CSV (skips the Kaggle download)")
    parser.add_argument("--output", default="data/emails/emails.csv")
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    df = clean_and_split_emails(args.input, args.output, args.seed)
    print(f"Saved {len(df)} rows to {args.output}")
    print(pd.crosstab(df["label"], df["split"], margins=True))


if __name__ == "__main__":
    main()
