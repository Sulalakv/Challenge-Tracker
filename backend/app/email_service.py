"""Configurable email delivery service (free-tier friendly, zero hardcoded credentials).

Supported providers via EMAIL_PROVIDER env var:
  - "resend": Resend HTTP API (https://resend.com — free tier, uses httpx already installed)
  - "smtp":   Standard SMTP with STARTTLS or SSL (works with Brevo, Mailtrap, Gmail App Password, etc.)
  - "none":   No email provider configured (returns sent=False honestly; logs links only if EMAIL_DEV_LOG=1)
"""
from email.message import EmailMessage
import html
import logging
import smtplib
import ssl

import httpx

from . import config

logger = logging.getLogger("challenge_tracker.email")


def is_configured() -> bool:
    p = config.EMAIL_PROVIDER
    if p == "resend":
        return bool(config.RESEND_API_KEY and config.EMAIL_FROM)
    if p == "smtp":
        return bool(config.SMTP_HOST and config.EMAIL_FROM)
    return False


def send_email(to_email: str, subject: str, text_body: str, html_body: str | None = None) -> tuple[bool, str]:
    """Send an email. Returns (sent: bool, reason: str). Never raises credentials or falsely claims success."""
    provider = config.EMAIL_PROVIDER

    if provider == "resend":
        if not config.RESEND_API_KEY or not config.EMAIL_FROM:
            logger.warning("Resend selected but RESEND_API_KEY or EMAIL_FROM is missing.")
            return False, "not_configured"
        payload: dict = {
            "from": config.EMAIL_FROM,
            "to": [to_email],
            "subject": subject,
            "text": text_body,
        }
        if html_body:
            payload["html"] = html_body
        if config.EMAIL_REPLY_TO:
            payload["reply_to"] = config.EMAIL_REPLY_TO
        try:
            resp = httpx.post(
                "https://api.resend.com/emails",
                headers={
                    "Authorization": f"Bearer {config.RESEND_API_KEY}",
                    "Content-Type": "application/json",
                },
                json=payload,
                timeout=10.0,
            )
            if 200 <= resp.status_code < 300:
                return True, "sent"
            logger.error("Resend API error status=%s", resp.status_code)
            return False, "provider_error"
        except Exception as exc:
            logger.error("Resend request failed: %s", type(exc).__name__)
            return False, "provider_error"

    if provider == "smtp":
        if not config.SMTP_HOST or not config.EMAIL_FROM:
            logger.warning("SMTP selected but SMTP_HOST or EMAIL_FROM is missing.")
            return False, "not_configured"
        msg = EmailMessage()
        msg["Subject"] = subject
        msg["From"] = config.EMAIL_FROM
        msg["To"] = to_email
        if config.EMAIL_REPLY_TO:
            msg["Reply-To"] = config.EMAIL_REPLY_TO
        msg.set_content(text_body)
        if html_body:
            msg.add_alternative(html_body, subtype="html")
        try:
            ctx = ssl.create_default_context()
            if config.SMTP_USE_SSL:
                with smtplib.SMTP_SSL(config.SMTP_HOST, config.SMTP_PORT, timeout=10, context=ctx) as server:
                    if config.SMTP_USER:
                        server.login(config.SMTP_USER, config.SMTP_PASS)
                    server.send_message(msg)
            else:
                with smtplib.SMTP(config.SMTP_HOST, config.SMTP_PORT, timeout=10) as server:
                    server.ehlo()
                    server.starttls(context=ctx)
                    server.ehlo()
                    if config.SMTP_USER:
                        server.login(config.SMTP_USER, config.SMTP_PASS)
                    server.send_message(msg)
            return True, "sent"
        except Exception as exc:
            logger.error("SMTP send failed: %s", type(exc).__name__)
            return False, "provider_error"

    if config.EMAIL_DEV_LOG and not config.IS_PROD:
        logger.info("[DEV EMAIL] To=%s Subject=%s\n%s", to_email, subject, text_body)
        return False, "dev_logged"

    return False, "not_configured"


def _wrap_html(title: str, intro: str, button_label: str, action_url: str, footer: str) -> str:
    safe_url = html.escape(action_url, quote=True)
    return f"""<!doctype html>
<html><body style="font-family:system-ui,-apple-system,sans-serif;background:#f7eee7;color:#392a24;padding:24px;">
<div style="max-width:520px;margin:auto;background:#fffaf5;border:1px solid #e5d3c5;border-radius:16px;padding:24px;">
<h2 style="margin:0 0 12px;color:#6e4332;">{html.escape(title)}</h2>
<p style="line-height:1.5;margin:0 0 20px;">{html.escape(intro)}</p>
<p style="margin:0 0 20px;"><a href="{safe_url}" style="display:inline-block;background:#b9795f;color:#fff8f2;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:700;">{html.escape(button_label)}</a></p>
<p style="font-size:13px;color:#6a564c;word-break:break-all;">Or copy this link:<br>{safe_url}</p>
<p style="font-size:12px;color:#6a564c;margin-top:20px;border-top:1px solid #e5d3c5;padding-top:12px;">{html.escape(footer)}</p>
</div></body></html>"""


def send_verification_email(to_email: str, name: str, token: str) -> tuple[bool, str]:
    link = f"{config.APP_URL}/app/?verify={token}"
    hours = config.VERIFY_TOKEN_HOURS
    greeting = f"Hi {name}," if name else "Hi,"
    subject = "Verify your email — My Challenges"
    text_body = (
        f"{greeting}\n\n"
        f"Please verify your email address for My Challenges by opening this link:\n{link}\n\n"
        f"This link expires in {hours} hours.\n"
        f"If you did not create this account, you can safely ignore this email.\n"
    )
    html_body = _wrap_html(
        "Verify your email",
        f"{greeting} Please confirm your email address to complete your My Challenges account setup.",
        "Verify email",
        link,
        f"This link expires in {hours} hours. If you did not sign up, you can ignore this message.",
    )
    return send_email(to_email, subject, text_body, html_body)


def send_password_reset_email(to_email: str, name: str, token: str) -> tuple[bool, str]:
    link = f"{config.APP_URL}/app/?reset={token}"
    minutes = config.RESET_TOKEN_MINUTES
    greeting = f"Hi {name}," if name else "Hi,"
    subject = "Reset your password — My Challenges"
    text_body = (
        f"{greeting}\n\n"
        f"Someone requested a password reset for your My Challenges account.\n"
        f"Open this link to choose a new password:\n{link}\n\n"
        f"This link expires in {minutes} minutes and can only be used once.\n"
        f"If you did not request this, you can safely ignore this email — your password has not changed.\n"
    )
    html_body = _wrap_html(
        "Reset your password",
        f"{greeting} Open the link below to set a new password for your My Challenges account.",
        "Reset password",
        link,
        f"This single-use link expires in {minutes} minutes. If you did not request a reset, ignore this email.",
    )
    return send_email(to_email, subject, text_body, html_body)
