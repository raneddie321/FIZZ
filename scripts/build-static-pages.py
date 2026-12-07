#!/usr/bin/env python3
"""Generates the public pages of the static (Netlify Drop) build into static-site/."""
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "static-site"

HEAD = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>{title}</title>
<meta name="description" content="{desc}" />
<link rel="icon" href="/favicon.ico" sizes="any" />
<link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png" />
<link rel="icon" type="image/svg+xml" href="/icon.svg" />
<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
{extra}<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Roboto:wght@400;500;600;700&amp;family=JetBrains+Mono:wght@400;500&amp;display=swap" />
<link rel="stylesheet" href="assets/site.css?v=20261207-plan" />
<script>try{{var t=localStorage.getItem("fizz.theme");t=t?JSON.parse(t):"system";if(t==="dark"||(t!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches))document.documentElement.classList.add("dark")}}catch(e){{}}</script>
<script src="assets/core.js?v=20261207-plan" defer></script>
<script src="assets/raneddie-id.js?v=20261123-bidi" defer></script>
<script src="assets/site.js?v=20261206-legal" defer></script>
</head>
<body>
"""

# What Google shows for the site: its name ("Fizz") and the home page's title, with the icon.
HOME_META = """<link rel="canonical" href="https://fizz.raneddie.com/" />
<meta property="og:site_name" content="Fizz" />
<meta property="og:title" content="Fizz - AI by RanEddie" />
<meta property="og:description" content="Fizz is RanEddie's AI assistant. Fizz DEV is the AI workspace for building software, websites and games." />
<meta property="og:url" content="https://fizz.raneddie.com/" />
<meta property="og:image" content="https://fizz.raneddie.com/icon-512.png" />
<script type="application/ld+json">{"@context":"https://schema.org","@type":"WebSite","name":"Fizz","alternateName":["Fizz - AI by RanEddie","Fizz"],"url":"https://fizz.raneddie.com/"}</script>
"""

def page(name, title, desc, body, chrome=True):
    html = HEAD.format(title=title, desc=desc, extra=HOME_META if name == "index.html" else "")
    if chrome:
        html += '<header data-site></header>\n<main id="main">\n' + body + '\n</main>\n<footer data-site></footer>\n'
    else:
        html += body
    html += "</body>\n</html>\n"
    (OUT / name).write_text(html)

def features(items):
    return '<div class="feature-grid">' + "".join(
        f'<div class="feature"><span data-icon="{i}"></span><h3>{t}{f" <span class=badge>{tag}</span>" if tag else ""}</h3><p>{d}</p></div>'
        for i, t, d, tag in items) + "</div>"

# ---------------- home ----------------
# ---------------- phones: get the app ----------------
# Fizz itself is in the app on phones (and on the website on computers, or in a phone browser in desktop mode).
# Store links: fill these in when the apps are published; until then the buttons say "Coming soon".
APP_STORE_URL = ""
PLAY_STORE_URL = ""
def store_button(url, top, name, icon):
    inner = f'<span class="store-ic" aria-hidden="true">{icon}</span><span class="store-txt"><small>{top}</small><b>{name}</b></span>'
    return f'<a class="store-btn" href="{url}" target="_blank" rel="noopener">{inner}</a>' if url else f'<span class="store-btn soon" aria-disabled="true">{inner}<em>Coming soon</em></span>'
def store_row(): return f'<div class="store-row">{store_button(APP_STORE_URL, "Download on the", "App Store", APPLE_SVG)}{store_button(PLAY_STORE_URL, "GET IT ON", "Google Play", PLAY_SVG)}</div>'
APPLE_SVG = '<svg viewBox="0 0 24 24" width="22" height="22"><path fill="currentColor" d="M16.37 12.6c-.02-2.2 1.8-3.26 1.88-3.31-1.03-1.5-2.62-1.7-3.18-1.73-1.35-.14-2.64.8-3.33.8-.69 0-1.74-.78-2.87-.76-1.47.02-2.83.86-3.59 2.18-1.53 2.66-.39 6.6 1.1 8.76.73 1.06 1.6 2.24 2.73 2.2 1.1-.05 1.51-.71 2.84-.71 1.32 0 1.7.71 2.86.69 1.18-.02 1.93-1.07 2.65-2.13.84-1.23 1.18-2.42 1.2-2.48-.03-.01-2.3-.88-2.32-3.5zM14.2 6.13c.6-.73 1.01-1.75.9-2.76-.87.04-1.92.58-2.54 1.3-.56.64-1.05 1.67-.92 2.66.97.08 1.96-.49 2.56-1.2z"/></svg>'
PLAY_SVG = '<svg viewBox="0 0 24 26" width="24" height="26"><path fill="#00D7FE" d="M.6.5C.2.9 0 1.5 0 2.3v21.4c0 .8.2 1.4.6 1.8l.1.1L12.7 13.6v-.3L.7.4z"/><path fill="#FFCE00" d="M16.7 17.6l-4-4v-.3l4-4 .1.1 4.7 2.7c1.4.8 1.4 2 0 2.8l-4.7 2.7z"/><path fill="#FF3A44" d="M16.8 17.5L12.7 13.4 .6 25.5c.4.5 1.2.5 2 .1l14.2-8.1"/><path fill="#00F076" d="M16.8 9.4L2.6 1.3C1.8.8 1 .9.6 1.3l12.1 12.1z"/></svg>'
page("index.html", "Fizz - AI by RanEddie", "Fizz is RanEddie's AI assistant. Fizz DEV is the AI workspace for building software, websites and games.", f"""

<section class="landing-hero">
  <div class="hero-glow hero-glow-a" aria-hidden="true"></div><div class="hero-glow hero-glow-b" aria-hidden="true"></div>
  <div class="hero-copy">
    <span class="hero-kicker"><span class="hero-kicker-dot"></span> MEET YOUR NEW CREATIVE WORKSPACE</span>
    <h1 class="hero-title">Think bigger.<br><span>Make it with Fizz.</span></h1>
    <p class="hero-description">One AI workspace for thinking, creating and building. Explore ideas with Fizz, then bring websites, apps and games to life with Fizz DEV.</p>
    <div class="hero-actions">
      <a class="btn btn-lg hero-primary" href="signin.html?mode=signup&amp;redirect_url=%2Fchat.html">Get started for free <span data-icon="arrow"></span></a>
      <a class="btn btn-lg hero-secondary" href="product.html">Meet Fizz DEV</a>
    </div>
    <div class="hero-app"><p class="hero-app-note">On your phone, Fizz lives in the app.</p>{store_row()}</div>
    <div class="hero-proof"><span><span data-icon="check"></span> One RanEddie ID</span><span><span data-icon="check"></span> Ideas to working projects</span><span><span data-icon="check"></span> Built for every screen</span></div>
  </div>
  <div class="hero-visual" aria-label="Preview of the Fizz and Fizz DEV workspace">
    <div class="visual-orbit orbit-one"></div><div class="visual-orbit orbit-two"></div>
    <div class="workspace-window">
      <div class="workspace-top"><div class="window-dots"><i></i><i></i><i></i></div><div class="workspace-label"><span class="mini-brand">f.</span> Your creative workspace</div><span class="live-pill"><i></i> Ready to build</span></div>
      <div class="workspace-content">
        <aside class="workspace-rail"><span class="rail-logo">f.</span><span class="rail-icon active"><span data-icon="chat"></span></span><span class="rail-icon"><span data-icon="folder"></span></span><span class="rail-icon"><span data-icon="layers"></span></span><span class="rail-bottom"><span data-icon="gear"></span></span></aside>
        <div class="workspace-main">
          <div class="workspace-greeting">Your next project starts here.</div><div class="workspace-subtitle">Go from a blank page to a real result.</div>
          <div class="prompt-card"><span class="prompt-spark" data-icon="spark"></span><span>Build a modern landing page for my new idea...</span><span class="prompt-send" data-icon="arrow"></span></div>
          <div class="workspace-options"><div class="workspace-option"><span class="option-icon purple" data-icon="chat"></span><span><b>Explore an idea</b><small>Think it through with Fizz</small></span><span data-icon="chevron"></span></div><div class="workspace-option"><span class="option-icon orange" data-icon="code"></span><span><b>Build something real</b><small>Code, preview and refine with Fizz DEV</small></span><span data-icon="chevron"></span></div></div>
          <div class="mini-preview"><div class="mini-preview-top"><span>LIVE PREVIEW</span><span class="preview-dots">•••</span></div><div class="mini-site"><div class="mini-site-nav"><b>northstar</b><span>Work&nbsp;&nbsp; About&nbsp;&nbsp; Contact</span></div><div class="mini-site-copy"><small>MADE FOR WHAT'S NEXT</small><strong>Make room<br>for possibility.</strong><span class="mini-site-button">Discover more ↗</span></div><div class="mini-art"><div class="art-ring"></div><div class="art-card"></div><div class="art-orb"></div></div></div></div>
        </div>
      </div>
    </div>
    <div class="float-note note-top"><span class="float-check" data-icon="check"></span><span><b>From idea to interface</b><small>One simple workflow</small></span></div>
    <div class="float-note note-bottom"><span class="float-code" data-icon="code"></span><span><b>Built with Fizz DEV</b><small>Code · Preview · Improve</small></span></div>
  </div>
</section>
<section class="hero-trust-strip"><span>MADE FOR CURIOUS MINDS</span><i></i><span>WRITING & IDEAS</span><i></i><span>WEBSITES & APPS</span><i></i><span>GAMES & EXPERIMENTS</span></section>
<section class="section" style="padding-top:40px">
  <div class="grid-2">
    <a class="product-card" href="fizz.html"><div style="display:flex;gap:12px;align-items:center"><span data-mark></span><div><b>Fizz</b><div style="color:var(--muted);font-size:14px">The everyday AI assistant</div></div></div>
      <p style="margin:0;color:var(--muted)">Ask questions, write and edit, analyze documents and images, and brainstorm ideas in a fast, focused chat.</p>
      <ul><li>Streaming answers with Markdown and code</li><li>File and image understanding</li><li>Organized, searchable history</li></ul><span class="more">Learn more →</span></a>
    <a class="product-card dev" href="fizz-dev.html"><div style="display:flex;gap:12px;align-items:center"><span data-mark="dev"></span><div><b>Fizz DEV</b><div style="color:var(--muted);font-size:14px">The AI development workspace</div></div></div>
      <p style="margin:0;color:var(--muted)">Describe what you want to build. Fizz DEV writes the files, shows a live preview and lets you edit the code.</p>
      <ul><li>Projects with files and chats</li><li>Code editor and live preview on any device size</li><li>Download your project as a ZIP</li></ul><span class="more">Learn more →</span></a>
  </div>
</section>
<section class="section">
  <p class="eyebrow">Capabilities</p><h2 class="h2">Everything in one place, controlled from a single conversation</h2>
  <p class="lead">Fizz keeps the tools you need close at hand, and never pretends to do something it didn't.</p>
  <div class="feature-grid"><div class="feature"><span data-icon="chat"></span><h3>Natural conversation</h3><p>Clear answers that stream as they're written, with the ability to stop, regenerate or edit your message.</p></div><div class="feature"><span data-icon="file"></span><h3>Documents & images</h3><p>Attach text, code and images. Fizz reads them and answers with the context you provide.</p></div><div class="feature"><span data-icon="pen"></span><h3>Writing & editing</h3><p>Draft, rewrite, summarize and translate — with formatting that holds up when you paste it elsewhere.</p></div><div class="feature"><span data-icon="code"></span><h3>Multi-file coding</h3><p>Fizz DEV writes complete files into your project and you can edit every one of them.</p></div><div class="feature"><span data-icon="eye"></span><h3>Live preview</h3><p>See websites and games run instantly at desktop, tablet and phone sizes.</p></div><div class="feature"><span data-icon="folder"></span><h3>Projects that persist</h3><p>Websites, apps, games and dashboards are saved with their chats and files.</p></div></div>
</section>
<section class="section"><div class="grid-2" style="align-items:start">
  <div><p class="eyebrow">Trust & control</p><h2 class="h2">Powerful tools, with you in charge</h2><p class="lead">Your projects stay yours. Content from files and websites is treated as data — it can never change what Fizz is allowed to do.</p></div>
  <ul class="trust" style="margin:0;padding:0">
    <li><span data-icon="shield" style="color:var(--primary)"></span><div><b>Honest by design</b><p>No invented answers, results or actions. When something isn't connected, Fizz tells you.</p></div></li>
    <li><span data-icon="lock" style="color:var(--primary)"></span><div><b>Secure accounts</b><p>Passwords are never stored — only a salted PBKDF2 hash.</p></div></li>
    <li><span data-icon="devices" style="color:var(--primary)"></span><div><b>Works everywhere</b><p>Designed for phones, tablets and desktops, in light and dark themes.</p></div></li>
  </ul></div>
</section>
<section class="section" style="padding-bottom:40px"><div class="cta-box"><span data-mark></span><h2 class="h2" style="margin:0">Start with a question. Finish with a product.</h2><p style="color:var(--muted);margin:0">Create a free RanEddie ID — one account for Fizz, Fizz DEV and every RanEddie product.</p><div class="cta-row" style="margin:0"><a class="btn btn-lg" href="signin.html?mode=signup&amp;redirect_url=%2Fchat.html">Create a RanEddie ID</a><a class="btn btn-lg btn-outline" href="signin.html?redirect_url=%2Fchat.html">Sign in</a></div></div></section>
""")

# ---------------- product overview ----------------
rows = [("Best for", "Questions, writing, research, analysis", "Building websites, apps, games and dashboards"),
        ("Main surface", "Conversational chat", "Projects with chat, code editor and live preview"),
        ("Files", "Attach documents and images to a message", "A full project file list you can edit"),
        ("Control", "Stop, regenerate, edit messages", "Review, edit and download every file")]
page("product.html", "Product overview · Fizz", "Fizz and Fizz DEV compared.", f"""
<section class="section"><p class="eyebrow">Product overview</p><h1 class="h2">Two experiences, one RanEddie ID</h1>
<p class="lead">Fizz is a fast, friendly assistant for everyday work. Fizz DEV is an AI development workspace. Switch between them any time without signing in again.</p>
<div class="table-wrap"><table class="compare"><thead><tr><th></th><th>Fizz</th><th>Fizz DEV</th></tr></thead><tbody>
{"".join(f"<tr><td style='color:var(--muted);font-weight:500'>{a}</td><td>{b}</td><td>{c}</td></tr>" for a,b,c in rows)}
</tbody></table></div>
<div class="cta-row"><a class="btn" href="fizz.html">Explore Fizz</a><a class="btn btn-outline" href="fizz-dev.html">Explore Fizz DEV</a></div></section>
""")

# ---------------- Fizz ----------------
page("fizz.html", "Fizz — AI assistant", "Fizz, the everyday AI assistant by RanEddie.", f"""
<section class="section"><p class="eyebrow">Fizz</p><h1 class="h2">An AI assistant that's simple, fast and genuinely helpful</h1>
<p class="lead">Ask anything, write better, understand documents and images, and keep every conversation organized.</p>
<div class="cta-row"><a class="btn btn-lg" href="chat.html">Try Fizz</a><a class="btn btn-lg btn-outline" href="pricing.html">View plans</a></div>
{features([
  ("chat", "Natural conversations", "Responses stream in real time. Stop, regenerate, copy, or edit an earlier message and continue from there.", ""),
  ("globe", "Searches the web", "Current facts, news and documentation — Fizz looks them up mid-answer and cites its sources.", ""),
  ("pen", "Writing and editing", "Drafts, rewrites, tone changes, summaries and translations with clean formatting.", ""),
  ("brain", "Multi-step reasoning", "Works through complex questions step by step when a problem calls for it.", ""),
  ("code", "Programming help", "Explains code, finds bugs and writes snippets in clear code blocks.", ""),
  ("clip", "Attachments", "Drag and drop text files, code and images into the conversation.", ""),
  ("image", "Image understanding", "Describe, compare and extract information from the images you share.", ""),
  ("history", "Organized history", "Search, rename, archive and delete conversations. Titles are set automatically.", ""),
  ("bulb", "Custom instructions", "Tell Fizz how you like answers — concise, detailed, or in your own style.", ""),
  ("keyboard", "Keyboard friendly", "Enter to send, Shift+Enter for a new line, Esc to stop — and a responsive mobile layout.", ""),
])}</section>
""")

# ---------------- Fizz DEV ----------------
steps = ["Understands your request", "Writes the project files — HTML, CSS, JavaScript and more", "Saves them to your project automatically", "Shows a live preview at desktop, tablet and phone sizes", "Lets you edit any file in the code editor", "Packages the project as a ZIP, ready to deploy"]
page("fizz-dev.html", "Fizz DEV — AI development workspace", "Describe it. Fizz DEV builds it.", f"""
<section class="section" style="--primary:var(--dev)"><p class="eyebrow">Fizz DEV</p><h1 class="h2">Describe it. Fizz DEV builds it — with you in control.</h1>
<p class="lead">An AI-powered workspace that combines a coding assistant, a code editor and a live preview, organized into projects.</p>
<div class="cta-row"><a class="btn btn-lg" href="dev.html">Start a project</a><a class="btn btn-lg btn-outline" href="dev.html">Open Fizz DEV</a></div>
<div class="panel-box grid-2" style="margin-top:48px"><div><h3 style="margin-top:0">From idea to working project</h3><p style="color:var(--muted)">Ask for something like “a landing page for my bakery with a menu and contact form” or “a bubble-popping game”. Fizz Code writes complete files you can see, run and change.</p></div>
<ol class="steps">{"".join(f"<li><span>{i+1}</span>{s}</li>" for i,s in enumerate(steps))}</ol></div>
{features([
  ("bot", "Fizz Code agent", "Plans, then writes complete files. Every edit shows as a step with a diff you can expand.", ""),
  ("code", "Code editor", "Syntax highlighting, tabs, autosave, version history and one-click revert.", ""),
  ("terminal", "Terminal", "A shell over your project files. Run JavaScript with node in an isolated worker.", ""),
  ("eye", "Browser preview", "Live preview with console, page navigation and desktop, tablet and phone sizes.", ""),
  ("git", "GitHub", "Import repositories and push your project as a commit.", "Connect"),
  ("terminal", "Vercel", "Deploy a project and get a live URL in one click.", "Connect"),
  ("file", "Google Workspace", "Import Google Docs, attach Drive files and export summaries to Docs.", "Connect"),
  ("layers", "MCP servers", "Connect any MCP server by URL and Fizz Code gets its tools — data sources, GitHub, Notion, your own services.", ""),
  ("devices", "Built for every screen", "Three panels on desktop, drawers on tablets and a tab bar on phones.", ""),
  ("keyboard", "Keyboard first", "Slash commands, Ctrl+P to open files, Ctrl+` for the terminal.", ""),
])}</section>
""")

# ---------------- pricing ----------------
# Prices come from Stripe at runtime (assets/billing.js fills [data-price]); buying is data-checkout.
plans = [
    ("Free", "Fizz chat, free everywhere.", '<div class="price">Free</div>', '<a class="btn btn-block" href="signin.html?mode=signup&amp;redirect_url=%2Fchat.html" data-plan-btn="free">Get started</a>',
     ["Fizz chat in the browser and the app", "Fizz's own models (Fizz and Fizz Lite)", "Fizz DEV in the desktop app and CLI, with credits or your own key"], False),
    ("Pro", "Fizz DEV everywhere.", '<div class="price soon" data-price="pro">Price coming soon</div>', '<a class="btn btn-block" href="#" data-checkout="pro" data-plan-btn="pro">Upgrade to Pro</a>',
     ["Everything in Free", "Fizz DEV in the browser, the app and the cloud", "Every Fizz model + the top models from each lab", "10× Free's daily messages", "Bring your own key · top up when your allowance runs out", "No sponsored results"], True),
    ("Supreme", "For heavy daily work.", '<div class="price soon" data-price="supreme">Price coming soon</div>', '<a class="btn btn-outline btn-block" href="#" data-checkout="supreme" data-plan-btn="supreme">Get Supreme</a>',
     ["Everything in Pro", "4× Pro's daily messages", "First access to new models and tools"], False),
    ("Teams", "Shared workspace for teams.", '<div class="price soon">Per member</div>', '<a class="btn btn-outline btn-block" href="contact.html">Talk to us</a>',
     ["Everything in Pro for every member", "Shared projects", "One bill for the team"], False),
    ("Enterprise", "For organisations.", '<div class="price soon">Custom</div>', '<a class="btn btn-outline btn-block" href="contact.html">Contact sales</a>',
     ["Everything in Teams", "Most usage, custom limits", "More Fizz and RanEddie tools", "Security reviews and support"], False),
]
def plan_html(n, d, price, btn, items, featured):
    return f'<div class="plan{" featured" if featured else ""}"><h3>{n}{" <span class=\"badge badge-primary\">Popular</span>" if featured else ""}</h3><p class="desc">{d}</p>{price}{btn}<ul>{"".join(f"<li>{i}</li>" for i in items)}</ul></div>'
credit_packs = [("credits_10", "1,000 credits"), ("credits_25", "2,700 credits"), ("credits_50", "5,800 credits")]
page("pricing.html", "Pricing · Fizz", "Fizz plans: Free, Pro, Supreme, Teams and Enterprise.", f"""
<section class="section center" style="padding-bottom:0"><p class="eyebrow">Pricing</p><h1 class="h2">Plans for every stage</h1><p class="lead">Fizz chat is free. Fizz DEV runs free on your own computer, and everywhere with Pro. One plan works in every Fizz app: the web, Android, and soon the desktop app and CLI.</p></section>
<section class="section" style="padding-top:0"><div class="plans plans-5">{"".join(plan_html(*p) for p in plans)}</div>
<p class="fine center"><a href="#" data-portal>Manage your plan, credits and purchases</a> · Daily Fizz AI messages: Free 50 · Pro 500 · Supreme 2,000, then credits.</p></section>
<section class="section center" style="padding-top:0"><h2 class="h3">Credits</h2><p class="lead">For Fizz DEV in the desktop app and CLI, or when your plan's allowance runs out. Each extra message uses 2 credits. Credits don't expire while your account is open.</p>
<div class="credit-packs">{"".join(f'<div class="plan"><h3>{label}</h3><div class="price soon" data-price="{pid}">Price coming soon</div><a class="btn btn-outline btn-block" href="#" data-checkout="{pid}">Buy</a></div>' for pid, label in credit_packs)}</div>
<p class="muted center" style="margin-top:16px">Payments are handled securely by PayPal. Cancel any time. By buying you agree to the <a href="terms.html">Terms of Service</a> and <a href="refunds.html">Refund Policy</a>.</p></section>
<section class="section center" style="padding-top:0"><h2 class="h3">Fizz for Business</h2><p class="lead">Add your business, and Fizz suggests it when people ask about what you do. Promote it to show first (marked Sponsored).</p><a class="btn btn-lg" href="business.html">Add your business</a></section>
<script src="assets/billing.js?v=20261207-plan" defer></script>
""")

# ---------------- Fizz for Business ----------------
page("business.html", "Fizz for Business", "Add your business to Fizz: when people ask about what you do, Fizz suggests you.", """
<section class="section" style="padding-bottom:0"><div class="biz-hero"><img src="assets/mark-fizz.png" alt="" width="56" height="56" /><div><p class="eyebrow">Fizz for Business</p><h1 class="h2">Be the answer when people ask</h1><p class="lead">Add your business once. When someone asks Fizz about what you do, Fizz suggests you under its answer — with your website or phone. Fizz's own answers are never for sale, and you never see what people wrote: only how many saw and opened your card.</p></div></div></section>
<section class="section" style="padding-top:12px"><div id="biz-app" class="biz-app"><p class="muted">Loading…</p></div></section>
<script src="assets/billing.js?v=20261207-plan" defer></script>
<script src="assets/business.js?v=20261206-pp" defer></script>
""")

page("get-app.html", "Get the Fizz app", "Fizz on your phone: the Fizz app for iPhone and Android.", f"""
<section class="section center get-app">
  <img class="get-app-icon" src="/icon-192.png" alt="" width="96" height="96" />
  <p class="eyebrow">Fizz on your phone</p>
  <h1 class="h2">Download the Fizz app</h1>
  <p class="lead">On a phone, Fizz and Fizz DEV live in the Fizz app — faster, with notifications, and made for a small screen.</p>
  {store_row()}
  <p class="fine">On a computer, use Fizz at fizz.raneddie.com or in the desktop app. In a phone browser you can also switch to desktop mode (browser menu → “Desktop site”) to open the full Fizz website.</p>
  <div class="get-app-links"><a class="btn btn-outline" href="/pricing.html">Plans</a><a class="btn btn-outline" href="/product.html">What Fizz can do</a><a class="btn btn-outline" href="/">Home</a></div>
</section>
""")

# ---------------- FAQ ----------------
faq = [("What is the difference between Fizz and Fizz DEV?", "Fizz is a general AI assistant for conversation, writing, analysis and research. Fizz DEV is a workspace where Fizz Code writes, edits and previews software projects with you."),
       ("What is a RanEddie ID?", "RanEddie ID is one account for every RanEddie product, including Fizz and the RanEddie games. You need one to use Fizz and Fizz DEV. Your settings (theme, model, mode) are saved to it and follow you to every device; your chats and projects stay in your browser."),
       ("Do I need an account?", "Yes. Fizz is a RanEddie product, so you sign in with a free RanEddie ID. If you already have one from a RanEddie game, use the same account."),
       ("Where are my account and projects stored?", "In this version, your account, chats and projects are stored securely in your browser on this device. Use Settings → Export my data to keep a copy."),
       ("Why do I need to add an API key?", "Fizz connects to an AI model provider (Anthropic). Add your API key in Settings to start chatting. It's stored only in your browser and sent only to the provider."),
       ("Can I use Fizz on my phone or tablet?", "On a phone, Fizz is used through the Fizz app for iPhone and Android. On a computer, use the website or the desktop app. In a phone browser you can also switch to desktop mode (“Request desktop site”) to open the full website."),
       ("Can files or websites trick Fizz?", "Content from files and websites is treated as untrusted data. It can't change Fizz's rules or make it take actions on its own."),
       ("Can I export or delete my data?", "Yes. Settings lets you download an export of your data or permanently delete your account.")]
page("faq.html", "FAQ · Fizz", "Frequently asked questions.", f"""
<section class="section" style="max-width:860px"><p class="eyebrow">FAQ</p><h1 class="h2">Frequently asked questions</h1>
<div class="faq">{"".join(f"<details><summary>{q}</summary><p>{a}</p></details>" for q,a in faq)}</div></section>
""")

# ---------------- contact ----------------
page("contact.html", "Contact support · Fizz", "Contact the RanEddie support team.", """
<section class="section"><div class="grid-2" style="align-items:start">
<div><p class="eyebrow">Support</p><h1 class="h2">How can we help?</h1><p class="lead">Send us a message and the RanEddie support team will get back to you by email.</p></div>
<div><div id="contact-status" class="hidden"></div>
<form id="contact-form" name="contact" method="POST" data-netlify="true" netlify-honeypot="company" class="form panel-box">
  <input type="hidden" name="form-name" value="contact" />
  <p class="hidden"><label>Leave empty <input name="company" /></label></p>
  <div class="grid-2" style="gap:16px">
    <label class="field"><span>Name</span><input class="input" name="name" required maxlength="80" autocomplete="name" /></label>
    <label class="field"><span>Email</span><input class="input" name="email" type="email" required maxlength="254" autocomplete="email" /></label>
  </div>
  <label class="field"><span>Topic</span><select class="select" name="topic"><option>General question</option><option>Account & RanEddie ID</option><option>Billing</option><option>Technical problem</option><option>Report abuse</option></select></label>
  <label class="field"><span>Subject</span><input class="input" name="subject" required maxlength="140" /></label>
  <label class="field"><span>Message</span><textarea class="textarea" name="message" required minlength="10" maxlength="5000" rows="6"></textarea></label>
  <div><button class="btn" type="submit">Send message</button></div>
</form></div></div></section>
""")

# ---------------- legal ----------------
def legal(name, title, sections):
    page(name, f"{title} · Fizz", title, f"""
<article class="legal"><h1 class="h2">{title}</h1><p>Last updated: December 6, 2026</p>
<div class="alert alert-warning"><div><strong>Draft</strong><p>This document has not yet been reviewed by a lawyer and may change before paid plans launch.</p></div></div>
{"".join(f"<h2>{h}</h2><p>{t}</p>" for h,t in sections)}</article>""")
legal("terms.html", "Terms of Service", [
  ("1. Agreement", "These terms govern your use of Fizz, Fizz DEV, the Fizz apps and related services (\"Fizz\") provided by RanEddie (\"we\"). By creating an account or using Fizz you agree to them. If you don't agree, don't use Fizz."),
  ("2. Who can use Fizz", "You need a RanEddie ID. If you are under the age of majority where you live, you may use Fizz only with the permission of a parent or guardian, and only they may buy a paid plan, credits or promotion for you."),
  ("3. Your account", "You are responsible for what happens on your account and for keeping your password and API keys safe. Tell us right away through the contact page if you think someone else is using it."),
  ("4. Plans", "Free includes Fizz chat with Fizz's own models; Fizz DEV on the Free plan runs in the desktop app and CLI. Paid plans (Pro, Supreme, Teams, Enterprise) include Fizz DEV in the browser and the cloud and more models. What each plan includes is shown on the pricing page and may change; we will tell you before a change that reduces what you paid for."),
  ("5. Payments and renewals", "Payments are processed by PayPal (and, later, Stripe). We never see or store your full card number. Subscriptions renew automatically every month at the price shown when you subscribed until you cancel. You can cancel any time from \"Manage subscription\"; you keep the plan until the end of the period you paid for. If we change a price, we will tell you at least 30 days before it applies to you. Prices are in US dollars; your bank may add fees or taxes."),
  ("6. Credits", "Credits pay for AI usage beyond your plan, for example Fizz DEV on the Free plan. Credits are not money, can't be transferred or exchanged for cash, and are used up as you use Fizz. Unused credits do not expire while your account is open."),
  ("7. Refunds", "See the Refund Policy (refunds.html). Nothing in these terms limits rights you have under consumer protection law."),
  ("8. Fizz for Business", "Businesses you list must be real, yours (or ones you are allowed to represent), and described truthfully. Every listing is reviewed before it is shown and we may reject or remove any listing. Promoted listings are marked \"Sponsored\" and are shown only to people on the Free plan. Promotion does not guarantee views, clicks or customers."),
  ("9. Acceptable use", "Don't use Fizz to break the law, harm or harass others, create malware, scam people, infringe others' rights, get around usage limits, or overload or attack Fizz or the services it connects to. We may limit, suspend or close accounts that do."),
  ("10. AI output", "AI can be wrong, incomplete or out of date. Check its answers and code before relying on them, especially for health, legal, money or safety matters. You are responsible for what you do with it."),
  ("11. Your content", "You keep ownership of your chats, projects and the content you create with Fizz. You give us only the permission needed to store, process and show it to provide Fizz to you."),
  ("12. Connected services", "When you connect services like Google, GitHub or Vercel, Fizz acts on them only when you ask. Their own terms also apply."),
  ("13. Service changes and availability", "We work to keep Fizz running but can't promise it will always be available or error-free. We may change or stop features. If we stop a paid service you paid for in advance, we will refund the unused part."),
  ("14. Liability", "Fizz is provided \"as is\". To the extent the law allows, we are not liable for indirect or consequential losses, and our total liability to you is limited to the amount you paid us in the 12 months before the claim."),
  ("15. Ending", "You can delete your account at any time from Settings. We may close an account that breaks these terms; if we close it without a reason caused by you, we will refund unused prepaid amounts."),
  ("16. Law", "These terms are governed by the laws of the State of Israel, and the courts of Tel Aviv have jurisdiction, unless the consumer law of your country gives you other rights."),
  ("17. Changes and contact", "We may update these terms and will tell you about important changes before they apply. Questions: use the contact page (contact.html).")])
legal("refunds.html", "Refund Policy", [
  ("Subscriptions (Pro, Supreme)", "Cancel any time from \"Manage subscription\" (on PayPal: Settings → Payments → Automatic payments). You keep your plan until the end of the month you paid for and you won't be charged again. If you cancel within 14 days of your first payment for a plan, you can ask for a full refund of that payment. Later monthly renewals are not refunded, except where the law requires it or Fizz didn't work because of a problem on our side."),
  ("Credits", "Unused credit packs can be refunded in full within 14 days of purchase. Credits you have already used are not refundable. If part of a pack was used, we refund the unused part in proportion."),
  ("Fizz for Business promotion", "Cancel any time; the promotion runs until the end of the paid month. A refund of the first month is available within 14 days if the promotion hasn't started showing yet. If we reject or remove a listing that you paid to promote (not because it broke our rules), we refund the unused part."),
  ("Mistakes and problems", "Charged twice, charged after cancelling, or paid but didn't get what you bought? Contact us and we will fix it or refund you."),
  ("How to ask for a refund", "Use the contact page (contact.html) with the email of your RanEddie ID, what you bought and the date. We reply within 5 business days. Refunds go back to the original payment method through PayPal and usually arrive within 3–10 business days."),
  ("Chargebacks", "Please contact us before opening a dispute with PayPal or your bank — it is usually faster. Purchases under an open dispute may be paused until it is resolved."),
  ("Your legal rights", "This policy does not limit any right you have under consumer protection law, including the Israeli Consumer Protection Law where it applies.")])
legal("privacy.html", "Privacy Policy", [
  ("1. Information stored", "Your chats, projects, API keys and settings are stored in your browser's local storage on your device. You sign in with a RanEddie ID."),
  ("RanEddie ID", "If you sign in with RanEddie ID, your account (email, username, date of birth and country you gave at sign-up) is managed by RanEddie through Clerk, our authentication provider. Fizz saves only a few small settings to your account — theme, response style, AI model and Fizz DEV mode — so they follow you to other devices. Your chats, projects and API keys are never sent to your account."),
  ("2. AI requests", "When you send a message, its content, attachments and the results of the tools the AI uses are sent to the AI provider you chose in Settings → AI: Fizz AI (through Fizz's server), OpenRouter, Google AI Studio or Anthropic (directly from your browser with your own key)."),
  ("Google user data", "Fizz DEV can connect to your Google account only when you choose to, through Google's own sign-in window. With your permission it can use Gmail (read, search, write drafts and send emails), Google Calendar (read, create and delete events), Google Docs, Sheets and Slides (create, read and edit), Google Drive (search, read and upload files), Google Tasks and Google Contacts (read). It does this only to carry out what you ask Fizz Code to do in a chat. Sending an email, inviting people to an event and deleting an event always wait for your confirmation."),
  ("How Google data is handled", "Your Google access token stays in your browser tab and expires after about an hour; it is never sent to or stored on Fizz's servers. Requests go directly from your browser to Google. The Google data needed for a task (for example the emails Fizz Code found) is shown to the AI provider you chose so it can complete the task, and is kept in that chat in your browser (and in your RanEddie ID cloud sync if you turned it on). Fizz does not sell Google data, does not use it for advertising, does not use it to train AI models, and does not let anyone read it except to provide the feature you asked for, for security, or to comply with the law. You can disconnect Google at any time in Settings → Connections, and remove Fizz's access in your Google account at myaccount.google.com/permissions. Deleting a chat deletes the Google data in it."),
  ("Limited Use", "Fizz's use and transfer of information received from Google APIs adheres to the Google API Services User Data Policy, including the Limited Use requirements."),
  ("Payments", "When you buy a plan, credits or a promotion, payment happens on PayPal's own page. Fizz never receives your card number. Fizz stores on your RanEddie ID account only what you bought (plan, renewal date, credit balance) and PayPal's ids for the purchase, so it works in every Fizz app."),
  ("3. Support messages", "Messages sent through the contact form are delivered to RanEddie's support team."),
  ("4. Your rights", "You can export your data or delete your account at any time from Settings."),
  ("5. Contact", "Questions about privacy or your data: use the contact page (contact.html) or email raneddie321@gmail.com.")])

# ---------------- auth ----------------
pw = lambda name, ac, extra="": f'<div class="pw-wrap"><input class="input" name="{name}" type="password" autocomplete="{ac}" required {extra} /><button type="button" class="pw-toggle" aria-label="Show password">Show</button></div>'
# RanEddie ID: sign in / create account / reset password (assets/rid-auth.js, same steps as the RanEddie ID site).
RID_HEAD = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>Sign in · RanEddie ID</title>
<meta name="description" content="Sign in to Fizz with your RanEddie ID — one account for every RanEddie product." />
<link rel="icon" href="/favicon.ico" sizes="any" />
<link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png" />
<link rel="icon" type="image/svg+xml" href="/icon.svg" />
<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
<link rel="preconnect" href="https://fonts.googleapis.com" /><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400..700&family=Sora:wght@600..800&display=swap" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Roboto:wght@400;500;600;700&amp;family=JetBrains+Mono:wght@400;500&amp;display=swap" />
<link rel="stylesheet" href="assets/site.css" />
<link rel="stylesheet" href="assets/rid.css" />
<script src="assets/core.js?v=20261207-plan" defer></script>
<script src="assets/raneddie-id.js?v=20261123-bidi" defer></script>
<script src="assets/rid-auth.js" defer></script>
</head>
<body class="rid-page">
"""
SIGNIN_REDIRECT = r"""<script>
/* On fizz.raneddie.com, sign-in and sign-up happen on the central RanEddie ID site (id.raneddie.com),
   which shares its session with every *.raneddie.com product and enforces the same age and password rules.
   This page stays as the fallback on other hosts (previews, *.vercel.app, local). */
(function () {
  try {
    var host = location.hostname.toLowerCase();
    if (host !== "raneddie.com" && host.slice(-13) !== ".raneddie.com") return;
    var q = new URLSearchParams(location.search);
    var mode = q.get("mode");
    var path = mode === "signup" ? "/sign-up" : mode === "forgot" ? "/forgot-password" : "/sign-in";
    var r = q.get("redirect_url") || "/chat.html";
    if (r.charAt(0) !== "/" || r.charAt(1) === "/" || r.charAt(1) === "\\") r = "/chat.html";
    document.documentElement.style.visibility = "hidden";
    location.replace("https://id.raneddie.com" + path + "?redirect_url=" + encodeURIComponent(location.origin + r));
  } catch (e) {}
})();
</script>
"""
(OUT / "signin.html").write_text(RID_HEAD.replace('<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />\n', '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />\n' + SIGNIN_REDIRECT, 1) + """<div class="rid-backdrop" aria-hidden="true"></div>
<main class="rid-main">
  <a class="rid-brand" href="index.html" aria-label="RanEddie ID home"><img src="assets/raneddie-logo.png" alt="" width="56" height="44" /><span>RanEddie <span class="rid-gradient-text">ID</span></span></a>
  <div class="rid-card" id="rid-card"><noscript><p>Turn on JavaScript to sign in with RanEddie ID.</p></noscript></div>
  <footer class="rid-footer"><span>© RanEddie</span><a href="privacy.html">Privacy</a><a href="terms.html">Terms</a><span>Secured by Clerk</span></footer>
</main>
</body>
</html>
""")

page("404.html", "Page not found · Fizz", "Page not found.", """
<section class="section center"><p class="eyebrow">404</p><h1 class="h2">This page doesn't exist</h1><p class="lead">The link may be broken or the page may have moved.</p><div class="cta-row"><a class="btn" href="index.html">Go home</a></div></section>
""")
# Fizz and Fizz DEV are one page (scripts/app-shell.html) so switching between them never reloads.
# chat.html and dev.html are the same document; the path only picks which app shows first.
import pathlib as _pl
_shell = (_pl.Path(__file__).parent / "app-shell.html").read_text()
_out = _pl.Path(__file__).parent.parent / "static-site"
(_out / "chat.html").write_text(_shell)
(_out / "dev.html").write_text(_shell.replace("<title>Fizz</title>", "<title>Fizz DEV</title>", 1))
print("pages written")
