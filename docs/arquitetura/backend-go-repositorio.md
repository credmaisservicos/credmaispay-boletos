# Repositório do backend Go

Status em 27/12/2026: o backend Go está no repositório privado [`credmais-backend`](https://github.com/credmaisservicos/credmais-backend), com o histórico do diretório `backend/` preservado. O commit de bootstrap do módulo próprio é `f8fd9bbe`.

## Regra de transição

- O repositório `credmais-backend` é a fonte canônica do serviço Go.
- O diretório `backend/` foi removido deste monorepo depois que os testes de contrato deixaram de ler fontes Go locais. Os testes de comportamento do serviço vivem no repositório separado.
- O serviço separado está ativo somente no sandbox, em loopback; nenhum tráfego ou configuração de produção foi alterado.
- Mudanças Go devem entrar somente no repositório separado; o monorepo mantém apenas os adaptadores Next e seus testes de fallback.

## Fallback do Next.js

Os adaptadores do Next leem `GO_BACKEND_INTERNAL_URL` somente no servidor. Com a variável vazia ou ausente, o caminho atual do Next/Supabase continua sendo executado. A extração do repositório não muda essa decisão nem remove os handlers Next.

O rollout seguro é, portanto:

1. validar o commit do serviço Go em ambiente descartável;
2. configurar `GO_BACKEND_INTERNAL_URL` somente no sandbox (concluído);
3. conferir saúde, contratos HTTP, autorização, RLS, auditoria e comportamento de indisponibilidade;
4. promover o mesmo artefato somente após a validação e autorização de produção;
5. manter o fallback no Next como caminho de rollback enquanto o serviço Go evolui de forma independente.

## Validação inicial

No bootstrap do repositório separado, `go test ./...` e `go vet ./...` passaram na imagem `golang:1.27.5-bookworm` no sandbox. A imagem foi iniciada com role própria para `authenticated`, role própria para a API parceira e `GO_BACKEND_INTERNAL_URL` no ambiente privado do sandbox. A ausência de Go instalado no host Windows não altera o fluxo: o Dockerfile do serviço e o sandbox são os ambientes de validação.

O sandbox foi validado com o Go parado e ativo: nos dois casos `/api/ready` do Next respondeu `{"ready":true}`. A criação do repositório e a ativação do sandbox não constituem deploy de produção; a promoção continua dependente do release e do rollback documentados.
