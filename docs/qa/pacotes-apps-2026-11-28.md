# Pacotes de Loja e Cliente em 28/11/2026

## Android

O Bubblewrap 1.27.0 gerou os dois projetos em diretórios temporários. A manutenção pública devolve HTTP 503 no manifesto de produção. A geração usou os manifestos públicos de homologação e os ícones com SHA-256 igual ao repositório. AAPT confirmou o domínio de produção e as rotas esperadas no APK compilado.

Gradle 8.11.1 gerou APK e AAB de release sem assinatura. Ambos os APKs têm alvo Android 36. As permissões encontradas foram POST_NOTIFICATIONS e a permissão interna do receptor dinâmico de cada pacote. As verificações não encontraram permissões nativas de contatos, mídia, localização ou chamadas. Os manifestos do repositório mantêm os IDs e a versão base.

| App e formato | SHA-256 |
| --- | --- |
| Loja APK | 67e470b0f8d2a7c3a3eda0e9b373abf65a93c5ee28d3ea5a2f60c17a34248439 |
| Loja AAB | 722159b0cb64ceb1e3f582e588ef81fa5e760792130bf123281739ceb1df03b5 |
| Cliente APK | 45e0e3c8828b77034dbe49d4436349fa720d0627334a6b824a42c16c4157b35e |
| Cliente AAB | 91db969343742bb40176e77f4173f3a0c47448d90d254f01465f050a824f6c68 |

A distribuição exige conferir no Play Console o próximo versionCode e o certificado Play App Signing de cada pacote. A trilha física continua no roteiro de homologação Android. [Roteiro e configuração](../../apps/android/README.md)

## Windows

O PWABuilder gerou MSIX e MSIXBundle sem assinatura para o painel Loja de homologação. MakeAppx confirmou os dois arquivos e o manifesto vincula a identidade de teste CredMaisPay.LojaQA à rota de homologação /loja. O hash do MSIX é eb0c2612083a45705e5c3ecf9f744d1d56a4c3dcd8a968cb75ab15539a92a674. O hash do MSIXBundle é 1662b18d61be69de2555390ed341fb463c02d599d643ea2fef216f6c8c9fbcaf. [PWABuilder para a Microsoft Store](https://learn.microsoft.com/en-us/microsoft-edge/progressive-web-apps/how-to/microsoft-store)

No computador do balcão autorizado, valide o hash e a assinatura do pacote de distribuição. A identidade Publisher no manifesto precisa corresponder ao certificado usado para assinar. Execute o comando abaixo no perfil Windows que vai usar o painel. Confira depois a identidade instalada com Get-AppxPackage e abra o atalho da Loja para validar o login. [Instalação com Add-AppxPackage](https://learn.microsoft.com/en-us/powershell/module/appx/add-appxpackage)

    powershell.exe -NoProfile -NonInteractive -Command "Add-AppxPackage -Path 'C:\Pacotes\CredMaisPay.Loja.msix' -ErrorAction Stop"

O certificado da empresa ou a identidade registrada na Microsoft Store, o pacote de produção e o ensaio de instalação continuam pendentes.
