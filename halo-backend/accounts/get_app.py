import base64
import html
import json
import re

from django.conf import settings
from django.db import IntegrityError
from django.http import HttpResponse
from rest_framework import permissions, serializers, status
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle
from rest_framework.views import APIView

from config.analytics import capture

from .avatars import resolve_avatar_svg
from .models import WaitlistEntry

_SAFE_FIRST_NAME_RE = re.compile(r"^[A-Za-z][A-Za-z '\-]{0,23}$")
_SAFE_REF_RE = re.compile(r"^[a-z0-9_-]{1,32}$")


def _detect_platform(user_agent: str) -> str:
    ua = (user_agent or "").lower()
    if "iphone" in ua or "ipad" in ua or "ipod" in ua:
        return "ios"
    if "android" in ua:
        return "android"
    return "desktop"


def _sanitize_first_name(raw: str | None) -> str:
    cleaned = (raw or "").strip()
    if cleaned and _SAFE_FIRST_NAME_RE.match(cleaned):
        return cleaned
    return ""


def _sanitize_ref(raw: str | None) -> str:
    cleaned = (raw or "").strip().lower()
    if cleaned and _SAFE_REF_RE.match(cleaned):
        return cleaned
    return "direct"


def _avatar_data_url(key: str) -> str:
    svg = resolve_avatar_svg(key, key)
    if not svg:
        return ""
    return "data:image/svg+xml;base64," + base64.b64encode(svg.encode("utf-8")).decode("ascii")


class WaitlistInput(serializers.Serializer):
    email = serializers.EmailField(max_length=254)
    platform = serializers.ChoiceField(
        choices=WaitlistEntry.Platform.choices,
        required=False,
        default=WaitlistEntry.Platform.IOS,
    )
    source = serializers.CharField(max_length=32, required=False, allow_blank=True, default="")


class WaitlistView(APIView):
    permission_classes = [permissions.AllowAny]
    throttle_classes = [AnonRateThrottle]

    def post(self, request):
        serializer = WaitlistInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data["email"].strip().lower()
        platform = serializer.validated_data["platform"]
        source = _sanitize_ref(serializer.validated_data.get("source"))

        existing = WaitlistEntry.objects.filter(email__iexact=email).first()
        if existing:
            return Response({"joined": True, "already_on_list": True}, status=status.HTTP_200_OK)

        try:
            WaitlistEntry.objects.create(email=email, platform=platform, source=source)
        except IntegrityError:
            return Response({"joined": True, "already_on_list": True}, status=status.HTTP_200_OK)

        capture("waitlist_joined", "web_visitor", {"platform": platform, "source": source})
        return Response({"joined": True, "already_on_list": False}, status=status.HTTP_201_CREATED)


_GET_PAGE_TEMPLATE = """<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
  <meta name="theme-color" content="#EEE4FA" />
  <meta property="og:site_name" content="halo." />
  <meta property="og:title" content="__OG_TITLE__" />
  <meta property="og:description" content="Calm, everyday personal safety and commute companion. Share ETAs and live trips without constant texting." />
  <meta property="og:type" content="website" />
  <title>__PAGE_TITLE__</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Playfair+Display:wght@700;800&display=swap" rel="stylesheet" />
  <style>
    :root {
      --paper: #FFF9F7;
      --card: #FFFCFA;
      --ink: #301333;
      --ink-soft: #59445E;
      --muted: #5F4D64;
      --line: #E7DCE8;
      --violet: #4720EA;
      --safe: #167262;
      --safe-soft: #ECF7F1;
      --safe-border: #C4E3D4;
    }

    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      min-height: 100svh;
      background: var(--paper);
      color: var(--ink);
      font-family: 'DM Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      -webkit-font-smoothing: antialiased;
      text-rendering: optimizeLegibility;
    }

    /* ── Full-bleed Daybook-style blended fading lavender map hero ── */
    .page {
      min-height: 100svh;
      display: flex;
      flex-direction: column;
      background: var(--paper);
    }
    .hero-band {
      position: relative;
      overflow: hidden;
      background: linear-gradient(180deg, #EEE4FA 0%, #F7F1FC 56%, var(--paper) 100%);
      flex: 1;
    }
    .hero-map-bg {
      position: absolute;
      inset: 0;
      pointer-events: none;
      overflow: hidden;
      z-index: 0;
    }
    .hero-map-bg svg {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      display: block;
      opacity: 0.72;
    }
    .hero-map-fade {
      position: absolute;
      inset: 0;
      background:
        linear-gradient(180deg, rgba(238, 228, 250, 0.88) 0%, rgba(242, 234, 251, 0.42) 34%, rgba(255, 249, 247, 0.14) 68%, var(--paper) 99%),
        linear-gradient(90deg, rgba(255, 249, 247, 0.72) 0%, rgba(255, 249, 247, 0.08) 46%, rgba(255, 249, 247, 0.04) 100%);
    }
    @media (max-width: 879px) {
      .hero-map-bg svg {
        top: 110px;
        height: calc(100% - 70px);
        opacity: 0.68;
      }
      .hero-map-fade {
        background:
          linear-gradient(180deg, rgba(238, 228, 250, 0.96) 0%, rgba(244, 237, 252, 0.72) 36%, rgba(244, 237, 252, 0.18) 64%, var(--paper) 99%);
      }
    }

    .container {
      position: relative;
      z-index: 1;
      width: 100%;
      max-width: 1040px;
      margin: 0 auto;
      padding: 0 22px;
    }
    @media (min-width: 880px) {
      .container { padding: 0 36px; }
    }

    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      padding: max(22px, env(safe-area-inset-top)) 0 18px;
    }
    .brand {
      font-family: 'Playfair Display', Georgia, serif;
      font-weight: 800;
      font-size: 32px;
      letter-spacing: -0.05em;
      line-height: 1;
      color: var(--ink);
      text-decoration: none;
    }
    .brand span { color: var(--violet); }
    .topbar-meta {
      font-size: 11.5px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--muted);
    }

    .hero-grid {
      display: grid;
      grid-template-columns: 1fr;
      gap: 28px;
      align-items: center;
      padding: 16px 0 38px;
    }
    @media (min-width: 880px) {
      .hero-grid {
        grid-template-columns: minmax(0, 1.06fr) minmax(0, 0.94fr);
        gap: 54px;
        padding: 46px 0 64px;
      }
    }

    .hero-copy {
      display: flex;
      flex-direction: column;
      gap: 18px;
    }
    .eyebrow {
      margin: 0;
      font-size: 11.5px;
      font-weight: 700;
      letter-spacing: 0.09em;
      text-transform: uppercase;
      color: var(--violet);
    }
    .hero-title {
      margin: 0;
      font-family: 'Playfair Display', Georgia, serif;
      font-weight: 700;
      font-size: clamp(38px, 8.8vw, 58px);
      line-height: 1.02;
      letter-spacing: -0.036em;
      color: var(--ink);
      text-wrap: balance;
    }
    .hero-lead {
      margin: 0;
      font-size: 16px;
      line-height: 1.58;
      color: var(--ink-soft);
      max-width: 44ch;
    }

    /* ── Clean CTA block from Direction B ── */
    .cta-area {
      display: flex;
      flex-direction: column;
      gap: 11px;
      padding-top: 6px;
      max-width: 390px;
      width: 100%;
    }
    .btn {
      appearance: none;
      text-decoration: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 9px;
      width: 100%;
      min-height: 52px;
      padding: 0 22px;
      border-radius: 14px;
      border: 0;
      font-family: inherit;
      font-size: 15.5px;
      font-weight: 700;
      cursor: pointer;
      transition: transform 0.12s ease, opacity 0.15s ease;
    }
    .btn:active { transform: scale(0.985); }
    .btn:disabled { opacity: 0.65; cursor: default; }
    .btn-primary {
      background: var(--violet);
      color: #FFFFFF;
      box-shadow: 0 12px 26px -12px rgba(71, 32, 234, 0.56);
    }
    .cta-subrow {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      font-size: 13px;
      color: var(--muted);
    }
    .text-btn {
      appearance: none;
      background: none;
      border: 0;
      padding: 0;
      font-family: inherit;
      font-size: 13px;
      font-weight: 600;
      color: var(--violet);
      cursor: pointer;
      white-space: nowrap;
    }
    .text-btn.subtle {
      color: var(--ink-soft);
      font-weight: 500;
      text-decoration: underline;
      text-underline-offset: 3px;
      text-decoration-color: #CBBBD8;
    }

    .apk-steps {
      background: rgba(255, 252, 250, 0.94);
      border: 1px solid var(--line);
      border-radius: 14px;
      padding: 12px 14px;
      font-size: 12.5px;
      line-height: 1.55;
      color: var(--ink-soft);
    }
    .apk-steps strong { color: var(--ink); }

    .wl-row {
      display: flex;
      gap: 8px;
    }
    @media (max-width: 420px) {
      .wl-row { flex-direction: column; }
    }
    .wl-input {
      flex: 1;
      min-width: 0;
      min-height: 48px;
      padding: 0 14px;
      border-radius: 13px;
      border: 1.5px solid #D9CBE2;
      background: rgba(255, 255, 255, 0.96);
      color: var(--ink);
      font-family: inherit;
      font-size: 15px;
      outline: none;
      transition: border-color 0.15s ease;
    }
    .wl-input:focus { border-color: var(--violet); }
    .wl-submit-btn {
      width: auto;
      min-height: 48px;
      padding: 0 20px;
      flex-shrink: 0;
    }
    @media (max-width: 420px) {
      .wl-submit-btn { width: 100%; }
    }
    .wl-feedback {
      margin: 0;
      font-size: 13px;
      line-height: 1.45;
      padding: 10px 13px;
      border-radius: 12px;
      font-weight: 600;
    }
    .wl-feedback.ok { background: var(--safe-soft); border: 1px solid var(--safe-border); color: var(--safe); }
    .wl-feedback.err { background: #FCEEEB; border: 1px solid #F0C4BC; color: #AE301D; }

    /* Hero Floating Route Card (Daybook visual centerpiece) */
    .hero-card {
      background: var(--card);
      border: 1px solid #E3D6EC;
      border-radius: 28px;
      overflow: hidden;
      box-shadow: 0 26px 58px -28px rgba(48, 19, 51, 0.24), 0 4px 14px rgba(48, 19, 51, 0.04);
    }
    .hero-card-map {
      position: relative;
      aspect-ratio: 460 / 226;
      background: #F1E8F5;
      overflow: hidden;
    }
    .hero-card-map svg {
      width: 100%;
      height: 100%;
      display: block;
    }
    .hero-card-map-fade {
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      height: 68px;
      background: linear-gradient(180deg, rgba(255, 252, 250, 0) 0%, var(--card) 100%);
      pointer-events: none;
    }
    .hero-card-foot {
      padding: 4px 20px 20px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .hc-kicker {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--muted);
    }
    .hc-title {
      margin: 2px 0 0;
      font-family: 'Playfair Display', Georgia, serif;
      font-size: clamp(18px, 5vw, 22px);
      font-weight: 700;
      letter-spacing: -0.025em;
      color: var(--ink);
      white-space: nowrap;
    }
    .hc-badge {
      background: var(--safe-soft);
      color: var(--safe);
      border: 1px solid var(--safe-border);
      border-radius: 10px;
      padding: 7px 11px;
      font-size: 12.5px;
      font-weight: 700;
      white-space: nowrap;
      flex-shrink: 0;
    }

    /* ── Numbered Editorial Story Strip (Direction A) ── */
    .story-band {
      padding: 8px 0 42px;
    }
    .story-grid {
      border-top: 1px solid var(--line);
      padding-top: 28px;
      display: grid;
      grid-template-columns: 1fr;
      gap: 24px;
    }
    @media (min-width: 880px) {
      .story-grid {
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 32px;
        padding-top: 34px;
      }
    }
    .story-num {
      font-family: 'Playfair Display', Georgia, serif;
      font-size: 27px;
      font-weight: 700;
      color: var(--violet);
      line-height: 1;
    }
    .story-title {
      margin: 8px 0 4px;
      font-size: 16px;
      font-weight: 700;
      color: var(--ink);
    }
    .story-copy {
      margin: 0;
      font-size: 14px;
      line-height: 1.54;
      color: var(--muted);
    }

    .footer {
      border-top: 1px solid var(--line);
      padding: 18px 0 max(26px, env(safe-area-inset-bottom));
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 10px;
      font-size: 12.5px;
      color: var(--muted);
    }
    .footer-brand {
      font-family: 'Playfair Display', Georgia, serif;
      font-weight: 800;
      font-size: 20px;
      letter-spacing: -0.04em;
      color: var(--ink);
    }
    .footer-brand span { color: var(--violet); }
    .hidden { display: none !important; }
  </style>
</head>
<body>
  <div class="page">
    <section class="hero-band">
      <div class="hero-map-bg" aria-hidden="true">
        <svg viewBox="0 0 1200 580" preserveAspectRatio="xMidYMid slice">
          <rect width="1200" height="580" fill="#F2EAF9"/>
          <!-- Soft city blocks & sage parks -->
          <rect x="36" y="42" width="160" height="106" rx="16" fill="#E6DCEF"/>
          <rect x="240" y="34" width="180" height="90" rx="16" fill="#E1EBD8"/>
          <rect x="468" y="28" width="144" height="118" rx="16" fill="#E8E0F1"/>
          <rect x="652" y="38" width="192" height="94" rx="16" fill="#E1EBD8"/>
          <rect x="890" y="42" width="210" height="116" rx="16" fill="#E6DCEF"/>
          <rect x="28" y="200" width="142" height="156" rx="16" fill="#EAE1F2"/>
          <rect x="220" y="190" width="192" height="110" rx="16" fill="#E6DCEF"/>
          <rect x="454" y="198" width="174" height="134" rx="16" fill="#E1EBD8"/>
          <rect x="674" y="186" width="164" height="118" rx="16" fill="#E6DCEF"/>
          <rect x="876" y="204" width="248" height="152" rx="16" fill="#E1EBD8"/>
          <rect x="190" y="356" width="240" height="110" rx="16" fill="#EAE1F2"/>
          <rect x="520" y="386" width="196" height="122" rx="16" fill="#E6DCEF"/>
          <rect x="780" y="394" width="220" height="116" rx="16" fill="#EAE1F2"/>
          <!-- Soft white street grid -->
          <path d="M0 164h1200M0 326h1200M0 468h1200M206 0v580M438 0v580M646 0v580M862 0v580M1080 0v580" stroke="#FFFFFF" stroke-width="11" fill="none"/>
          <path d="M96 0v580M330 0v580M548 0v580M752 0v580M968 0v580M0 84h1200M0 250h1200M0 400h1200" stroke="#FFFFFF" stroke-width="4.5" fill="none" opacity="0.68"/>
          <!-- Subtle lavender route arc behind hero -->
          <path d="M 150 432 C 320 432, 420 264, 610 268 C 770 272, 870 184, 1020 148" stroke="#D8C9EC" stroke-width="16" stroke-linecap="round" fill="none" opacity="0.3"/>
          <path d="M 150 432 C 320 432, 420 264, 610 268 C 770 272, 870 184, 1020 148" stroke="#FFFFFF" stroke-width="4.5" stroke-dasharray="9 9" stroke-linecap="round" fill="none" opacity="0.55"/>
        </svg>
        <div class="hero-map-fade"></div>
      </div>

      <div class="container">
        <header class="topbar">
          <span class="brand">halo<span>.</span></span>
          <span class="topbar-meta">__TOPBAR_META__</span>
        </header>

        <div class="hero-grid">
          <div class="hero-copy">
            <p id="ref-eyebrow" class="eyebrow __REF_CLASS__">__REF_LABEL__</p>
            <h1 class="hero-title">Calm safety for everyday trips.</h1>
            <p class="hero-lead">Share an ETA, let your circle follow along, and automatically confirm you arrived. SOS stays one tap away if plans go wrong.</p>

            <!-- Android CTA (exact Direction B block) -->
            <div id="cta-android" class="cta-area __ANDROID_CLASS__">
              <a id="download-btn" class="btn btn-primary" href="__APK_URL__" rel="noopener noreferrer">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m0 0-4-4m4 4 4-4M5 17v2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2"/></svg>
                <span>__ANDROID_BTN__</span>
              </a>
              <div class="cta-subrow">
                <span>__ANDROID_META__</span>
                <button id="show-ios-btn" class="text-btn __SHOW_IOS_CLASS__" type="button">On iPhone? Join waitlist →</button>
              </div>
              <button id="toggle-steps-btn" class="text-btn subtle __APK_STEPS_CLASS__" type="button" style="align-self:flex-start">How to install (.apk)</button>
              <div id="apk-steps" class="apk-steps hidden">
                1. Tap download to save <strong>halo.apk</strong>.<br />
                2. Open the file and allow installation from your browser.
              </div>
            </div>

            <!-- Waitlist CTA (swaps cleanly in place — primary on iOS or when no APK URL) -->
            <div id="cta-ios" class="cta-area __WAITLIST_CLASS__">
              <form id="waitlist-form" class="wl-row" novalidate>
                <input id="wl-email" class="wl-input" type="email" inputmode="email" autocomplete="email" placeholder="you@example.com" required />
                <button id="wl-submit" class="btn btn-primary wl-submit-btn" type="submit">Notify me</button>
              </form>
              <p id="wl-feedback" class="wl-feedback hidden"></p>
              <div class="cta-subrow">
                <span>__WL_COPY__</span>
                <button id="show-android-btn" class="text-btn __SHOW_ANDROID_CLASS__" type="button">← Android APK</button>
              </div>
            </div>
          </div>

          <!-- Signature Blended Route Card (Daybook visual anchor) -->
          <div class="hero-card">
            <div class="hero-card-map">
              <svg viewBox="0 0 460 226" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
                <defs>
                  <clipPath id="hero-av-clip"><circle cx="0" cy="0" r="21"/></clipPath>
                  <filter id="hero-av-sh" x="-40%" y="-40%" width="180%" height="180%">
                    <feDropShadow dx="0" dy="4" stdDeviation="5" flood-color="#301333" flood-opacity="0.24"/>
                  </filter>
                </defs>
                <rect width="460" height="226" fill="#F1E8F5"/>
                <rect x="20" y="18" width="88" height="54" rx="10" fill="#E6DCEF"/>
                <rect x="134" y="12" width="100" height="48" rx="10" fill="#E2EAD9"/>
                <rect x="260" y="16" width="84" height="58" rx="10" fill="#E6DCEF"/>
                <rect x="366" y="20" width="76" height="54" rx="10" fill="#EAE1F2"/>
                <rect x="22" y="102" width="74" height="82" rx="10" fill="#EAE1F2"/>
                <rect x="120" y="90" width="106" height="52" rx="10" fill="#E6DCEF"/>
                <rect x="252" y="104" width="100" height="68" rx="10" fill="#E2EAD9"/>
                <rect x="368" y="108" width="74" height="78" rx="10" fill="#E6DCEF"/>
                <path d="M0 84h460M0 156h460M116 0v226M238 0v226M356 0v226" stroke="#FFFDFD" stroke-width="8.5" fill="none"/>
                <path d="M44 0v226M180 0v226M300 0v226" stroke="#FFFDFD" stroke-width="3.5" fill="none" opacity="0.72"/>
                <path d="M 96 156 C 160 156, 182 80, 258 82 C 310 84, 338 66, 366 58" stroke="#D7CBE7" stroke-width="14" stroke-linecap="round" fill="none"/>
                <path d="M 96 156 C 160 156, 182 80, 258 82 C 310 84, 338 66, 366 58" stroke="#FFFFFF" stroke-width="4" stroke-dasharray="8 8" stroke-linecap="round" fill="none"/>
                <path d="M 96 156 C 160 156, 182 80, 258 82" stroke="#4720EA" stroke-width="5" stroke-linecap="round" fill="none"/>
                <circle cx="96" cy="156" r="6.5" fill="#301333" stroke="#FFFFFF" stroke-width="3"/>
                <circle cx="366" cy="58" r="16" fill="rgba(22,114,98,0.18)"/>
                <circle cx="366" cy="58" r="7.5" fill="#167262" stroke="#FFFFFF" stroke-width="3"/>
                <g transform="translate(248 82)" filter="url(#hero-av-sh)">
                  <circle r="29" fill="rgba(71,32,234,0.14)"/>
                  <circle r="24" fill="#FFFFFF" stroke="#4720EA" stroke-width="2.5"/>
                  <image x="-21" y="-21" width="42" height="42" preserveAspectRatio="xMidYMid slice" clip-path="url(#hero-av-clip)" href="__AV_PRIMARY__"/>
                </g>
                <rect x="302" y="80" width="128" height="24" rx="6" fill="#301333"/>
                <text x="366" y="96" text-anchor="middle" font-family="DM Sans, sans-serif" font-size="11.5" fill="#FFFFFF" font-weight="600">Home · 8:42 PM</text>
              </svg>
              <div class="hero-card-map-fade"></div>
            </div>
            <div class="hero-card-foot">
              <div>
                <span class="hc-kicker">No nagging texts</span>
                <h2 class="hc-title">Arriving by 8:42 PM.</h2>
              </div>
              <span class="hc-badge">Safe arrival</span>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="story-band">
      <div class="container">
        <div class="story-grid">
          <div>
            <div class="story-num">01</div>
            <h3 class="story-title">Plan in two taps</h3>
            <p class="story-copy">Save your routine trips once. Set an ETA, add a cab plate if you want, and head out.</p>
          </div>
          <div>
            <div class="story-num">02</div>
            <h3 class="story-title">Share without the app</h3>
            <p class="story-copy">Send an expiring web link anyone can open. Live location wipes the moment you arrive.</p>
          </div>
          <div>
            <div class="story-num">03</div>
            <h3 class="story-title">SOS always close</h3>
            <p class="story-copy">One-tap alerts, offline SMS fallback, and Medical ID ready if a calm trip ever turns urgent.</p>
          </div>
        </div>
      </div>
    </section>

    <div class="container">
      <footer class="footer">
        <span>Built for everyday peace of mind.</span>
        <span class="footer-brand">halo<span>.</span></span>
      </footer>
    </div>
  </div>

  <script>
    const PLATFORM = __PLATFORM_JSON__;
    const SOURCE = __SOURCE_JSON__;
    const ctaAndroid = document.getElementById('cta-android');
    const ctaIos = document.getElementById('cta-ios');
    const showIosBtn = document.getElementById('show-ios-btn');
    const showAndroidBtn = document.getElementById('show-android-btn');
    const toggleStepsBtn = document.getElementById('toggle-steps-btn');
    const apkSteps = document.getElementById('apk-steps');
    const form = document.getElementById('waitlist-form');
    const emailInput = document.getElementById('wl-email');
    const submitBtn = document.getElementById('wl-submit');
    const feedback = document.getElementById('wl-feedback');

    if (showIosBtn) {
      showIosBtn.addEventListener('click', () => {
        ctaAndroid.classList.add('hidden');
        ctaIos.classList.remove('hidden');
        emailInput.focus();
      });
    }
    if (showAndroidBtn) {
      showAndroidBtn.addEventListener('click', () => {
        ctaIos.classList.add('hidden');
        ctaAndroid.classList.remove('hidden');
      });
    }
    if (toggleStepsBtn && apkSteps) {
      toggleStepsBtn.addEventListener('click', () => {
        apkSteps.classList.toggle('hidden');
      });
    }

    if (form) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = emailInput.value.trim();
        if (!email || !email.includes('@')) {
          feedback.className = 'wl-feedback err';
          feedback.textContent = 'Enter a valid email address.';
          return;
        }
        submitBtn.disabled = true;
        submitBtn.textContent = 'Saving…';
        feedback.className = 'wl-feedback hidden';
        try {
          const res = await fetch('/api/v1/waitlist/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              email,
              platform: PLATFORM === 'ios' ? 'ios' : PLATFORM === 'android' ? 'android' : 'other',
              source: SOURCE,
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error(data.email?.[0] || data.detail || 'Could not save right now. Try again.');
          }
          form.classList.add('hidden');
          feedback.className = 'wl-feedback ok';
          feedback.textContent = data.already_on_list
            ? 'You’re already on the list. We’ll email you as soon as Halo is ready.'
            : 'You’re on the list! We’ll email you as soon as Halo is ready.';
        } catch (err) {
          feedback.className = 'wl-feedback err';
          feedback.textContent = err.message || 'Could not save right now. Try again.';
          submitBtn.disabled = false;
          submitBtn.textContent = 'Notify me';
        }
      });
    }
  </script>
</body>
</html>"""


def public_get_page(request):
    first_name = _sanitize_first_name(request.GET.get("from"))
    ref = _sanitize_ref(request.GET.get("ref"))
    platform = _detect_platform(request.META.get("HTTP_USER_AGENT", ""))
    apk_url = getattr(settings, "HALO_ANDROID_APK_URL", "")
    app_version = getattr(settings, "HALO_APP_VERSION", "1.2.0")
    is_play_store = "play.google.com" in apk_url.lower()
    has_android_link = bool(apk_url)

    capture(
        "get_halo_page_viewed",
        "web_visitor",
        {
            "platform": platform,
            "source": ref,
            "has_referrer": bool(first_name),
            "has_android_link": has_android_link,
        },
    )

    show_android_by_default = has_android_link and platform in ("android", "desktop")
    show_waitlist_by_default = (platform == "ios") or (not has_android_link)

    ref_class = "" if first_name else "hidden"
    ref_label = f"Shared by {first_name}" if first_name else ""

    android_btn = "Open Google Play" if is_play_store else "Download Halo for Android"
    android_meta = "Google Play · Free" if is_play_store else "Free beta · Direct APK"
    topbar_meta = "Available now" if is_play_store else f"Beta · {app_version}"
    wl_copy = (
        "We’ll email you as soon as iOS opens."
        if has_android_link
        else "Drop your email for early access."
    )

    og_title = f"Join {first_name} on halo." if first_name else "Get halo. — Calm everyday safety"
    page_title = "Get halo."
    primary_av = _avatar_data_url("prathmesh")

    page = (
        _GET_PAGE_TEMPLATE
        .replace("__OG_TITLE__", html.escape(og_title))
        .replace("__PAGE_TITLE__", html.escape(page_title))
        .replace("__TOPBAR_META__", html.escape(topbar_meta))
        .replace("__REF_CLASS__", ref_class)
        .replace("__REF_LABEL__", html.escape(ref_label))
        .replace("__ANDROID_CLASS__", "" if show_android_by_default else "hidden")
        .replace("__WAITLIST_CLASS__", "" if show_waitlist_by_default else "hidden")
        .replace("__SHOW_IOS_CLASS__", "" if (show_android_by_default and not show_waitlist_by_default) else "hidden")
        .replace("__SHOW_ANDROID_CLASS__", "" if has_android_link else "hidden")
        .replace("__APK_STEPS_CLASS__", "hidden" if is_play_store or not has_android_link else "")
        .replace("__ANDROID_BTN__", html.escape(android_btn))
        .replace("__ANDROID_META__", html.escape(android_meta))
        .replace("__APK_URL__", html.escape(apk_url or "#"))
        .replace("__WL_COPY__", html.escape(wl_copy))
        .replace("__AV_PRIMARY__", primary_av)
        .replace("__PLATFORM_JSON__", json.dumps(platform))
        .replace("__SOURCE_JSON__", json.dumps(ref))
    )

    resp = HttpResponse(page)
    resp["Cache-Control"] = "no-store"
    return resp
