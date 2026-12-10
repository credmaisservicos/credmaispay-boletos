# Saúde e foco da plataforma

## Referência atual

- Data: 2026-12-10
- Commit validado: `42931a6e` (`main`)
- Produto: crediário para lojas venderem parcelado no boleto/Pix; a CredMaisPay analisa o cliente, cobra as parcelas e antecipa à loja o valor elegível.
- Stack: Next.js 16.4.6, React 19.3.0, TypeScript, pnpm 12.14.0 e Supabase auto-hospedado.

## Critério de saúde

Antes de novas features, o ciclo abaixo precisa continuar funcionando para uma loja de qualquer segmento:

1. entrar e selecionar a unidade correta;
2. cadastrar ou localizar o cliente;
3. cadastrar o produto/serviço, preço e estoque quando aplicável;
4. simular as parcelas e enviar a proposta com os documentos necessários;
5. o operador analisar e decidir humanamente;
6. a loja concluir a venda aprovada;
7. o cliente aceitar o contrato;
8. emitir, acompanhar e baixar as cobranças;
9. liberar a antecipação conforme aceite, entrada, saldo e aprovação financeira;
10. tratar cancelamento, atraso, renegociação, suporte e auditoria.

Falha de leitura, configuração ausente ou integração indisponível deve aparecer como indisponibilidade. Nunca deve virar sucesso simulado nem dado vazio apresentado como zero.

## Manter no núcleo da loja

- Início/Balcão, clientes, catálogo, estoque e nova solicitação.
- Fila e acompanhamento das propostas, venda aprovada e contrato.
- Financeiro da unidade, antecipações, cobranças em atraso, mensalidade e conta de recebimento.
- Notificações, suporte, equipe/permissões, contratos da loja e segurança.
- Importações e exportações somente quando reduzirem trabalho repetitivo do cadastro ou da operação financeira.

## Manter como apoio, sem competir com o núcleo

Simulador, fichas online, link/cartaz, agenda, orçamentos, recompra, pós-venda, relatórios, consultas de bureau, pré-aprovados, tela do balcão e módulos por segmento. Eles devem ficar acessíveis, mas fora da primeira decisão diária da loja e sempre respeitar as permissões existentes.

## Fora do caminho principal até haver demanda comprovada

Mural, avaliações, metas/ranking, materiais promocionais, funil comercial, equipe de rua, integrações de parceiros e funções experimentais. Não são para apagar: possuem rotas, testes ou dependências próprias. Devem permanecer secundários, desligados por capacidade/permissão quando necessário, sem aumentar a complexidade do atendimento.

## Regras de universalidade

- O fluxo de crédito é comum a todos os segmentos.
- O segmento muda apenas catálogo, campos, limites e regras realmente necessárias.
- Nichos não devem criar cópias do fluxo de proposta, contrato, cobrança ou repasse.
- Recursos específicos, como IMEI em celulares, devem ser opcionais por produto e protegidos no banco.
- Cada unidade continua isolada por `private.current_store_id()` e RLS; a loja nunca escolhe o `store_id` de outra unidade pelo navegador.

## Evidência local do baseline

- `pnpm.cmd lint`: passou.
- `pnpm.cmd typecheck`: passou.
- `pnpm.cmd build`: passou; 327 páginas estáticas geradas.
- `pnpm.cmd test`: executado sem falhas observáveis na rodada de 10/12/2026.
- Testes SQL locais: não executados; faltam `PG_BIN` e `PG_MODULES` neste ambiente. Não iniciar WSL/Docker para contornar isso.
- Working tree: limpo antes desta atualização documental.

## Definition of done antes de outra feature

1. O ciclo principal tem uma prova automatizada e uma prova de navegador quando a mudança for visual.
2. O banco tem migration, RLS, permissões e teste SQL quando houver alteração de dados.
3. Lint, tipos, testes Node e build passam no mesmo commit.
4. A documentação de produto e este status refletem o comportamento real.
5. A mudança não inventa integração financeira, não cruza painéis e não amplia o primeiro nível da navegação sem necessidade diária comprovada.

Atualize este arquivo e `docs/prompts-entrega/STATUS.md` quando a fotografia de saúde, o núcleo do produto ou os bloqueios de homologação mudarem.
