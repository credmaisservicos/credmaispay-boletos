# CredMaisPay — release e evidências de homologação

**Data:** 16/11/2026
**Escopo:** publicação do app, limpeza inicial e conferência técnica de KYC, contratos e pagamentos.
**Repositório do release:** `fullfocussdev/credmaispay-boletos` (privado).

## Resultado da publicação

| Componente | Código/execução | Evidência publicada |
|---|---|---|
| App | SHA `5f5ed5a89374f829bc7799cb538cbf9f7266f186`; Actions run `43836990505` | SQL tests, lint, typecheck, testes Node, build da imagem e upload do artefato concluídos com sucesso. Artefato `14211173654`; SHA-256 `E1F49A87192CAABC212FC6E24862FC24AD1B4C4FC58A591BAF3F8BA0974328F2`. |
| Worker OCR/identidade | SHA `ed8fa37176873258d71dcfd54270812dc0c214cf`; Actions run `43834877704` | Testes do worker, smoke test da imagem e upload do artefato concluídos com sucesso. Artefato `14210925576`; SHA-256 `78E66618A7803D662B806861EF636D55B37CFAEA435D9A8DEA8D4B8F04ED09FB`. |

Os hashes dos dois artefatos foram conferidos na VPS antes de `docker load`. O app já estava servindo exatamente a mesma imagem produzida pelo CI (`sha256:0ea3b8ca23c7219a9565d44ca618c2d2d11084df3a372726fe44b43366411e5b`); `docker compose up -d --no-build --no-deps app` confirmou o container saudável, sem reinício. O worker foi atualizado para a imagem `sha256:9edf05eb2eafb060cc119fe1313eb0df06b17c5dcecd4ca682ecba745a2b39ad`, saudável e com zero reinícios.

Os endereços `/entrar` responderam HTTP 200:

- Operador: https://adminboletos.sejacredmais.com/entrar
- Loja: https://crediario.sejacredmais.com/entrar

Rollback do app: `crediario-boletos:rollback-pre-5f5ed5a-20261116`. A imagem anterior do worker permanece disponível pela tag `f0afdadab715e74b3de09e21b68c348666e5a0da`. Não foi aplicada migration nem executei alteração direta no banco durante esta publicação.

## Estado inicial da conta

Após o reset, existe uma conta dona: `[e-mail omitido]`. Não há lojas, clientes, propostas ou vendas operacionais; documentos pessoais foram removidos do Storage. As configurações globais foram preservadas conforme solicitado. O convite da conta dona precisa ser aceito para definir a senha e entrar; depois disso, crie a primeira loja.

O backup anterior ao reset está em `/root/crediario-backups/diario/snapshot-20261116_115123`, com restauração e arquivos verificados. **Esse backup contém o estado anterior à limpeza; restaurá-lo reintroduz os dados que foram apagados.**

## O que os testes provam — e o que não provam

| Área | Evidência disponível | Situação correta |
|---|---|---|
| App e navegação | CI completo aprovado; os dois painéis respondem HTTP 200; app saudável | Publicado e acessível. O login da dona ainda depende de aceitar o convite por e-mail. |
| KYC, captura e comparação facial | O worker passou testes sintéticos e smoke test no CI. A auditoria de 14/11 registra 43/43 verificações de staging na versão `f0afdad`, mais testes SQL e de papéis. O app e o worker estão saudáveis e configurados na rede interna. | Implementado e testado com dados sintéticos. O QA 43/43 é anterior a este release; não foi repetido ponta a ponta nesta versão. Não é prova de vida bancária homologada: não houve ensaio físico contra foto impressa, tela, replay, deepfake ou câmera virtual, nem validação com documentos reais nesta publicação. |
| Leitura de extratos | Testes sintéticos de PDF/imagem e fluxo OCR→IA no staging constam no relatório de 14/11. | Não homologado para precisão em extratos reais; os valores extraídos precisam de conferência humana. |
| Contrato e aceite | Testes SQL/PDF e QA anterior com contas temporárias exercitaram o aceite pela interface. A CI deste release passou. | O fluxo existe e tem evidência de teste com dados sintéticos. Não houve assinatura de cliente real nesta publicação, nem validação jurídica independente do instrumento. |
| Pagamentos e transações | Testes SQL cobrem regras internas. A configuração de produção do Asaas está habilitada e as variáveis de credencial/token estão presentes (valores não foram lidos nem exibidos). | **Não há prova de transação financeira ponta a ponta neste release.** Não foi emitida cobrança, feito Pix/transferência, confirmada baixa por webhook ou enviado repasse real. Chave configurada e testes de banco não comprovam o ciclo do provedor. |

Portanto, o app foi validado tecnicamente e publicado, mas **KYC, aceite real de contratos e integração financeira não podem ser declarados integralmente homologados** com as evidências atuais. O último QA financeiro documentado também informa que testes sintéticos não homologam Pix, compensação, baixa por webhook ou repasses. Nenhuma cobrança real foi feita durante esta publicação.

## Conferências reproduzíveis

Consultar os resultados das execuções privadas:

```powershell
gh run view 43836990505 --repo fullfocussdev/credmaispay-boletos
gh run view 43834877704 --repo fullfocussdev/credmaispay-boletos
```

No VPS, conferir os containers e a saúde:

```bash
docker inspect crediario-boletos-app --format '{{.Image}} {{.State.Health.Status}} {{.RestartCount}}'
docker inspect crediario-vision --format '{{.Config.Image}} {{.Image}} {{.State.Health.Status}} {{.RestartCount}}'
```

Conferir os painéis sem login:

```powershell
curl.exe -sS -L -o NUL -w "%{http_code}`n" https://adminboletos.sejacredmais.com/entrar
curl.exe -sS -L -o NUL -w "%{http_code}`n" https://crediario.sejacredmais.com/entrar
```

Evidências anteriores detalhadas: `docs/qa/2026-11-14-capacidade-pagamento.md`, `docs/qa/2026-11-12-termo-aceite.md`, `docs/qa/2026-11-10-reconstrucao-completa.md` e `docs/qa/2026-11-09-paineis-producao.md`.
