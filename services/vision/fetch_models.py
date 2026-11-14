"""Baixa os pesos de models.json e recusa qualquer arquivo cujo SHA-256 difira do fixado."""
import hashlib, json, pathlib, sys, urllib.request

root = pathlib.Path(__file__).parent
dest = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else root / "models")
dest.mkdir(parents=True, exist_ok=True)
for name, spec in json.loads((root / "models.json").read_text()).items():
    if name.startswith("_"):
        continue
    with urllib.request.urlopen(spec["url"], timeout=120) as response:
        data = response.read()
    digest = hashlib.sha256(data).hexdigest()
    if digest != spec["sha256"]:
        sys.exit(f"{name}: sha256 {digest} diverge do fixado {spec['sha256']}")
    (dest / name).write_bytes(data)
    print(f"ok {name} {len(data)} bytes {digest}")
