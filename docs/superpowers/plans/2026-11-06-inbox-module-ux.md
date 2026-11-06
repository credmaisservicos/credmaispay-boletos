# Caixa de entrada — organização e ações

**Objetivo:** corrigir espaçamento, organização, botões e funcionamento da Caixa de entrada, seguindo o módulo Lembretes.

**Referências:** layout atual, padrão visual validado em Lembretes e Web Interface Guidelines. Preservar cores, tema claro, sessão e permissões. Navegação usa links com aparência clara de botão; ações continuam protegidas nas áreas de destino.

- [x] Separar filtros, busca/ordenação e lista. Usar controles de pelo menos 44 px, cartões legíveis e ações visíveis também no celular.
- [x] Adicionar busca na lista carregada, ordenação e paginação de 30 itens, com estado na URL e preservação dos filtros.
- [x] Corrigir atalhos para suporte e lembretes; ajustar rótulos conforme o papel do operador. Não alterar decisões, regras financeiras nem permissões.
- [x] Tratar falhas parciais sem exibir falso estado de lista vazia; informar limites das fontes consultadas.
- [x] Validar lint, tipos, build, interface desktop/mobile, atalhos e revisão independente; sem suíte de testes ou gravações de produção.
- [ ] Publicar artefato do mesmo commit, com rollback e conferência de saúde.
