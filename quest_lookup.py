#!/usr/bin/env python3
"""
Look up today's screened ads in the NPRA QUEST3+ public product search.

1. Ask the Apps Script for today's Sheet rows that have a search name (column L)
   and no QUEST3+ result yet (column N).
2. Search QUEST3+ (Pharmaceutical or Cosmetic) by product name, or by MAL/NOT number.
3. Send the matches back to the Apps Script, which writes them into columns N and O.

Test without the Sheet:  python quest_lookup.py --test "woods peppermint" --cat 1
"""
import argparse
import datetime as dt
import html
import json
import os
import re
import sys
import time
from zoneinfo import ZoneInfo

import requests

SGT = ZoneInfo("Asia/Singapore")
QUEST_URL = "https://quest3plus.bpfk.gov.my/pmo2/content.php"
HEADERS = {"User-Agent": "CPFPP radio ad screening helper (a few searches a day)",
           "Referer": "https://quest3plus.bpfk.gov.my/pmo2/index.php"}
MAX_SHOWN = 5
REG_NO = re.compile(r"^(MAL|NOT)\s*\d", re.I)


def log(*a):
    print(*a, flush=True)


def quest_search(text, cat, by_number=False):
    """Return (rows, error). rows = list of (reg_no, product_name, holder)."""
    data = {"func": "search", "searchBy": "2" if by_number else "1",
            "searchTxt": text, "cat": str(cat)}
    try:
        r = requests.post(QUEST_URL, data=data, headers=HEADERS, timeout=40)
        r.raise_for_status()
    except Exception as e:  # noqa: BLE001
        return [], f"{type(e).__name__}"
    rows = []
    for tr in re.findall(r"<tr[^>]*>(.*?)</tr>", r.text, re.S | re.I):
        cells = [html.unescape(re.sub(r"<[^>]+>", " ", c)) for c in
                 re.findall(r"<td[^>]*>(.*?)</td>", tr, re.S | re.I)]
        cells = [re.sub(r"\s+", " ", c).strip() for c in cells]
        if len(cells) >= 4 and cells[0].isdigit() and cells[1]:
            rows.append((cells[1], cells[2], cells[3]))
    return rows, None


def lookup(name, cat):
    """Search, trying shorter versions of the name if the full name finds nothing."""
    name = re.sub(r"\s+", " ", name).strip()
    if REG_NO.match(name):
        rows, err = quest_search(re.sub(r"\s+", "", name).upper(), cat, by_number=True)
        return rows, err, name, False
    tries = [name]
    words = name.split(" ")
    if len(words) > 2:
        tries.append(" ".join(words[:2]))
    if len(words) > 1 and len(words[0]) >= 4:
        tries.append(words[0])
    err = None
    for i, t in enumerate(tries):
        rows, err = quest_search(t, cat)
        time.sleep(2)
        if rows:
            return rows, None, t, i > 0
    return [], err, tries[-1], len(tries) > 1


def describe(name, cat_label, rows, err, used, loose):
    if err:
        return f"Carian QUEST3+ gagal ({err}). Sila semak sendiri: '{name}'."
    if not rows:
        return (f"Tiada padanan untuk '{name}' dalam QUEST3+ ({cat_label}). "
                "Bukan bukti tidak berdaftar: ejaan transkrip mungkin salah. Sila semak sendiri, "
                "dan beritahu Claude ejaan sebenar supaya ia ditambah ke senarai Nama Produk Disahkan.")
    head = f"{len(rows)} padanan ({cat_label}) untuk '{used}'"
    if loose:
        head += f" (carian dipendekkan daripada '{name}', semak padanan dengan teliti)"
    shown = "; ".join(f"{r[0]} {r[1]} ({r[2]})" for r in rows[:MAX_SHOWN])
    more = f"; dan {len(rows) - MAX_SHOWN} lagi" if len(rows) > MAX_SHOWN else ""
    return f"{head}: {shown}{more}"


def cat_code(label):
    l = (label or "").lower()
    if "bukan" in l or not l.strip():
        return None, label or "Bukan QUEST3+"
    if "kosmetik" in l or "cosmetic" in l:
        return 2, "Kosmetik"
    if "farma" in l or "pharma" in l:
        return 1, "Farmaseutikal"
    return None, label or "Bukan QUEST3+"


def script_call(method, payload):
    url = os.environ.get("APPS_SCRIPT_URL", "").strip()
    secret = os.environ.get("APPS_SCRIPT_SECRET", "").strip()
    if not url or not secret:
        sys.exit("Upload secrets are not set.")
    payload = dict(payload, secret=secret)
    if method == "GET":
        r = requests.get(url, params=payload, timeout=90)
    else:
        r = requests.post(url, data=json.dumps(payload).encode("utf-8"),
                          headers={"Content-Type": "text/plain;charset=utf-8"}, timeout=90)
    try:
        return r.json()
    except ValueError:
        sys.exit(f"The Apps Script did not answer with JSON (HTTP {r.status_code}). "
                 "Has the new Code.gs been deployed?")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--test", help="search this name and print the result, no Sheet")
    ap.add_argument("--cat", default="1", help="1 = Pharmaceutical, 2 = Cosmetic (test only)")
    ap.add_argument("--date", help="Sheet date to process, YYYY-MM-DD (default today)")
    args = ap.parse_args()

    if args.test:
        cat = int(args.cat)
        label = "Kosmetik" if cat == 2 else "Farmaseutikal"
        rows, err, used, loose = lookup(args.test, cat)
        log(describe(args.test, label, rows, err, used, loose))
        return

    date = args.date or dt.datetime.now(SGT).date().isoformat()
    j = script_call("GET", {"action": "quest_queries", "date": date})
    if not j.get("ok"):
        sys.exit(f"Could not read the Sheet: {j.get('error')}")
    queries = j.get("rows", [])
    log(f"{len(queries)} row(s) to look up for {date}.")
    results = []
    for q in queries:
        code, label = cat_code(q.get("cat"))
        name = (q.get("name") or "").strip()
        if code is None:
            text = (f"Tidak dicari: {label}. QUEST3+ hanya untuk produk farmaseutikal dan "
                    "kosmetik (alat perubatan: MDA; makanan: Bahagian Keselamatan Makanan).")
        else:
            rows, err, used, loose = lookup(name, code)
            text = describe(name, label, rows, err, used, loose)
        log(f"Row {q['row']}: {text[:160]}")
        results.append({"row": q["row"], "text": text})
    if results:
        j = script_call("POST", {"action": "quest_results", "results": results})
        if not j.get("ok"):
            sys.exit(f"Could not write to the Sheet: {j.get('error')}")
        log(f"Wrote {len(results)} result(s) to the Sheet.")


if __name__ == "__main__":
    main()
