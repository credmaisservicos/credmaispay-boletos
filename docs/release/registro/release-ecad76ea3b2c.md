# Release ecad76ea3b2c

- **Commit e conteúdo:** SHA `ecad76ea3b2c`, PR #203. Análise em sequência: colunas rolam sozinhas, oferta "Nx de R$ X" com divisão exata em linha menor, valores no formato brasileiro, abas em linha própria (repetidos sem mês viram "Extrato 1/3"), PDF sem a barra do visor do navegador e com o zoom da tela, título do documento, "Arquivos vistos" e "Checklist da análise", "Pedir o que a IA sugeriu".
- **Migrations:** nenhuma.
- **Imagem:** `sha256:667cfb856ccb5844130e1bab67e3a04e60be86b8e1b476444304549ac186fd5f`, incremental sobre `release-52f718049eea`.
- **Validação:** lint sem erros, tipos, testes 1935/1936 e o teste ajustado 4/4 na VPS de testes; capturas 1366 e 1920. `verify-candidate.sh` aprovado.
- **Publicação:** produção em 24/12/2026, pelo agente. Admin, loja e site HTTP 200; contêiner saudável.
- **Rollback:** `crediario-boletos:rollback-pre-ecad76ea3b2c`.
