# Auditoria de segurança

Conclusões defensivas da leitura do código, policies e testes locais. Os fluxos de autorização do banco, sessões reais, registros de acesso e infraestrutura em produção continuam sem verificação.

| Fronteira | Controle observado | Ponto a fechar |
| --- | --- | --- |
| Sessão interna | Supabase Auth, papel, vínculo ativo, MFA conforme o fluxo | Verificar AAL2 e sem fator em todos os convites privilegiados. `saveFieldAgent` chama Auth antes da política da associação |
| Tenant | Unidade por requisição, `private.current_store_id()`, RLS, capacidades e funções | Validar duas unidades em abas paralelas, inclusive associação, leitura, escrita, exportação e objeto registrado |
| Service role | Cliente server-only. Rotas autorizam antes de assinar documentos e registram auditoria nos caminhos examinados | Verificar ordenação de autorização antes de efeitos privilegiados em actions e APIs. Cobrir visibilidade por perfil e tipo de documento |
| Cliente e links | Tokens escopados, sessões distintas, expiração e headers em rotas sensíveis | Confirmação de rua carrega primeiro nome e credencial de upload no endereço. Remover da URL de confirmação e preservar retomada segura |
| Entrada e documentos | Limites de tamanho, validação de campos, bucket privado e teto por objeto | Submissão registra tamanho/MIME declarados. Worker usa esses campos em orçamento. Validar bytes e tipo real dentro do limite e preservar formato legítimo |
| Financeiro e jobs | Credenciais em variáveis do servidor; token de provedor, estados, reservas e idempotência | Completar conciliação nos eventos de cobrança anterior ou alvo não resolvido, distinguir falhas, proteger logs e conferir saúde operacional |
| Cadeia de entrega | Lockfile, artefato e `contents: read` no CI | `packages: write` permanece amplo. A auditoria npm não cobre imagens, workers Python ou segredos |

## Casos prioritários

1. **P1 · MFA em convites.** Checar a obrigação de MFA no servidor antes de criar o efeito externo. O código mostra que a associação pode ser negada depois do convite. Acesso privilegiado efetivo continua sem confirmação. [Acesso](../../src/lib/auth/access.ts#L34) · [Convidar](../../src/app/actions/field.ts#L104).
2. **P1 · Escrita divergente de cliente.** A action de cadastro, o RPC e a policy de atualização convergem em duas capacidades. O INSERT direto usa OR. Rascunho pode gravar um cliente antes de a proposta ser negada. Confirmar a intenção do produto para vendedor, caixa e cadastro independente e garantir efeitos atômicos ou autorização prévia. [Policy INSERT](../../supabase/migrations/202611150193_audit_remediations.sql#L39) · [Policy UPDATE](../../supabase/migrations/202611220253_store_selling_data_capability.sql#L13) · [Rascunho](../../src/app/actions/applications.ts#L94).
3. **P1 · Minimização de exportação.** O CSV pode conter clientes além do filtro solicitado dentro da unidade autorizada. Corrigir a paridade e confirmar a necessidade do CPF completo sem alterar o contrato de exportação por suposição. [CSV](../../src/app/loja/solicitacoes/exportar/route.ts#L24).
4. **P1 · Confirmação de rua com credencial no endereço.** O código monta URL com primeiro nome, loja, referência e token de fotos. Efeitos em logs e referrer sem verificação. Usar confirmação vinculada à sessão e validar proteção de histórico, logs e compartilhamento. [Action](../../src/app/actions/field.ts#L90) · [Confirmação](../../src/app/rua/nova/page.tsx#L17).
5. **P1 · Orçamento de documentos baseado em metadado declarado.** O teto do bucket limita cada arquivo. Os limites menores e cumulativos do processamento dependem do tamanho real e do tipo efetivo. Conferir o objeto antes de enviar a OCR/IA, observando orçamento de memória e mensagens seguras. [Submissão](../../supabase/migrations/202611150195_disable_optical_prescription.sql#L47) · [Cron](../../src/app/api/cron/analise-ia/route.ts#L29) · [OCR](../../src/lib/ai/statement-extraction.ts#L33).

O scanner npm retornou zero advisories nas severidades reportadas para o lockfile consultado. Gestão de segredos, configuração ativa, logs do provedor, risco em dependências Python, CSRF efetivo entre hosts e aderência completa à LGPD exigem coleta direcionada em ambiente autorizado. Guias e integrações examinados no [parecer independente](INDEPENDENT-REVIEW.md).
