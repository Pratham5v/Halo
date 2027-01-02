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
  <meta name="theme-color" content="#EEE5FA" />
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
      --ink-soft: #5A4560;
      --muted: #705D73;
      --line: #E7DCE8;
      --violet: #4720EA;
      --violet-soft: #EFE8FC;
      --violet-border: #D9CCF2;
      --safe: #167262;
      --safe-soft: #E9F6EF;
      --safe-border: #C3E4D4;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      min-height: 100svh;
      background: linear-gradient(180deg, #EEE5FA 0%, #F7F2FB 34%, var(--paper) 72%);
      color: var(--ink);
      font-family: 'DM Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    .shell {
      width: 100%;
      max-width: 520px;
      min-height: 100svh;
      margin: 0 auto;
      padding: 22px 20px 32px;
      display: flex;
      flex-direction: column;
      gap: 20px;
    }
    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .brand {
      font-family: 'Playfair Display', Georgia, serif;
      font-weight: 800;
      font-size: 30px;
      letter-spacing: -0.048em;
      line-height: 1;
      color: var(--ink);
      text-decoration: none;
    }
    .brand span { color: var(--violet); }
    .ver-pill {
      font-size: 12px;
      font-weight: 600;
      color: var(--muted);
      background: rgba(255, 252, 250, 0.85);
      border: 1px solid var(--line);
      padding: 5px 11px;
      border-radius: 999px;
    }

    .hero { display: flex; flex-direction: column; gap: 12px; padding-top: 6px; }
    .ref-pill {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      align-self: flex-start;
      padding: 6px 12px;
      border-radius: 999px;
      background: var(--violet-soft);
      border: 1px solid var(--violet-border);
      color: #4320BD;
      font-size: 12.5px;
      font-weight: 700;
    }
    .ref-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--violet); }
    h1 {
      font-family: 'Playfair Display', Georgia, serif;
      font-weight: 700;
      font-size: clamp(34px, 9.5vw, 44px);
      line-height: 1.05;
      letter-spacing: -0.034em;
      margin: 0;
      text-wrap: balance;
    }
    .lead {
      margin: 0;
      font-size: 15px;
      line-height: 1.56;
      color: var(--ink-soft);
    }

    .card {
      background: var(--card);
      border: 1px solid var(--line);
      border-radius: 24px;
      padding: 20px;
      box-shadow: 0 16px 38px -24px rgba(48, 19, 51, 0.16);
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .card-kicker {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.09em;
      text-transform: uppercase;
      color: var(--muted);
      margin: 0;
    }
    .card-title {
      font-size: 18px;
      font-weight: 700;
      margin: 0;
      line-height: 1.25;
      color: var(--ink);
    }
    .card-copy {
      margin: 0;
      font-size: 13.5px;
      line-height: 1.5;
      color: var(--muted);
    }

    .primary-btn {
      appearance: none;
      text-decoration: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 9px;
      width: 100%;
      min-height: 52px;
      padding: 0 18px;
      border-radius: 15px;
      border: none;
      background: var(--violet);
      color: #FFFFFF;
      font-family: inherit;
      font-size: 15.5px;
      font-weight: 700;
      cursor: pointer;
      box-shadow: 0 10px 24px -10px rgba(71, 32, 234, 0.52);
      transition: transform 0.12s ease, opacity 0.15s ease;
    }
    .primary-btn:active { transform: scale(0.985); }
    .primary-btn:disabled { opacity: 0.65; cursor: default; }

    .steps {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding-top: 4px;
      border-top: 1px solid #F2EAF6;
    }
    .step {
      display: flex;
      align-items: flex-start;
      gap: 9px;
      font-size: 13px;
      line-height: 1.45;
      color: var(--ink-soft);
    }
    .step-num {
      width: 20px;
      height: 20px;
      border-radius: 50%;
      background: var(--violet-soft);
      color: var(--violet);
      font-size: 11px;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      margin-top: 1px;
    }

    .waitlist-form {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .input {
      width: 100%;
      min-height: 48px;
      padding: 0 14px;
      border-radius: 13px;
      border: 1.5px solid var(--line);
      background: #FFFFFF;
      color: var(--ink);
      font-family: inherit;
      font-size: 15px;
      outline: none;
      transition: border-color 0.15s ease;
    }
    .input:focus { border-color: var(--violet); }
    .feedback {
      font-size: 13px;
      line-height: 1.45;
      padding: 11px 13px;
      border-radius: 13px;
      margin: 0;
    }
    .feedback.ok { background: var(--safe-soft); border: 1px solid var(--safe-border); color: var(--safe); font-weight: 600; }
    .feedback.err { background: #FCEEEB; border: 1px solid #F0C4BC; color: #AE301D; font-weight: 600; }

    .secondary-toggle {
      appearance: none;
      background: none;
      border: none;
      padding: 4px 0;
      color: var(--violet);
      font-family: inherit;
      font-size: 13.5px;
      font-weight: 600;
      cursor: pointer;
      align-self: flex-start;
    }

    .pillars {
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding: 4px 2px;
    }
    .pillar {
      display: flex;
      align-items: flex-start;
      gap: 12px;
    }
    .pillar-ico {
      width: 34px;
      height: 34px;
      border-radius: 11px;
      background: #FFFFFF;
      border: 1px solid var(--line);
      color: var(--violet);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .pillar strong { display: block; font-size: 14px; color: var(--ink); line-height: 1.3; }
    .pillar span { display: block; font-size: 13px; color: var(--muted); line-height: 1.45; margin-top: 2px; }

    .footer {
      margin-top: auto;
      padding-top: 14px;
      border-top: 1px solid var(--line);
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      font-size: 12px;
      color: var(--muted);
    }
    .hidden { display: none !important; }
  </style>
</head>
<body>
  <main class="shell">
    <header class="topbar">
      <span class="brand">halo<span>.</span></span>
      <span class="ver-pill">v__APP_VERSION__ Beta</span>
    </header>

    <section class="hero">
      <div id="ref-pill" class="ref-pill __REF_CLASS__">
        <span class="ref-dot" aria-hidden="true"></span>
        <span>__REF_LABEL__</span>
      </div>
      <h1>Calm safety for everyday commutes.</h1>
      <p class="lead">Share routine ETAs, live trips, and arrival confirmations with your people — without constant “reached?” texts. SOS stays one tap away.</p>
    </section>

    <!-- Android Download Card (shown on Android & Desktop when APK URL is configured) -->
    <section id="android-card" class="card __ANDROID_CLASS__">
      <p class="card-kicker">Android</p>
      <h2 class="card-title">__ANDROID_TITLE__</h2>
      <p class="card-copy">__ANDROID_COPY__</p>
      <a id="download-btn" class="primary-btn" href="__APK_URL__" rel="noopener noreferrer">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m0 0-4-4m4 4 4-4M5 17v2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2"/></svg>
        <span>__ANDROID_BTN__</span>
      </a>
      <div class="steps __APK_STEPS_CLASS__">
        <div class="step"><span class="step-num">1</span><span>Tap download to save the Halo Android installer (.apk).</span></div>
        <div class="step"><span class="step-num">2</span><span>Open the file and allow installation from your browser to get started.</span></div>
      </div>
      <button id="show-ios-btn" class="secondary-toggle __SHOW_IOS_CLASS__" type="button">On iPhone? Join the iOS waitlist →</button>
    </section>

    <!-- Waitlist Card (primary on iOS or when APK URL isn't set yet; expandable from Android/Desktop) -->
    <section id="waitlist-card" class="card __WAITLIST_CLASS__">
      <p class="card-kicker" id="wl-kicker">__WL_KICKER__</p>
      <h2 class="card-title" id="wl-title">__WL_TITLE__</h2>
      <p class="card-copy" id="wl-copy">__WL_COPY__</p>
      <form id="waitlist-form" class="waitlist-form" novalidate>
        <input id="wl-email" class="input" type="email" inputmode="email" autocomplete="email" placeholder="you@example.com" required />
        <button id="wl-submit" class="primary-btn" type="submit">Notify me when ready</button>
      </form>
      <p id="wl-feedback" class="feedback hidden"></p>
      <button id="show-android-btn" class="secondary-toggle __SHOW_ANDROID_CLASS__" type="button">Have an Android phone? Download Beta APK →</button>
    </section>

    <section class="pillars" aria-label="What Halo does">
      <div class="pillar">
        <div class="pillar-ico" aria-hidden="true">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2"/></svg>
        </div>
        <div>
          <strong>Automatic ETA &amp; arrival updates</strong>
          <span>Pick a routine trip, set a grace buffer, and let Halo handle the check-ins.</span>
        </div>
      </div>
      <div class="pillar">
        <div class="pillar-ico" aria-hidden="true">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/></svg>
        </div>
        <div>
          <strong>Privacy-first location sharing</strong>
          <span>Opt-in per trip, with expiring web links and automatic wipe the moment you arrive.</span>
        </div>
      </div>
      <div class="pillar">
        <div class="pillar-ico" aria-hidden="true">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/></svg>
        </div>
        <div>
          <strong>One-tap SOS &amp; offline SMS fallback</strong>
          <span>Alert your emergency contacts with your location, even when mobile data drops.</span>
        </div>
      </div>
    </section>

    <footer class="footer">
      <span>Built for everyday peace of mind.</span>
      <span>halo.</span>
    </footer>
  </main>

  <script>
    const PLATFORM = __PLATFORM_JSON__;
    const SOURCE = __SOURCE_JSON__;
    const androidCard = document.getElementById('android-card');
    const waitlistCard = document.getElementById('waitlist-card');
    const showIosBtn = document.getElementById('show-ios-btn');
    const showAndroidBtn = document.getElementById('show-android-btn');
    const form = document.getElementById('waitlist-form');
    const emailInput = document.getElementById('wl-email');
    const submitBtn = document.getElementById('wl-submit');
    const feedback = document.getElementById('wl-feedback');

    if (showIosBtn) {
      showIosBtn.addEventListener('click', () => {
        waitlistCard.classList.remove('hidden');
        emailInput.focus();
      });
    }
    if (showAndroidBtn) {
      showAndroidBtn.addEventListener('click', () => {
        androidCard.classList.remove('hidden');
      });
    }

    if (form) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = emailInput.value.trim();
        if (!email || !email.includes('@')) {
          feedback.className = 'feedback err';
          feedback.textContent = 'Enter a valid email address.';
          return;
        }
        submitBtn.disabled = true;
        submitBtn.textContent = 'Saving…';
        feedback.className = 'feedback hidden';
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
          feedback.className = 'feedback ok';
          feedback.textContent = data.already_on_list
            ? 'You’re already on the list — we’ll email you as soon as Halo is ready.'
            : 'You’re on the list! We’ll email you as soon as Halo is ready.';
        } catch (err) {
          feedback.className = 'feedback err';
          feedback.textContent = err.message || 'Could not save right now. Try again.';
          submitBtn.disabled = false;
          submitBtn.textContent = 'Notify me when ready';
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

    ref_class = "" if first_name else "hidden"
    ref_label = html.escape(f"{first_name} uses Halo for safe commutes") if first_name else ""

    show_android_by_default = has_android_link and platform in ("android", "desktop")
    show_waitlist_by_default = (platform == "ios") or (not has_android_link)

    android_class = "" if show_android_by_default else "hidden"
    waitlist_class = "" if show_waitlist_by_default else "hidden"
    show_ios_class = "" if (show_android_by_default and not show_waitlist_by_default) else "hidden"
    show_android_class = "" if (has_android_link and not show_android_by_default) else "hidden"
    apk_steps_class = "hidden" if is_play_store else ""

    android_title = "Get Halo on Google Play" if is_play_store else "Download Halo for Android"
    android_copy = (
        "Install Halo directly from Google Play to share routine commutes and stay connected."
        if is_play_store
        else "Direct Android Beta installer — takes under 30 seconds to install."
    )
    android_btn = "Open Google Play" if is_play_store else f"Download Halo APK (v{app_version})"

    if platform == "ios":
        wl_kicker = "iPhone · Coming soon"
        wl_title = "Join the iOS waitlist"
        wl_copy = "Halo is live on Android Beta today. Drop your email and we’ll invite you the moment iOS opens."
    elif not has_android_link:
        wl_kicker = "Early access"
        wl_title = "Join Halo Beta"
        wl_copy = "Drop your email and we’ll send you the direct Halo Beta invite link."
    else:
        wl_kicker = "iPhone · Coming soon"
        wl_title = "Join the iOS waitlist"
        wl_copy = "Using an iPhone? Drop your email and we’ll let you know as soon as Halo launches on iOS."

    og_title = f"Join {first_name} on halo." if first_name else "Get halo. — Calm everyday safety"
    page_title = "Get halo."

    page = (
        _GET_PAGE_TEMPLATE
        .replace("__OG_TITLE__", html.escape(og_title))
        .replace("__PAGE_TITLE__", html.escape(page_title))
        .replace("__APP_VERSION__", html.escape(app_version))
        .replace("__REF_CLASS__", ref_class)
        .replace("__REF_LABEL__", ref_label)
        .replace("__ANDROID_CLASS__", android_class)
        .replace("__WAITLIST_CLASS__", waitlist_class)
        .replace("__SHOW_IOS_CLASS__", show_ios_class)
        .replace("__SHOW_ANDROID_CLASS__", show_android_class)
        .replace("__APK_STEPS_CLASS__", apk_steps_class)
        .replace("__ANDROID_TITLE__", html.escape(android_title))
        .replace("__ANDROID_COPY__", html.escape(android_copy))
        .replace("__ANDROID_BTN__", html.escape(android_btn))
        .replace("__APK_URL__", html.escape(apk_url or "#"))
        .replace("__WL_KICKER__", html.escape(wl_kicker))
        .replace("__WL_TITLE__", html.escape(wl_title))
        .replace("__WL_COPY__", html.escape(wl_copy))
        .replace("__PLATFORM_JSON__", json.dumps(platform))
        .replace("__SOURCE_JSON__", json.dumps(ref))
    )

    resp = HttpResponse(page)
    resp["Cache-Control"] = "no-store"
    return resp
