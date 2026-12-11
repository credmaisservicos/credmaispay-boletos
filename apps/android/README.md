# CredCompras no Android

Os manifestos preservam os IDs e rotas dos dois projetos Android existentes. O Cliente abre `/cliente/inicio`. A Loja abre `/loja` e usa a mesma origem para login e escolha de unidade. Os dois habilitam a delegação de notificações ao navegador. O projeto gerado fica em um diretório de build fora deste repositório.

O host configurado nos manifestos é `credcompras.com`. Enquanto o domínio estiver no sandbox, use os manifestos para validação interna. A publicação assinada depende da transferência do domínio e da associação de cada pacote em produção. [Migração de domínio](../../deploy/release/README.md#domínio-do-app-credcompras)

## Preparar o pacote

1. Copie o manifesto ao diretório de build. Use o Bubblewrap 1.27.0 com JDK e Android SDK compatíveis. A versão usa API 36 no projeto gerado. Confira o alvo no `app/build.gradle` e no pacote final. [Versões do Bubblewrap](https://github.com/GoogleChromeLabs/bubblewrap/releases), [API alvo da Google Play](https://developer.android.com/google/play/requirements/target-sdk)
2. Em uma atualização, confirme a versão publicada no Play Console. Mantenha o ID do pacote e use um código de versão superior ao último aceito. O valor que está no repositório é a referência da versão base.
3. Informe o caminho e o alias do keystore somente no diretório de build. Guarde a chave fora do Git e preserve a identidade de assinatura do pacote existente.
4. Gere o projeto com `bubblewrap update` e o pacote com `bubblewrap build`. Confira o manifesto final do Android para garantir que ele concede apenas as permissões necessárias. O código da TWA delega as notificações ao navegador. Contatos, mídia, localização e chamadas precisam permanecer fora das permissões nativas.

## Validar a origem da TWA

No ambiente autorizado, configure `ANDROID_CLIENTE_APP_SHA256` e `ANDROID_LOJA_APP_SHA256` com o SHA-256 do certificado de assinatura de cada aplicativo. Use o certificado **Play App Signing** quando o pacote vier da Google Play. Adicione à lista daquele aplicativo outro certificado apenas para uma distribuição que realmente use esse certificado. Separe os valores por vírgula. Ao adotar a configuração por pacote, atualize todos os aplicativos distribuídos nesse ambiente no mesmo deploy. `ANDROID_ADMIN_APP_SHA256` fica disponível para a instalação existente do operador. [Chrome · Certificados de assinatura para TWA](https://developer.chrome.com/docs/android/trusted-web-activity/android-for-web-devs)

O host de cada app precisa servir `/.well-known/assetlinks.json` em HTTPS com o ID do pacote e o certificado correto. Confira o JSON sem redirecionamentos e abra a TWA assinada para confirmar que a origem foi verificada. [Google · Formato de Digital Asset Links](https://developers.google.com/digital-asset-links/v1/statements)

## Evidências para o Play Console

Preencha as declarações dos dois aplicativos com as funções e o tratamento de dados que a versão distribuída realmente oferece. Confirme a classificação do produto e o papel da credora na D16. Se a política de empréstimo pessoal se aplicar, o anúncio precisa informar prazos, taxa anual máxima e exemplo do custo total. Verifique os planos vigentes, inclusive os que quitam em até 60 dias, e as restrições de acesso a dados sensíveis. Compare a coleta por câmera e anexos no aceite com a classificação antes de submeter o app. [Serviços financeiros](https://support.google.com/googleplay/android-developer/answer/9876821), [Declaração financeira](https://support.google.com/googleplay/android-developer/answer/13849271), [Segurança dos dados](https://support.google.com/googleplay/android-developer/answer/10787469), [Identificação da credora](../../docs/contratos/README.md#identificação-da-credora-e-publicação)

## Roteiro de homologação em aparelho real

Registre modelo, versão Android, versão do navegador, versão do pacote, ambiente e resultado. Rode em três aparelhos com versões e tamanhos de tela distintos. Use contas e operações de homologação.

| Fluxo | Resultado esperado |
| --- | --- |
| Entrada e dois fatores | Cada app abre sua área após entrar. O Cliente completa o código. O responsável da Loja entra na unidade selecionada. |
| Contrato e câmera | Abra contrato da conta de teste. Quando o piloto autorizado exigir identidade, permita e negue a câmera em execuções separadas. Teste nova tentativa e a retomada do aceite após a revisão. |
| Pagamento | Gere um Pix do sandbox, volte da tela do banco e confira a situação pelo mesmo identificador. |
| Notificação | Com autorização do dispositivo, receba o aviso de homologação e abra a parcela ou unidade indicada. |
| Sem conexão | Com o app previamente aberto online, desligue rede, abra uma tela do app e confira o aviso. Religue e faça nova tentativa. |
| Atualização | Atualize pela trilha de teste e confira a abertura, o contexto de conta e unidade e os links do pacote anterior. |

Pacotes assinados, declaração submetida e execução em aparelhos reais dependem da conta de publicação e da liberação de homologação.
