import re
from pathlib import Path

import yaml
from langchain_core.documents import Document


def load_documents(data_dir:str) -> list[Document]:

    data_dir = Path(data_dir)
    txt_files = sorted(data_dir.rglob("*.txt"))

    docs = []

    for file_path in txt_files:

        raw_text = file_path.read_text(encoding="utf-8-sig").lstrip()

        matches = list(
            re.finditer(r"^[ \t]*---[ \t]*$", raw_text, flags=re.MULTILINE)
        )

        if len(matches) >= 2 and matches[0].start() == 0:

            first_separator = matches[0]
            second_separator = matches[1]

            metadata_text = raw_text[
                first_separator.end():second_separator.start()
            ].strip()

            content = raw_text[second_separator.end():].strip()

            metadata = yaml.safe_load(metadata_text) or {}


        else:
            metadata = {}
            content = raw_text.strip()

        if "classification_level" in metadata:
            metadata["classification_level"] = int(metadata["classification_level"])
        else:
            metadata["classification_level"] = 1  # افتراضي: أقل مستوى سرية


        # Rename department_id to domain
        if "department_id" in metadata:
            metadata["domain"] = str(metadata.pop("department_id")).strip().lower()

        # Add source
        metadata["source"] = file_path.name

        doc = Document(
            page_content=content,
            metadata=metadata
        )

# metadata contain -->
# tag: synthetic test data
# domain: finance
# classification_level: 1
# document_type: policy
# effective_date: 2026-02-01
# source: company_01_hybrid_work_conduct.txt

        docs.append(doc)

    

    return docs