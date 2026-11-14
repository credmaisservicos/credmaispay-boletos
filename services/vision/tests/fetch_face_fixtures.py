"""Baixa retratos de DOMÍNIO PÚBLICO (NASA, via Wikimedia Commons) para testar o 1:1 com rostos reais sem usar dado de cliente.
Uso: python tests/fetch_face_fixtures.py DESTINO   (depois: VISION_FACE_FIXTURES=DESTINO python -m unittest discover -s tests)
Documento = retrato de Neil Armstrong (1958); selfies = outros dois retratos dele (um deles com rosto único e nítido); outra pessoa = Buzz Aldrin."""
import pathlib
import sys
import urllib.parse
import urllib.request

FILES = {
    "doc.jpg": ("Neil_Armstrong_1958_portrait.jpg", 798),
    "same-1.jpg": ("Astronaut_Neil_A._Armstrong_(1964).jpg", 900),
    "same-2.jpg": ("Neil_Armstrong_pose.jpg", 900),
    "other-1.jpg": ("Buzz_Aldrin.jpg", 900),
    "other-2.jpg": ("Buzz_Aldrin.jpg", 900),
}
dest = pathlib.Path(sys.argv[1])
dest.mkdir(parents=True, exist_ok=True)
for name, (title, width) in FILES.items():
    url = f"https://commons.wikimedia.org/wiki/Special:FilePath/{urllib.parse.quote(title)}?width={width}"
    request = urllib.request.Request(url, headers={"User-Agent": "credmaispay-qa/1.0 (fixtures publicos)"})
    with urllib.request.urlopen(request, timeout=60) as response:
        data = response.read()
    if data[:3] != b"\xff\xd8\xff":
        sys.exit(f"{name}: não é JPEG")
    (dest / name).write_bytes(data)
    print(name, len(data))
