# Termo do cliente e tela de aceite

## Escopo confirmado

CredMaisPay/Ágil é a credora. A loja vende o produto. Melhorar documento e leitura no celular, preservando valores, identificação, consentimento explícito, hash e contratos já aceitos. Sem novos pagamentos ou aceite em nome do cliente.

## Direção visual

Referência principal: identidade existente da CredMaisPay (azul para ações, branco para leitura, texto escuro). Orientações locais do Refero: tipografia neutra, hierarquia clara, ações descritivas e alvos de 44 px. Refero ao vivo indisponível por assinatura. PDF A4 com marca, títulos, separação de cláusulas, páginas e situação do aceite. Na tela: resumo, texto integral legível, download e confirmação pessoal.

## Execução

- [x] Testar resumo sem promessa de Pix, falha de conexão do aceite e PDF que preserva o texto e os dados de assinatura.
- [x] Criar migration 182: nova versão do modelo com os papéis confirmados; corrigir endereço ausente e separar vencimentos por linha. Não atualizar contratos existentes.
- [x] Corrigir a regeneração de pendentes na migration 183 após reproduzir o conflito com o trigger de imutabilidade; preservar ID, autorização e documentos aceitos.
- [x] Melhorar a apresentação do PDF em `src/lib/pdf.ts` e `src/lib/contracts/pdf.ts`, mantendo o modo dos demais documentos.
- [x] Compartilhar apresentação do texto integral entre portal e app; ajustar o resumo, formulário e estados de erro, sem alterar as RPCs de aceite.
- [x] Validar testes Node, lint, tipos, build, migration com rollback e renderização do PDF/telas móveis.
- [ ] Revisão independente da alteração. Publicar imagem do mesmo commit via GitHub Actions, com rollback e saúde.
- [ ] Aplicar migration após backup, regenerar somente o contrato de homologação ainda pendente e conferir o PDF e link públicos.

## Verificações importantes

O texto integral não pode ser truncado ou alterado na apresentação. A nova versão não pode reescrever contratos aceitos. Falha de rede deve permitir nova tentativa sem registrar aceite. Parcelamento com centavos diferentes deve informar a variação. Não exibir URL de cartão como código Pix. Os dados de teste não podem produzir aprovação de repasse além do limite autorizado.
