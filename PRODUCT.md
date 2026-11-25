# CredMaisPay Boletos

## Problema e objetivo

Lojas precisam vender a prazo (crediário) sem assumir o risco de crédito nem a cobrança. A CredMaisPay analisa o cliente enquanto ele está na loja, financia a venda, cobra as parcelas por boleto e Pix e antecipa à loja o valor da venda menos a comissão. O risco de inadimplência é da CredMaisPay.

## Escopo inicial: óticas

O fluxo padrão atende óticas, com uma conta da loja administrada pela pessoa dona. Cadastros padrão de novas lojas e unidades ficam limitados a esse segmento; um convite específico do operador pode liberar comércio variado. A ótica registra a composição comercial (por exemplo, armação e lentes), o valor e as condições da venda; grau, receita, medidas e imagens clínicas não fazem parte da proposta de crédito. Acompanhar laboratório, disponibilidade para retirada e retirada é informativo e não altera contrato, cobrança, estoque ou repasse. Recursos de equipe, ranking por vendedor e mural ficam fora da experiência inicial da loja; os painéis e tarefas do operador continuam separados.

## Papéis

- **Operador CredMaisPay**: cadastra lojas e usuários, analisa e decide as propostas, define taxas, cobra, concilia e aprova as antecipações às lojas. Painel em `adminboletos.sejacredmais.com` (`/operador`).
- **Loja**: a pessoa responsável cadastra propostas, acompanha clientes, vendas e antecipações e conclui vendas aprovadas. Não cobra o cliente. Painel em `crediario.sejacredmais.com` (`/loja`). No início, cada ótica é administrada pela pessoa dona, sem equipe de loja; o suporte a unidades e vínculos existentes permanece descrito em Regras decididas.
- **Cliente final**: consulta compras, parcelas e paga por Pix no app (`/cliente`) ou pelo link do portal (`/c/[token]`, `/pagar/[token]`).
- **Equipe de rua** (`/rua`): vendedores e coordenadores que preenchem fichas para lojas parceiras e recebem comissão.

## Fluxo principal

1. A loja envia a proposta (cliente, produto, valor, entrada, parcelas) e os documentos (RG/CNH, endereço, três extratos, comprovante de renda).
2. A proposta entra na fila do operador em tempo real, priorizando o cliente que espera na loja. A IA dá um parecer como sugestão.
3. O operador aprova, recusa ou pede informações. A taxa padrão é 12,99% mensal, 9,99% semanal ou 8,99% quinzenal sobre o valor aprovado em cada parcela; a entrada reduz o principal, não a base da taxa.
4. A loja conclui a venda dentro da validade. O sistema cria as parcelas e agenda os lembretes.
5. O cliente aceita o contrato e a CredMaisPay emite o carnê de boletos automaticamente, por uma rotina, depois do aceite. A CredMaisPay cobra por boleto e Pix pelo Asaas, único provedor financeiro. O webhook do Asaas confirma os recebimentos e dá baixa. Atrasos seguem a régua de cobrança. A ativação real depende de conta aprovada e homologação.
6. Quando o contrato é aceito e a entrada está paga (ou não há entrada), o sistema gera uma única antecipação por venda: valor da venda menos a comissão sobre o produto (padrão 5%). O financeiro aprova em `/operador/repasses` e a CredMaisPay envia o Pix à loja em até 24 horas. Não há repasse por parcela paga. O risco de inadimplência do cliente é da CredMaisPay.
7. Cobranças abertas no Asaas são canceladas automaticamente quando a parcela é paga por outro meio, renegociada ou a venda é cancelada. A venda não pode ser cancelada depois da entrega do produto nem depois de a antecipação ser enviada (regra do banco de dados).

## Receita da CredMaisPay

Acréscimo das parcelas, comissão sobre o produto, e setup + mensalidade de cada loja/unidade ativa (30 dias grátis; setup em atraso por mais de 7 dias bloqueia a loja).

## Regras decididas

- **Várias unidades (2026-11-13)**: um login e e-mail acessam várias unidades do mesmo dono. Cada unidade é uma loja, com clientes, propostas, vendas, estoque, equipe, antecipações, consultas e financeiro próprios, e paga a própria mensalidade (3 unidades ativas = 3 mensalidades; o grupo não gera cobrança extra). A unidade ativa é parâmetro de cada requisição, conferido no servidor e no banco; trocar de unidade ou ter duas abas abertas não muda a unidade de outra aba. O dono cadastra a nova unidade e a CredMaisPay valida antes de ativar vendas e cobrança; pedido pendente não cobra. A loja existente vira a primeira unidade sem mudar ids, contratos nem cobrança. Bloqueio por taxa de adesão em atraso vale só para a unidade. Funcionário só acessa as unidades em que foi autorizado, com o perfil de cada uma. **Resumo, equipe e cadastro (2026-11-13)**: o responsável vê em `/unidades/resumo` um resumo só de leitura das unidades que administra (vendas concluídas e valor, propostas aguardando análise, antecipações a receber e concluídas), com filtro por unidade e período na URL, agregado no banco; quem é funcionário em uma unidade e responsável em outra vê só a que administra. O responsável concede e remove, em `/loja/equipe`, o acesso de funcionários que já são da equipe de outra unidade dele, com perfil por unidade e auditoria; remover tira só aquela unidade. Ao adicionar unidade, nome e CPF do responsável vêm como sugestão para conferir; o resto do cadastro e os termos são sempre da nova unidade. Na loja, cada antecipação mostra situação, valor previsto, próximo passo e motivo da espera; a antecipação não depende de o cliente pagar todas as parcelas. Detalhes e rollback em `docs/multiple-units.md`.

- **Grupo de lojas e convites comerciais (2026-11-17)**: convites de filial apontam para uma ótica ativa com chave Pix cadastrada. Cada filial recebe login próprio e mantém clientes, propostas, vendas e financeiro no seu `store_id`; o vínculo só agrupa as lojas no painel do operador e direciona o repasse à chave Pix da ótica principal. O e-mail do convite é conferido no servidor e o cadastro continua sujeito à revisão e aprovação humana. Convite de comércio variado fixa o segmento `outro`, habilitando o catálogo multi-categoria existente, e aplica comissão, mensalidade e setup da loja em R$ 0,00. Isso não altera juros, limites ou regras de crédito dos clientes.

- **Termo do cliente (2026-11-12)**: CredMaisPay/Ágil é a credora; a loja é a vendedora e responde pela venda, entrega, garantia e troca. O termo apresenta os valores, vencimentos, taxas e condições de pagamento em linguagem clara. Novas versões valem para contratos futuros; contratos aceitos preservam texto, versão, hash e evidências originais. O aceite é pessoal e não realiza pagamento.

- **Confirmação de identidade no aceite (decisão de produto)**. A ficha da loja ou do autoatendimento continua com os documentos atuais para a análise de crédito. Após a aprovação do operador e a emissão do contrato, a loja vê o status aprovado e pode enviar o link de aceite ao e-mail ou WhatsApp cadastrado. No link, o cliente apresenta RG ou CNH, captura a selfie, confere o contrato e assina. A OpenAI API fica encarregada do OCR e o UniFace compara a selfie com a foto do documento no worker privado. Resultado inconclusivo segue para revisão humana. A evidência de identidade deve ficar vinculada à venda e à versão assinada do contrato. A implantação dessa etapa depende da validação do modelo facial e dos testes completos do aceite.

- **Capacidade de pagamento (2026-11-13)**: a parcela mensal máxima sugerida é 30% da sobra (renda menos TODAS as despesas e compromissos, essenciais inclusos): renda 5.000 − despesas 4.000 = sobra 1.000 → teto 300. Cálculo determinístico em centavos (`src/lib/capacity/analyze.ts`), nunca pela IA. A IA só transcreve os lançamentos dos extratos (com documento, página, data, valor e contraparte); recorrência diária/semanal/quinzenal/mensal, mesmos pagantes, boletos, empréstimos, consignados e possíveis apostas/intermediadoras aparecem como indício com a ressalva de que não são prova. Parcelas semanais/quinzenais são conferidas no calendário real (a soma por mês). O analista corrige classificações e renda com justificativa (histórico imutável e auditado) e cada versão guarda documentos e política. É sugestão: não aprova, recusa nem bloqueia. Gastos incrementais autorizados: (1) API de consultas (CredPro já integrada, itens mínimos úteis pelo preço vigente, com finalidade confirmada) limitada a R$ 10 por proposta, contando repetições e cobranças incertas (reserva sob trava e idempotência no banco); (2) API de IA Anthropic ou OpenAI já configurada, contabilizada à parte. Resultado de bureau nunca vai à IA. Sem gasto com biometria paga, OCR pago, novo servidor/GPU, upgrade ou assinatura.
- **Identidade facial e OCR (2026-11-14)**: implementados e ativos, NÃO homologados (ver `docs/operacao-visao.md`). Worker `services/vision` no projeto crediario (rede interna, 0,75 vCPU, 768 MB sem swap, concorrência 1): OCR RapidOCR/PP-OCRv4 para extratos sem texto (texto nativo de PDF continua primeiro; OCR ilegível/indisponível volta à leitura por imagem, motivo em `ocr_error`; origem por documento e página em `application_document_pages`) e comparação 1:1 YuNet/SFace com sinal auxiliar MiniFASNet. O cliente captura a selfie em `/identidade/<token>` (link de 30 min, uso único, um por proposta, gerado por operador com crédito ou dono/equipe da unidade); o servidor compara e grava só números (os quadros não são guardados), com comparação, qualidade e sinal anti-spoofing separados e inconclusivo quando falta evidência; o cliente nunca vê o veredito e o resultado não decide crédito. Pendências: teste físico anti-spoofing (foto impressa, tela, replay, câmeras), calibração dos limiares, precisão do OCR em extratos reais. Histórico do plano (anterior à implementação): Medição da VPS em 14/11/2026 (2 vCPU, swap 2,9/4 GB em uso, 2,2 GB de RAM livres) desaconselha PaddleOCR com paddlepaddle; o plano usa RapidOCR/ONNX e YuNet/SFace/MiniFASNet em worker isolado (docs/qa/2026-11-14-capacidade-pagamento.md). Texto nativo de PDF já é lido sem OCR. A estrutura de estados existe (`application_identity_checks`); sem componente ligado, o painel mostra "Não configurada"; passkey/biometria do aparelho no login não é reconhecimento facial. Decisão do usuário: biometria e OCR open source auto-hospedados na infraestrutura atual, sem serviço pago: texto nativo de PDF primeiro; PaddleOCR (Apache-2.0) só onde necessário; OpenCV YuNet (MIT) + SFace (Apache-2.0) para comparar selfie e documento 1:1; MiniFASNet (Silent-Face-Anti-Spoofing, Apache-2.0) só como sinal auxiliar contra foto/tela. Comparação facial, sinal anti-spoofing e prova de vida homologada são coisas distintas: nada disso vale como prova de vida nem prevenção a deepfake/injeção sem avaliação real (foto impressa, tela, replay, troca de sessão, upload falso, luz/câmera). Não usar pesos InsightFace (licença não comercial); fixar versão/hash e conferir a licença dos pesos; medir CPU/RAM/latência e limitar fila na VPS compartilhada (somente projeto crediario) antes de hospedar; resultado nunca decide sozinho nem infere aparência/idade/gênero; manter revisão humana e estado inconclusivo. Biometria é dado sensível: exige base legal validada, aviso ao titular, retenção mínima e callback autenticado antes de ligar.

- **Asaas (2026-11-09)**: integrar emissão de boletos, Pix e baixa automática. Asaas também será o único provedor das antecipações às lojas (envio individual ou agrupado por dia, que só adia o envio). Implementação preparada; a ativação e homologação reais dependem da conta aprovada e das credenciais. Não há fallback para o banco anterior.

- **Tarifas do Asaas**: são custo da CredMaisPay. Não são descontadas da antecipação da loja nem acrescentadas à dívida do cliente. O cálculo usa o valor bruto recebido; a tarifa reduz o resultado da CredMaisPay.
- **Baixa manual**: o valor recebido fica entre a parcela e a parcela mais multa e juros calculados para a data do pagamento. Excedente é bloqueado; qualquer ajuste a maior é registrado fora do sistema.
- **Retenção de documentos**: a migration `202611060127_document_retention.sql` desativa a exclusão automática legada de 90 dias. A remoção exige política configurada e lote aprovado por administrador. O cron de retenção processa somente esses lotes e confirma a remoção no Storage antes de concluir o trabalho. Casos protegidos pelas regras do banco permanecem preservados.

## Requisitos

- Dinheiro em centavos, percentuais em basis points.
- Isolamento entre lojas por RLS; documentos em bucket privado com auditoria.
- Decisão de crédito humana (aprovação automática opcional, desligada por padrão). IA e bureau são apoio, não decisores.
- Interface em português do Brasil, painéis separados por host.

## Decisões técnicas

Next.js 16 + Supabase auto-hospedado em VPS (Easypanel), imagem Docker gerada pelo GitHub Actions. Integrações: Anthropic/OpenAI (parecer), ecredpro (bureau), Resend (e-mail), Evolution API (WhatsApp), Asaas (boletos, Pix, webhook e antecipações), Web Push e WebAuthn. Detalhes de execução e produção em `AGENTS.md`.

## Pendências e decisões em aberto

- Concluir a homologação de Pix, boleto, cartão, baixa automática e antecipações pelo Asaas. Em 12/11/2026, a integração estava ativa em produção, com cobranças de teste de R$ 5,00 emitidas e WhatsApp conectado. Um comprovante bancário corresponde ao boleto de teste, ainda pendente de compensação na consulta. Emissão não comprova recebimento, baixa ou transferência.
- Multa e juros por atraso: modelados no sistema, mas a aplicação no boleto depende do banco.
- A conta Asaas está aprovada e as credenciais configuradas na VPS; a situação bancária foi retornada como pendente e o saldo estava negativo na consulta de 12/11/2026. Conferir recebimento, webhook, saldo e destino antes de concluir a homologação de repasses. Sem ativação válida, os fluxos continuam indisponíveis. Instruções em `docs/integrations/asaas.md`.
- Retenção: confirmar os prazos de anexos do app, documentos, aprovações expiradas e propostas recusadas antes de configurar a política. A presença da migration 127 no repositório não comprova sua aplicação em produção.
- Fila de análise usa busca, contagens e paginação no banco (`operator_analysis_queue`), em páginas de 40; não depende de carregar 3.000 propostas na memória do servidor.
- Cobrança: o sistema reserva o envio por venda, canal e dia antes de mandar a mensagem (`claim_collection_send`), então não repete a mesma cobrança no dia. Um canal que falhou é liberado para nova tentativa; se o provedor entregar e depois der erro, pode haver reenvio.

## Manutenção

Atualize este documento quando objetivo, escopo, papéis ou regras mudarem. Regras de trabalho do agente ficam em `AGENTS.md`.
