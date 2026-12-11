"""Build and package an exact checkout locally. The command never connects to the VPS."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tarfile


ROOT = Path(__file__).resolve().parents[2]


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT, text=True).strip()


def sha256(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def package(archive_path):
    build = ROOT / ".next"
    server = build / "standalone"
    with tarfile.open(archive_path, "w:gz", compresslevel=3, dereference=True) as archive:
        for source, name in (
            (server / "server.js", "app/server.js"),
            (server / "package.json", "app/package.json"),
            (server / ".next", "app/.next"),
            (build / "static", "app/.next/static"),
            (ROOT / "public", "app/public"),
        ):
            archive.add(source, arcname=name)
    with tarfile.open(archive_path) as archive:
        members = archive.getmembers()
        if any(m.issym() or m.islnk() or Path(m.name).suffix.lower() in {".node", ".exe", ".dll", ".pyd"} for m in members):
            raise SystemExit("O pacote contém link ou binário nativo da máquina de build.")
        build_id = archive.extractfile("app/.next/BUILD_ID").read().decode("ascii").strip()
        if build_id != (build / "BUILD_ID").read_text(encoding="ascii").strip():
            raise SystemExit("BUILD_ID do pacote não corresponde ao build local.")
    return build_id


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", required=True, help="commit publicado usado como base das migrations")
    parser.add_argument("--runtime-base", help="commit de uma imagem Linux compatível (por padrão, --base)")
    parser.add_argument("--output", type=Path, required=True, help="diretório novo para o manifesto e pacote")
    parser.add_argument("--dry-run", action="store_true", help="somente manifesto e Dockerfile, sem build")
    parser.add_argument("--overlay-from", type=Path, help="diretório local do pacote completo publicado")
    parser.add_argument("--overlay-image", help="digest sha256 da imagem publicada em --base")
    parser.add_argument("--staging-previous", help="commit exato da imagem que já roda no staging")
    parser.add_argument("--legacy-production-revision", help="commit comprovado pelo BUILD_ID da imagem legada de produção")
    parser.add_argument("--legacy-production-image", help="digest sha256 exato da imagem legada de produção")
    parser.add_argument("--legacy-production-build-id", help="BUILD_ID observado na imagem legada de produção")
    parser.add_argument("--legacy-production-manifest", type=Path, help="manifesto arquivado do release que comprova revisão e BUILD_ID legados")
    args = parser.parse_args()
    if bool(args.overlay_from) != bool(args.overlay_image) or (args.overlay_from and args.dry_run):
        parser.error("Use --overlay-from e --overlay-image juntos, com o build habilitado.")
    if args.overlay_from and args.runtime_base:
        parser.error("O modo incremental herda diretamente a imagem de --base.")
    if args.overlay_image and not re.fullmatch(r"sha256:[0-9a-f]{64}", args.overlay_image):
        parser.error("--overlay-image precisa ser o digest exato do Docker.")
    legacy_values = (args.legacy_production_revision, args.legacy_production_image, args.legacy_production_build_id, args.legacy_production_manifest)
    if any(legacy_values) and not all(legacy_values):
        parser.error("A baseline legada de produção exige revisão, digest, BUILD_ID e manifesto arquivado.")
    if args.legacy_production_image and not re.fullmatch(r"sha256:[0-9a-f]{64}", args.legacy_production_image):
        parser.error("--legacy-production-image precisa ser o digest exato do Docker.")
    if args.legacy_production_build_id and not re.fullmatch(r"[A-Za-z0-9_-]{8,64}", args.legacy_production_build_id):
        parser.error("--legacy-production-build-id precisa ter o formato BUILD_ID do Next.js.")
    for flag, revision in (("--base", args.base), ("--runtime-base", args.runtime_base)):
        if revision is not None and not re.fullmatch(r"[0-9a-f]{7,40}", revision):
            parser.error(f"{flag} precisa ser um SHA Git")
    if args.staging_previous and not re.fullmatch(r"[0-9a-f]{7,40}", args.staging_previous):
        parser.error("--staging-previous precisa ser um SHA Git")
    if args.legacy_production_revision and not re.fullmatch(r"[0-9a-f]{7,40}", args.legacy_production_revision):
        parser.error("--legacy-production-revision precisa ser um SHA Git")
    base = git("rev-parse", "--verify", args.base + "^{commit}")
    runtime_base = git("rev-parse", "--verify", args.runtime_base + "^{commit}") if args.runtime_base else base
    commit = git("rev-parse", "HEAD")
    subprocess.run(["git", "merge-base", "--is-ancestor", base, commit], cwd=ROOT, check=True)
    staging_previous = git("rev-parse", "--verify", args.staging_previous + "^{commit}") if args.staging_previous else ""
    if staging_previous:
        subprocess.run(["git", "merge-base", "--is-ancestor", base, staging_previous], cwd=ROOT, check=True)
        subprocess.run(["git", "merge-base", "--is-ancestor", staging_previous, commit], cwd=ROOT, check=True)
    legacy_production_revision = git("rev-parse", "--verify", args.legacy_production_revision + "^{commit}") if args.legacy_production_revision else ""
    if legacy_production_revision and legacy_production_revision != base:
        parser.error("A revisão legada de produção precisa ser exatamente --base.")
    legacy_manifest_sha = ""
    if args.legacy_production_manifest:
        try:
            legacy_manifest_bytes = args.legacy_production_manifest.read_bytes()
            legacy_manifest = json.loads(legacy_manifest_bytes)
        except (OSError, json.JSONDecodeError) as error:
            parser.error(f"Não foi possível ler o manifesto arquivado de produção: {error}")
        if (legacy_manifest.get("commit") != legacy_production_revision
                or legacy_manifest.get("buildId") != args.legacy_production_build_id
                or legacy_manifest.get("image") != f"crediario-boletos:release-{legacy_production_revision[:12]}"
                or not re.fullmatch(r"[0-9a-f]{64}", legacy_manifest.get("artifactSha256", ""))):
            parser.error("O manifesto arquivado não comprova a revisão, imagem e BUILD_ID legados informados.")
        legacy_manifest_sha = hashlib.sha256(legacy_manifest_bytes).hexdigest()
    if args.runtime_base:
        subprocess.run(["git", "merge-base", "--is-ancestor", runtime_base, base], cwd=ROOT, check=True)
    if git("diff", "--name-only", runtime_base, commit, "--", "Dockerfile", "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml"):
        raise SystemExit("A configuração ou as dependências do runtime mudaram. Prepare uma imagem Linux compatível.")
    if git("diff", "--name-only", runtime_base, commit, "--", "next.config.ts", "docs/contratos/lojas", "docs/contratos/minutas"):
        raise SystemExit("A configuração de rastreamento ou os documentos do runtime mudaram. Prepare uma imagem Linux compatível.")
    dirty = git("status", "--porcelain", "--untracked-files=no")
    untracked = git("ls-files", "--others", "--exclude-standard", "--", "src", "public", "supabase/migrations")
    if dirty or untracked:
        raise SystemExit("Valide e use um checkout com código, assets e migrations no commit.")

    migration_changes = git("diff", "--name-status", "--no-renames", base, commit, "--", "supabase/migrations")
    migrations = []
    for line in migration_changes.splitlines():
        kind, path = line.split("\t", 1)
        if kind != "A" or not re.fullmatch(r"supabase/migrations/\d+_[a-z0-9_]+\.sql", path):
            raise SystemExit(f"Revise alterações no histórico de migrations: {path}")
        migrations.append({"path": path, "sha256": sha256(ROOT / path)})

    lockfile_sha = sha256(ROOT / "pnpm-lock.yaml")
    previous = None
    if args.overlay_from:
        from overlay import build_overlay, published_artifact
        previous = published_artifact(args.overlay_from, base, lockfile_sha)

    dockerfile = (ROOT / "deploy/release/Dockerfile.copy").read_text(encoding="utf-8")
    args.output.mkdir(parents=True, exist_ok=False)
    (args.output / "Dockerfile").write_text(dockerfile.replace("__BASE__", runtime_base[:12]), encoding="utf-8", newline="\n")
    manifest = {
        "base": base,
        "runtimeBase": runtime_base,
        "commit": commit,
        "image": f"crediario-boletos:release-{commit[:12]}",
        "lockfileSha256": lockfile_sha,
        "migrations": migrations,
        "dryRun": args.dry_run,
    }
    if staging_previous:
        manifest["stagingPreviousRevision"] = staging_previous
    if legacy_production_revision:
        manifest["legacyProductionBaseline"] = {
            "revision": legacy_production_revision,
            "imageDigest": args.legacy_production_image,
            "buildId": args.legacy_production_build_id,
            "manifestSha256": legacy_manifest_sha,
        }
    if not args.dry_run:
        if not all(os.environ.get(key) for key in ("NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "PUBLIC_SITE_URL", "PUBLIC_API_URL", "ADMIN_HOST", "STORE_HOST", "CUSTOMER_HOST")):
            raise SystemExit("Configure as URLs públicas e os hosts de operador, loja e cliente para o build.")
        subprocess.run(["pnpm.cmd" if os.name == "nt" else "pnpm", "build"], cwd=ROOT, check=True)
        if git("rev-parse", "HEAD") != commit or git("status", "--porcelain", "--untracked-files=no"):
            raise SystemExit("O checkout mudou durante o build.")
        path = args.output / "app.tar.gz"
        manifest["buildId"] = package(path)
        if previous is not None:
            path, overlay_metadata = build_overlay(args.output, path, previous, base, args.overlay_image)
            manifest.update(overlay_metadata)
        checksum = sha256(path)
        manifest["artifactSha256"] = checksum
        (args.output / "app.sha256").write_text(f"{checksum}  {path.name}\n", encoding="ascii", newline="\n")

    (args.output / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(args.output / "manifest.json")


if __name__ == "__main__":
    main()
