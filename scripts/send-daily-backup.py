#!/usr/bin/env python3
"""
Daily Raut Traders DB backup email sender (zero external packages, stdlib only).
Reads ALL credentials strictly from environment variables (injected at runtime from
GitHub Actions Encrypted Secrets — never stored in any .env file or repository code).

Required environment variables:
  BACKUP_API_URL      Base URL of the Cloudflare Worker API (e.g. https://raut-traders.example.workers.dev)
  BACKUP_API_TOKEN    Read-only token matching Cloudflare secret BACKUP_API_TOKEN
  GMAIL_USER          Sender Gmail address
  GMAIL_APP_PASSWORD  16-character Google App Password (spaces allowed)
  BACKUP_TO_EMAILS    Comma-separated list of 2+ recipient email addresses
"""
from __future__ import annotations

import datetime as dt
import gzip
import json
import os
import re
import smtplib
import ssl
import sys
import urllib.error
import urllib.request
from email.message import EmailMessage

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
IST = dt.timezone(dt.timedelta(hours=5, minutes=30))


def require_env(name: str) -> str:
    val = os.environ.get(name, "").strip()
    if not val:
        raise SystemExit(f"Missing required environment variable: {name}")
    return val


def parse_recipients(raw: str) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for part in raw.split(","):
        addr = part.strip()
        if not addr:
            continue
        if not EMAIL_RE.match(addr):
            print(f"Skipping invalid recipient entry (count check only).", file=sys.stderr)
            continue
        key = addr.lower()
        if key not in seen:
            seen.add(key)
            out.append(addr)
    if not out:
        raise SystemExit("No valid recipient email addresses found in BACKUP_TO_EMAILS.")
    return out


def fetch_backup(api_url: str, token: str) -> bytes:
    url = api_url.rstrip("/") + "/api/backup/export"
    req = urllib.request.Request(
        url,
        method="GET",
        headers={
            "Authorization": f"Bearer {token}",
            "Accept": "application/json",
            "User-Agent": "raut-traders-daily-backup/1.0",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            if resp.status != 200:
                raise SystemExit(f"Backup API returned unexpected HTTP {resp.status}")
            return resp.read()
    except urllib.error.HTTPError as e:
        raise SystemExit(f"Backup API request failed with HTTP {e.code}") from None
    except urllib.error.URLError as e:
        raise SystemExit(f"Could not reach backup API: {e.reason}") from None


def build_summary(raw_json: bytes, gz_size: int, now_ist: dt.datetime) -> tuple[str, str]:
    data = json.loads(raw_json.decode("utf-8"))
    if data.get("app") != "raut-traders":
        raise SystemExit("Backup payload did not match expected format (app != 'raut-traders').")

    orders = data.get("orders") or []
    products = data.get("products") or []
    shops = data.get("shops") or []
    brands = data.get("brands") or []
    categories = data.get("categories") or []

    today_str = now_ist.strftime("%Y-%m-%d")
    today_orders = []
    for o in orders:
        created = str(o.get("createdAt") or "")
        try:
            parsed = dt.datetime.fromisoformat(created.replace("Z", "+00:00")).astimezone(IST)
            if parsed.strftime("%Y-%m-%d") == today_str:
                today_orders.append(o)
        except ValueError:
            pass
    today_revenue = sum(int(o.get("total") or 0) for o in today_orders)

    subject = f"Raut Traders Daily DB Backup — {today_str} ({len(orders)} orders)"
    body = "\n".join(
        [
            "Raut Traders — Automated Daily Database Backup",
            "=" * 46,
            f"Date (IST):      {now_ist.strftime('%d %b %Y, %I:%M %p IST')}",
            f"Orders total:    {len(orders)}",
            f"Today's orders:  {len(today_orders)} (Rs. {today_revenue:,})",
            f"Shops:           {len(shops)}",
            f"Products:        {len(products)}",
            f"Brands:          {len(brands)}",
            f"Categories:      {len(categories)}",
            f"Raw JSON size:   {len(raw_json) / 1024:.1f} KB",
            f"Attached (.gz):  {gz_size / 1024:.1f} KB",
            "",
            "How to restore:",
            "1. Unzip (gunzip / 7-Zip / WinRAR) the attached .json.gz file to get the .json backup.",
            "2. Open Admin -> Account -> Restore from file and select the .json file.",
            "",
            "Note: Image binaries are excluded from this daily email (use Admin -> Download Backup for DB + Images ZIP).",
        ]
    )
    return subject, body


def send_email(gmail_user: str, app_password: str, recipients: list[str], subject: str, body: str, filename: str, payload_gz: bytes) -> None:
    msg = EmailMessage()
    msg["From"] = gmail_user
    # Send to self and BCC all configured recipients so recipient addresses stay private from each other.
    msg["To"] = gmail_user
    msg["Bcc"] = ", ".join(recipients)
    msg["Subject"] = subject
    msg.set_content(body)
    msg.add_attachment(payload_gz, maintype="application", subtype="gzip", filename=filename)

    ctx = ssl.create_default_context()
    with smtplib.SMTP_SSL("smtp.gmail.com", 465, context=ctx, timeout=60) as smtp:
        smtp.login(gmail_user, app_password)
        smtp.send_message(msg)


def main() -> None:
    api_url = require_env("BACKUP_API_URL")
    token = require_env("BACKUP_API_TOKEN")
    gmail_user = require_env("GMAIL_USER")
    app_password = require_env("GMAIL_APP_PASSWORD").replace(" ", "")
    recipients = parse_recipients(require_env("BACKUP_TO_EMAILS"))

    now_ist = dt.datetime.now(IST)
    date_tag = now_ist.strftime("%Y-%m-%d")

    raw_json = fetch_backup(api_url, token)
    gz_bytes = gzip.compress(raw_json, compresslevel=9)
    subject, body = build_summary(raw_json, len(gz_bytes), now_ist)
    filename = f"raut-traders-backup-{date_tag}.json.gz"

    send_email(gmail_user, app_password, recipients, subject, body, filename, gz_bytes)
    print(f"Daily backup sent ({filename}, {len(gz_bytes) / 1024:.1f} KB) to {len(recipients)} recipient(s).")


if __name__ == "__main__":
    main()
