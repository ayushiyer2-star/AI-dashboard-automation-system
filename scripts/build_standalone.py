"""Build Dashboard_Automation.html: the whole frontend in one file, with Claude called from the browser.

    python scripts/build_standalone.py

Inlines every stylesheet and script from frontend/, adds standalone/claude-browser.js (the browser-side
port of backend/app/ai), and swaps the server-only wording. Chart.js, SheetJS, PptxGenJS and the fonts
still load from their CDNs. No API key is ever written into the output: each viewer enters their own.
"""

from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FRONT = ROOT / "frontend"
OUT = ROOT / "Dashboard_Automation.html"

SETTINGS_OLD = re.compile(
    r'<label class="fld"><span>API endpoint</span>.*?</p>\s*(?=<div id="aiStatusBox")', re.S)
SETTINGS_NEW = """<label class="fld"><span>Anthropic API key</span>
            <input class="inp" id="apiKeyInput" type="password" autocomplete="off" spellcheck="false" placeholder="sk-ant-…"
              onkeydown="if(event.key==='Enter')saveApiKey()"></label>
          <label style="display:flex;gap:8px;align-items:center;font-size:12.5px;color:var(--muted);margin:-2px 0 10px">
            <input type="checkbox" id="apiKeyRemember"> Remember the key on this device</label>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
            <button class="btn primary" onclick="saveApiKey()">Save key</button>
            <button class="btn" onclick="forgetApiKey()">Forget key</button></div>
          <p style="color:var(--muted);font-size:12px;margin:2px 0 12px;line-height:1.5">This file calls the Claude API directly from your browser.
            The key stays in this browser only (for this session, or on this device if you tick the box) and is sent only to
            <code>api.anthropic.com</code>. Claude sees your dataset's profile and the results of the queries it runs, not the whole table.
            Create a key in the Claude Console (console.anthropic.com → API keys). Use the file on your own computer, and never type a key into it on a shared one.</p>
          """

# (file, old, new): wording that only fits the server version
TEXT_SWAPS = [
    ("assets/js/main.js", "toast('Backend offline — working in browser-only mode')",
     "toast(CLAUDE_BROWSER.hasKey()?'Claude API connected — answers come straight from Claude':'Add your Anthropic API key in Settings to turn on Claude answers')"),
    ("assets/js/features/wizard.js", "['Stored cleaned table in PostgreSQL','nexus.dataset_001 · indexed']",
     "['Stored cleaned table in this browser','single-file build · the server version uses PostgreSQL']"),
    ("assets/js/features/wizard.js", " · stored in PostgreSQL · ", " · stored in this browser · "),
]
HTML_SWAPS = [
    ('then stored it in PostgreSQL table <code class="k" id="storedTable">nexus.dataset_001</code>.',
     'then stored it in this browser.<code class="k" id="storedTable" hidden>nexus.dataset_001</code>'),
]


def safe_inline(js: str) -> str:
    return js.replace("</script", "<\\/script").replace("<!--", "<\\!--")


def main() -> None:
    html = (FRONT / "index.html").read_text(encoding="utf-8")
    html, n = SETTINGS_OLD.subn(SETTINGS_NEW, html)
    assert n == 1, "settings block not found"
    html = re.sub(r"<title>.*?</title>", "<title>Dashboard Automation · Claude</title>", html, count=1)
    for old, new in HTML_SWAPS:
        assert old in html, old
        html = html.replace(old, new)

    def css(m: re.Match) -> str:
        return "<style>\n" + (FRONT / m.group(1)).read_text(encoding="utf-8") + "\n</style>"

    html = re.sub(r'<link rel="stylesheet" href="(assets/css/[^"]+)">', css, html)

    def js(m: re.Match) -> str:
        rel = m.group(1)
        code = (FRONT / rel).read_text(encoding="utf-8")
        for f, old, new in TEXT_SWAPS:
            if f == rel:
                assert old in code, (f, old)
                code = code.replace(old, new)
        out = f"<script>/* {rel} */\n{safe_inline(code)}\n</script>"
        if rel == "assets/js/ai/ai-layer.js":
            browser = (ROOT / "standalone" / "claude-browser.js").read_text(encoding="utf-8")
            out += f"\n<script>/* standalone/claude-browser.js */\n{safe_inline(browser)}\n</script>"
        return out

    html = re.sub(r'<script src="(assets/js/[^"]+)"></script>', js, html)
    assert 'src="assets/' not in html and 'href="assets/' not in html, "unresolved local asset"
    assert "sk-ant-api" not in html, "an API key must never be bundled"
    OUT.write_text(html, encoding="utf-8")
    print(f"wrote {OUT.relative_to(ROOT)} ({OUT.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
