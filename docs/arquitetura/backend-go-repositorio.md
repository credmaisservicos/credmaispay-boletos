# Repositório do backend Go

Status em 27/12/2026: o backend Go foi extraído para o repositório privado [`credmais-backend`](https://github.com/credmaisservicos/credmais-backend), preservando o histórico do diretório `backend/`. O commit de bootstrap do módulo próprio é `f8fd9bbe`.

## Regra de transição

- O repositório `credmais-backend` é a fonte canônica do serviço Go.
- O diretório `backend/` permanece neste monorepo como snapshot de compatibilidade durante a transição. Ele ainda é usado pela documentação, pelos testes que inspecionam o código Go e pelo fluxo de build existente.
- Nenhum tráfego foi ativado para o serviço separado e nenhuma configuração de produção foi alterada.
- Enquanto o snapshot existir, uma mudança no Go precisa ser aplicada primeiro no repositório separado e espelhada conscientemente em `backend/` quando algum teste ou comando do monorepo depender dela. Não há sincronização automática.

## Fallback do Next.js

Os adaptadores do Next leem `GO_BACKEND_INTERNAL_URL` somente no servidor. Com a variável vazia ou ausente, o caminho atual do Next/Supabase continua sendo executado. A extração do repositório não muda essa decisão nem remove os handlers Next.

O rollout seguro é, portanto:

1. validar o commit do serviço Go em ambiente descartável;
2. configurar `GO_BACKEND_INTERNAL_URL` somente no sandbox;
3. conferir saúde, contratos HTTP, autorização, RLS, auditoria e comportamento de indisponibilidade;
4. promover o mesmo artefato somente após a validação e autorização de produção;
5. remover `backend/` em uma mudança posterior, depois de eliminar seus consumidores e manter os testes de fallback no Next.

## Validação inicial

No bootstrap do repositório separado, `go test ./...` e `go vet ./...` passaram na imagem `golang:1.27.5-bookworm` no sandbox. A ausência de Go instalado no host Windows não altera o fluxo: o Dockerfile do serviço e o sandbox são os ambientes de validação.

O serviço continua sem credenciais, role de banco ou URL interna provisionadas. A criação do repositório é apenas uma separação de código; não é um deploy nem uma ativação de tráfego.
