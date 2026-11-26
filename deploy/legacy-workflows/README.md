# Workflows aposentados

Os três YAMLs nesta pasta são referência histórica. A validação e o preparo de releases rodam localmente.

- App: `pnpm.cmd lint`, `pnpm.cmd typecheck`, `pnpm.cmd test`, `pnpm.cmd build`. Para gerar o artefato do commit, siga [Preparação local da publicação](../release/README.md).
- SQL no Windows: configure `PG_BIN` e `PG_MODULES` para Postgres nativo descartável e rode `node scripts/run-sql-tests-local.mjs`. Para testar contra Auth e Storage reais, use `sh scripts/run-sql-tests.sh` com o Supabase descartável em uma máquina de teste Linux. O YAML arquivado registra os serviços e o comando.
- Visão: em uma máquina de build Linux com Python 3.12, instale as dependências travadas de `services/vision/requirements.txt` com `--require-hashes --no-deps`. Execute `fetch_models.py`, prepare as fixtures públicas com `tests/fetch_face_fixtures.py` e informe o diretório em `VISION_FACE_FIXTURES`. Execute `python -m unittest discover -s tests -v` dentro de `services/vision`. Se o worker mudou, monte e valide a imagem Linux nessa máquina com o smoke de saúde, autenticação, OCR e comparação do YAML arquivado.
- Homologação do app: [procedimento e runner isolado](../../docs/release/homologacao.md).
