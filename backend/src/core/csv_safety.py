"""Helpers for writing CSV files that people open in a spreadsheet."""


def csv_text(value: str | None) -> str:
    """Stop free text from running as a formula when the file opens in a spreadsheet."""
    text = value or ""
    return f"'{text}" if text[:1] in ("=", "+", "-", "@") else text


def csv_unescape(value: str) -> str:
    """Strip the leading apostrophe added by csv_text so exported CSVs round-trip cleanly."""
    return value[1:] if value[:1] == "'" and value[1:2] in ("=", "+", "-", "@") else value
