# Cliente mobile — implementação

**Objetivo:** executar a proposta aprovada pelo usuário: início compacto, pagamentos organizados, busca de compras, conta agrupada, resumo mensal e lembretes configuráveis.

**Arquitetura:** reutilizar sessão/RPCs e cartões de pagamento no servidor. Filtros compartilháveis na URL. Preferência de antecedência do push persistida no banco, com migration local e autorização pelo token do cliente.

**Restrições:** preservar alterações locais, autenticação, documentos autorizados e valores em centavos. Sem publicar, migrar produção ou atualizar dependências. Não adicionar/rodar testes sem solicitação, conforme instrução do ambiente. Revisão estática e compilação necessária ao preview. Manter a mesma pasta e guia local solicitadas pelo usuário.

## Tarefas

- [x] Navegação: Início, Pagamentos, Compras, Conta; cabeçalho com avisos e ocultar valores. Preferências visuais e sair em Conta, preservando acessibilidade.
- [x] Início: parcela prioritária com acesso direto, quatro atalhos, pendências/atendimento, resumo mensal e compras compactas. Remover lista completa de pagamentos da inicial, preservando ofertas e contratos.
- [x] Pagamentos: filtros Em atraso/A vencer/Pagos; detalhes por parcela usando PayCard; histórico/recibos antes de estatísticas, manter calendário e filtros existentes.
- [x] Compras: busca por produto/loja, estados vazios e classificações corretas incluindo entradas e acordos.
- [x] Lembretes (frente independente): preferência persistente de 1, 3 ou 7 dias no push; manter dia do vencimento. RPCs com token validado, defaults compatíveis e indisponibilidade explícita sem migration. Nenhuma alteração no cron financeiro de WhatsApp/e-mail.
- [x] Estilo mobile: fundo claro, azul de marca, tipografia legível, estados escuro/contraste, foco, áreas de toque e safe areas.
- [x] Integrar e revisar as alterações; iniciar a prévia local, mantendo a guia existente.

## Revisão

Considerar ausência de compras, muitas parcelas atrasadas, entradas/acordos em aberto, comprovantes pendentes, fonte ampliada, sessão de demonstração e banco sem migration. Valores pagos refletem data real do pagamento; valores a vencer do mês incluem apenas abertos com vencimento no mês atual. Atrasos de meses anteriores ficam separados.

## Ampliação aprovada durante a execução

- [x] Aplicar a mesma direção visual ao app das lojas, com navegação própria, dashboard e estilos globais limitados a `.store-shell`. Referências: https://developer.apple.com/design/ e https://developer.apple.com/design/resources/.
- [x] Ocultar instalação nos apps da Play Store, TWA/WebView e PWA instalado. Continuar oferecendo instalação no navegador compatível; manter registro do service worker independente do botão.

## Registro

Cliente e lembretes implementados. Revisão estática independente identificou e foram corrigidos: estado de Pix reutilizado entre parcelas (key por parcela), confirmação/recibo após baixa, contraste dark e grade com fonte ampliada em 360px. Tipos e lint do cliente passaram. Migration 118 criada, não aplicada. Nenhuma alteração publicada.

Conclusão local: cliente e loja respondem HTTP 200 na porta 3111. Tipos e lint dos arquivos alterados passaram. A extensão do navegador não permitiu captura visual; não foi possível confirmar o resultado por screenshot. Os lembretes dependem da aplicação da migration 118. Nenhuma publicação nem geração de APK/AAB realizada.


## Publicação autorizada

Em 5 de novembro de 2026, o usuário autorizou enviar os apps atualizados após concluir as alterações. Os pacotes existentes em Documents/credmaispay-android são TWA (cliente e loja), versão 1.0.0, e carregam crediario.sejacredmais.com. As mudanças atuais são web, portanto serão publicadas no servidor utilizado pelos apps. Os dois envios já aparecem em análise no Play Console. Processo: imagem do mesmo commit pelo GitHub Actions, backup do banco, migration 118, tag de rollback e reinício sem build no VPS.
