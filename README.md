# CredMaisPay Boletos

Sistema web para lojas enviarem propostas de venda parcelada e documentos para análise manual do operador. A decisão retorna em tempo real à loja; se aprovada, a loja conclui a venda e acompanha parcelas, boletos e lembretes.

## Stack

- Next.js 16, React 19, TypeScript e Tailwind CSS 4.
- Supabase auto-hospedado: Auth, Postgres, Storage privado e Realtime.
- Resend para e-mail transacional.
- Evolution API para WhatsApp.

## Desenvolvimento local

Requer Node.js 20.9 ou superior e pnpm.

```powershell
pnpm install
pnpm dev
```

Abra `http://localhost:3000`. Sem configuração do Supabase, o início abre a demonstração local em `/demo`; ela cobre a proposta, análise manual, aprovação, conclusão da venda, parcelas, registro de boleto e carnê. As alterações ficam no `localStorage` do navegador e os dados são fictícios. Ainda sem configuração, `pnpm dev` abre os painéis reais em pré-visualização, com dados fictícios em memória (`src/lib/preview/fixtures.ts`) e todas as gravações recusadas. Os painéis continuam separados: `/loja` entra como loja (com troca entre responsável e funcionário na faixa superior) e `/operador/fila` entra como operador. A loja só vê os próprios registros, como no RLS. Esse modo só existe em desenvolvimento e desliga assim que o Supabase é configurado. Para usar contas e dados reais, copie `.env.example` para `.env.local` e configure o Supabase. Nunca coloque `SUPABASE_SECRET_KEY`, `CRON_SECRET`, `RESEND_API_KEY` ou `EVOLUTION_API_KEY` em variáveis `NEXT_PUBLIC_*`.

## Configuração inicial

Leia [docs/SETUP.md](docs/SETUP.md) antes de conectar o VPS. O guia cobre a migration, o primeiro operador, convites, e-mail, WhatsApp, tarefa de cron e requisitos do domínio.

As funções e a estrutura de banco ficam em `supabase/migrations/`. A migration inicial ativa RLS, cria o bucket privado dos documentos e restringe cada loja aos próprios registros.

## Demonstração dos painéis

Em produção, os atalhos para a loja e o operador só aparecem quando `ENABLE_PRODUCTION_DEMO_PREVIEW=true` está definido no servidor. Os endereços usam `STORE_HOST` e `ADMIN_HOST`. A demonstração lê somente fixtures fictícias em memória, expira após duas horas sem atividade e é somente leitura: APIs, gravações, documentos, cobranças, boletos, e-mail e WhatsApp ficam indisponíveis. Nenhuma conta nem registro de demonstração é criado no Supabase. Para desativar, remova a variável ou defina `false` e reinicie o app. O padrão é desligado.

## Fluxos implementados

- Loja envia dados do cliente e RG/CNH, comprovante de endereço, três extratos e comprovantes de renda.
- A fila do operador destaca quem aguarda na loja e mostra loja, produto e valor proposto.
- O operador aprova, recusa ou pede informações; decisões geram notificações persistentes e em tempo real para a loja.
- O operador define um percentual padrão de acréscimo, aplicado ao saldo financiado após a entrada, e pode ajustar a taxa por proposta.
- A loja recebe os termos aprovados, conclui a venda e o sistema cria o calendário exato das parcelas.
- A loja pode registrar o link HTTPS e a linha digitável emitidos pelo banco/provedor. O cron envia o lembrete no vencimento por Resend e Evolution API quando as chaves estiverem configuradas.
- O operador gerencia lojas, convites, papéis e acessos.

## Integrações ainda dependentes

- A emissão e a confirmação de pagamento do boleto ainda dependem do banco/provedor contratado. Até lá, a loja pode registrar o boleto emitido externamente.
- O disparo real exige `RESEND_API_KEY`, domínio remetente verificado, instância Evolution conectada e `CRON_SECRET` em um cron do VPS.
- Consulta Serasa não está ligada; exige produto empresarial, contrato e credenciais.
- Produção depende do acesso ao VPS, DNS e HTTPS de `boletos.credmaispay.com.br`, além do domínio do Supabase e do SMTP de Auth.

## Comandos

```powershell
pnpm test
pnpm lint
pnpm typecheck
pnpm build
```

Detalhes do produto e premissas estão em [PRODUCT.md](PRODUCT.md). A demonstração não envia documentos, não consulta crédito e não emite/envia boletos reais.
