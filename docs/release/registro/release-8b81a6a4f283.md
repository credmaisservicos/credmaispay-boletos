# Publicação 8b81a6a4f283 em 28/11/2026

A aplicação abre o PDF original de contrato pelo identificador da venda, depois de passar pela política de acesso e registrar a auditoria. A sessão do navegador consulta o conteúdo e o hash, e o servidor resolve a chave do objeto no bucket privado. PDFs antigos continuam sendo gerados pelo texto salvo.

A imagem sha256:afe7ccc776580d1f8f8b0ab48ef0fc839aa3cf67f1cc5937a0a11e98dbc29aff ficou ativa em homologação às 12h54min46s e em produção às 12h57min34s de Brasília. Passaram lint, build e 1.785 testes Node. Em homologação, Financeiro e a loja da venda receberam o PDF original com SHA-256 idêntico. A outra loja e a sessão anônima foram recusadas, os dois acessos permitidos tiveram auditoria e os dados sintéticos foram retirados. Os dois ambientes retomaram os agendadores, receberam o mesmo commit e conservaram o rollback compacto. [Revogação posterior da chave](release-b2599c39036d.md)
