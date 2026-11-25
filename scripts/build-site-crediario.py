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

# "Cadastre sua loja": the store's own registration (public form at /cadastro-loja, approved by an operator admin).
header_cta = '<a href="/entrar" title="Acessar plataforma CredMaisPay" class="sc-jePOid kIiQtb cmp-header-cta">Acessar plataforma</a>'
assert header_cta in html, "botão Acessar plataforma do cabeçalho não encontrado"
html = html.replace(header_cta, '<a href="/cadastro-loja" class="sc-jePOid kIiQtb cmp-header-cta cmp-signup-cta">Cadastre sua loja</a>' + header_cta, 1)
html = html.replace('<a href="/entrar">Acessar plataforma</a>', '<a href="/cadastro-loja">Cadastre sua loja</a><a href="/entrar">Acessar plataforma</a>', 1)
html = html.replace("</head>", "<style>.cmp-header .cmp-header-cta.cmp-signup-cta{background-color:#ff7a00!important;margin-right:8px!important}.cmp-header .cmp-header-cta.cmp-signup-cta:hover{background-color:#e86d00!important}</style></head>", 1)

# Keep a single customer entry on all screen sizes.
hero_old = "<a class=\"sc-aXZVg fBzvbK d-none d-md-block text-center text-white\" href=\"#section-como-funciona-a-entrada\" style=\"padding-top: 12px;\">Ver como funciona</a><a class=\"sc-aXZVg fBzvbK d-block d-md-none text-center text-white\" href=\"#section-como-funciona-a-entrada\" style=\"padding-top: 12px;\">Ver como funciona</a>"
hero_new = "<a class=\"sc-aXZVg fBzvbK d-block text-center text-white\" href=\"/lojas\" style=\"padding-top: 12px;\">Encontrar loja parceira</a><a class=\"d-block mt-3 text-center\" href=\"/cliente\">Já sou cliente</a>"
html = html.replace(hero_old, hero_new, 1)
html = html.replace(header_cta, header_cta.replace("Acessar plataforma", "Entrar no painel"), 1)

# FAQ: the answers only existed in the removed bundles. Our own answers, plus a small script that opens/closes
# each question and filters them by the search box.
FAQ = {
    "preciso-de-cartao-de-credito": "Não. O crediário CredMaisPay não usa cartão de crédito nem o limite dele. A compra é feita em uma loja parceira e a proposta passa por análise antes da contratação.",
    "como-pagar-as-parcelas": "A entrada é paga por Pix para a CredMaisPay. As parcelas podem ser pagas por Pix ou boleto, pelo app CredMaisPay ou pelo link que chega nos lembretes antes do vencimento.",
    "como-acompanhar-o-crediario": "Pela Área do cliente CredMaisPay: entre com seu CPF e o código que você recebe para ver parcelas, vencimentos, pagar por Pix e baixar o contrato e os recibos.",
}
for anchor, answer in FAQ.items():
    pattern = re.compile(r'(id="' + re.escape(anchor) + r'"><div class="[^"]*"><div class="header">.*?</div></div></div>)', re.S)
    html, count = pattern.subn(lambda m: m.group(1) + f'<p class="cmp-faq-answer" hidden>{answer}</p>', html, count=1)
    if not count:
        print(f"aviso: pergunta '{anchor}' não encontrada; confira o id no index.html")
FAQ_SCRIPT = """<style>.cmp-faq-answer{margin:12px 0 0;color:#4b4f54;font-size:14px;line-height:1.6}[data-faq-open] .header svg{transform:rotate(180deg)}[id] > div > .header{cursor:pointer}</style>
<script>(function(){var items=[].slice.call(document.querySelectorAll('.cmp-faq-answer'));items.forEach(function(answer){var item=answer.parentElement,header=item.querySelector('.header');if(!header)return;header.setAttribute('role','button');header.setAttribute('tabindex','0');function toggle(){var open=answer.hidden;answer.hidden=!open;if(open){item.setAttribute('data-faq-open','')}else{item.removeAttribute('data-faq-open')}}header.addEventListener('click',toggle);header.addEventListener('keydown',function(e){if(e.key==='Enter'||e.key===' '){e.preventDefault();toggle()}})});var search=document.querySelector('input[placeholder*="dúvida"],input[placeholder*="duvida"]');if(search){search.addEventListener('input',function(){var q=search.value.toLowerCase();items.forEach(function(answer){var row=answer.parentElement.parentElement;row.style.display=!q||row.textContent.toLowerCase().indexOf(q)>-1?'':'none'})})}})();</script>"""
html = html.replace("</body>", FAQ_SCRIPT + "</body>", 1)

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
