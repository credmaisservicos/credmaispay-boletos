"""Builds a publishable copy of public/crediario-digital: the owner's HTML, CSS and CredMaisPay images only.

Removes every <script> (Banco Inter bundles, Crazy Egg, Gatsby loader), the Inter brand font (Citrina) and
CSS references to Inter images. Re-run after editing the working copy.
"""
import os, re, shutil
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public")
SRC, OUT = os.path.join(ROOT, "crediario-digital"), os.path.join(ROOT, "site-crediario")

html = open(os.path.join(SRC, "index.html"), encoding="utf8").read()
html = re.sub(r"<script\b[^>]*>.*?</script>", "", html, flags=re.S | re.I)
html = re.sub(r"<script\b[^>]*/>", "", html, flags=re.I)
html = re.sub(r"<noscript\b[^>]*>.*?</noscript>", "", html, flags=re.S | re.I)
assert "<script" not in html.lower()

css = open(os.path.join(SRC, "app.css"), encoding="utf8").read()
css = re.sub(r"@font-face\s*{[^}]*Citrina[^}]*}", "", css)
# CSS backgrounds that point to Inter images become empty (those classes are not used by this page).
css = re.sub(r"url\(([\"']?)assets/img/[^)\"']+\1\)", "none", css)
css = css.replace("Citrina", "Inter-removed")
css = re.sub(r"/\*[^*]*SOURCE:[^*]*\*/", "", css)

fonts = sorted(set(re.findall(r"assets/font/[^)\"']+", css)))
images = sorted(set(re.findall(r"assets/img/credmaispay-[A-Za-z0-9_.-]+", html)))
for leftover in re.findall(r"(?:src|href)=\"(assets/[^\"]+)\"", html):  # checked before the paths are rewritten
    assert leftover in images or leftover.startswith("assets/font/"), leftover

# Served at /crediario-digital (rewrite in next.config.ts): local files are addressed under /site-crediario/.
html = re.sub(r'(href|src)="(app\.css|assets/)', lambda m: m.group(1) + '="/site-crediario/' + m.group(2), html)
html = html.replace("url(&quot;assets/", "url(&quot;/site-crediario/assets/").replace("url(assets/", "url(/site-crediario/assets/")

html = html.replace("/crediario-digital/assets/", "/site-crediario/assets/")

if os.path.isdir(OUT):
    shutil.rmtree(OUT)
os.makedirs(OUT)
open(os.path.join(OUT, "index.html"), "w", encoding="utf8").write(html)
open(os.path.join(OUT, "app.css"), "w", encoding="utf8").write(css)
for rel in fonts + images:
    os.makedirs(os.path.dirname(os.path.join(OUT, rel)), exist_ok=True)
    shutil.copy2(os.path.join(SRC, rel), os.path.join(OUT, rel))
size = sum(os.path.getsize(os.path.join(d, f)) for d, _, fs in os.walk(OUT) for f in fs)
print(f"ok: {len(fonts)} fonts, {len(images)} images, {size / 1e6:.1f} MB")
