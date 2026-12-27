"""Whose ERP this is: brand.json, written by whitelabel/erp.mjs. And where the field-service app is: FSM_URL and
SUITE_SECRET (32+ characters, the same in both) in the server's environment."""

import json
import os
from pathlib import Path

BRAND = json.loads((Path(__file__).parent / "brand.json").read_text())


def fsm_url():
    url = os.environ.get("FSM_URL", "").rstrip("/")
    return url if url.startswith(("https://", "http://")) else None


def secret():
    value = os.environ.get("SUITE_SECRET", "")
    return value if len(value) >= 32 else None
