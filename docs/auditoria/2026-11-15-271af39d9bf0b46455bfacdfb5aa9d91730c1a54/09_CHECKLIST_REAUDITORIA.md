# Checklist de reauditoria

## Pré-condições

- [ ] commit da correção identificado e árvore limpa;
- [ ] banco Supabase local/isolado iniciado por operador autorizado;
- [ ] fixtures sintéticas para duas unidades, papéis, proposta, documento, venda e cobrança;
- [ ] credenciais de sandbox, nunca produção;
- [ ] servidor local abre e navegador consegue acessar os hosts de QA.

## Segurança e multitenancy

- [ ] Storage select/delete de objeto registrado com unidade A ativa e objeto da B;
- [ ] `customers` insert/update sem `clientes`/`vender` falha via PostgREST;
- [ ] `submit_application` em proposta alheia falha para funcionário limitado;
- [ ] convite com MFA obrigatório não cria invite/client admin antes da negação;
- [ ] tokens, cookies, URLs assinadas e logs não vazam dados sensíveis;
- [ ] CSRF entre origens não altera dados.

## Financeiro

- [ ] chargeback cria revisão humana idempotente;
- [ ] segundo recebimento abre conciliação e não duplica baixa;
- [ ] erro de RPC do cron retorna falha/503 e heartbeat negativo;
- [ ] parcela vencida segue regra documentada de recuperação;
- [ ] acordo/baixa/antecipação concorrentes mantêm invariantes;
- [ ] Asaas sandbox confirma criação, webhook, baixa, taxa e repasse.

## IA e capacidade

- [ ] limite aplicado após filtrar pendências;
- [ ] `submitted`/`in_review` tem contrato claro e testado;
- [ ] claim impede dupla chamada paga;
- [ ] mudança de parecer detalhado gera snapshot correto;
- [ ] IA não recusa nem bloqueia sozinha.

## Qualidade e entrega

- [ ] lint;
- [ ] typecheck;
- [ ] testes unitários/integração completos;
- [ ] testes SQL em transação isolada;
- [ ] build sem depender de rede não autorizada, ou fonte local configurada;
- [ ] CI com menor privilégio;
- [ ] documentação reconciliada.

## UI/UX

- [ ] login/MFA/unidade em duas abas;
- [ ] permissões por papel e unidade em cada painel;
- [ ] fluxos proposta → análise → venda → contrato → pagamento;
- [ ] estados loading, erro, retry, vazio e duplo clique;
- [ ] teclado, foco, contraste, responsividade e câmera;
- [ ] console/network limpos em QA;
- [ ] preview permanece somente leitura.
