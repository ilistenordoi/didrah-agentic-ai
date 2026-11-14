"""Conservative flags only; never rewrite or certify extracted text."""

def assess_quality(method: str, segments: list[dict]) -> tuple[str, list[str]]:
    warnings: list[str] = []
    if method == "ocr":
        warnings.append("ocr_requires_review")
    text = "".join(item["text"] for item in segments)
    if "\ufffd" in text or "\u066e" in text or any("\ue000" <= c <= "\uf8ff" for c in text):
        warnings.append("suspect_characters")
    return ("needs_review" if warnings else "unverified", warnings)
