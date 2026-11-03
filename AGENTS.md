<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Regras do projeto CredMaisPay Boletos

- Leia `PRODUCT.md` e `docs/SETUP.md` antes de mudar fluxos de negócio ou provisionamento.
- Preserve o isolamento multi-loja no Postgres com RLS. Toda nova tabela precisa de política e teste manual de acesso antes de produção.
- Use `requireRole()` em páginas e valide papéis novamente em cada Server Action. Nunca confie no menu ou em um UUID recebido do browser como autorização.
- Não use a chave secreta do Supabase no cliente. A chave admin serve apenas a convites, aos workers autenticados do cron, ao webhook assinado do banco CredMaisPay (`/api/webhooks/credmaispay`) a gravar no banco o Pix criado pelo servidor (`src/lib/bank/*-charge.ts`) e a assinar a URL curta de documento (`/api/documentos/[id]`), a gravar as fotos do envio pelo celular (`/api/enviar/[token]`, token conferido pelo banco) e copiá-las para a solicitação, e a registrar/conferir o código de verificação do cliente (`src/app/actions/flow.ts`), à ficha online pública da loja (`/api/ficha/[slug]`: o banco confere a loja, o CPF e os limites; só o hash do token de fotos é guardado), aos anexos que o cliente envia pelo app (`/api/cliente/anexo`: sessão e dono do pedido conferidos pelo banco, bucket privado), e ao login e aceite do app do cliente (`/api/cliente/codigo`, `/api/cliente/entrar`, `/api/cliente/aceite`: código com hash e sessão conferidos pelo banco), e ao login por biometria do app do cliente (`/api/cliente/biometria`: assinatura WebAuthn conferida no servidor com a chave pública guardada, desafio de uso único consumido pelo banco), sempre depois de confirmar o acesso com a sessão do usuário ou o token (e, no documento, registrar a auditoria).
- Dinheiro é salvo em centavos inteiros. Percentuais ficam em basis points; a decisão guarda a taxa aplicada e o total exato das parcelas.
- Documentos de crédito ficam no bucket privado. Só exiba arquivos pela rota de documento com autorização, URL assinada curta e evento de auditoria; documentos registrados não podem ser lidos direto do Storage.
- Alterações de banco entram em migration. Não publique, migre o banco remoto nem execute operações no VPS sem instrução explícita do usuário.
- Decisão de crédito é humana, com uma exceção definida pelo dono: a aprovação automática de casos fáceis (`auto_approve_application`), desligada por padrão, ligada só por administrador e com regras fixas no banco (cliente com histórico pago em dia, sem sinais, sem documento marcado, valor no limite). O parecer da IA (`/api/cron/analise-ia`) é só sugestão e nunca recusa nem bloqueia. A IA não recebe nome, CPF, contato, endereço nem documentos. Não adicione recusa automática, pontuação, bloqueio ou consulta externa (bureau) sem definir produto e contrato.
- Use `pnpm lint`, `pnpm typecheck` e `pnpm build` para verificar alterações. Não crie nem execute testes automatizados sem pedido.
