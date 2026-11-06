# Revisão de Configurações

## Pedido

Revisar e ajustar Configurações antes de seguir para outro módulo. Preservar cores claras, regras financeiras, dados e permissões. Publicar ao concluir, conforme autorização contínua do usuário.

## Achados e correções

- Bloquear formulários quando falhar a leitura das configurações; oferecer nova tentativa sem exibir valores padrão como dados reais.
- Confirmar administrador também nas ações de adicionar/remover feriados.
- Rejeitar avisos longos e datas preenchidas inválidas; rejeitar listas de consultas inválidas ou acima do limite existente de 15 itens.
- Filtrar diferenças válidas no histórico, evitando registros duplicados sem valores anterior/novo.
- Oferecer busca no submenu e limitar a altura do menu aberto no celular.
- Mostrar andamento e impedir reenvio enquanto o formulário salva.
- Avisar sobre edições pendentes ao navegar e ao salvar outro formulário na mesma página. Manter rascunho apenas na memória da aba, separado por operador, com recuperação explícita e limpeza em ambas as saídas globais.
- Associar instruções aos campos e explicitar limites nos textos de ajuda.

## Conferência

- [x] Revisão independente do diff.
- [x] Lint, tipos e build.
- [x] Prévia local em desktop/celular e conferência da navegação/proteção de edição, sem enviar operações financeiras.

Publicação: CI, artefato do mesmo commit, rollback e saúde pública. Comprovante em `.superpowers/settings-audit-deploy-20261106/release.json` ao finalizar.

## Limites e evidências locais

- Voltar/Avançar do navegador pode não ser cancelável; o rascunho continua disponível ao retornar à seção. Navegação cancelável, links e fechamento recebem aviso. Fechar a aba ou sair da conta limpa a memória.
- O catálogo da demonstração é vazio. A conferência do aviso entre formulários simulou o estado editado do segundo formulário; o POST da observação de andamento foi interrompido antes de chegar ao servidor.
- Em 390px não houve excesso de largura; menu aberto ficou limitado a 520px. Edição de taxa foi recuperada após Voltar, com `dirty=true`; busca sem acento encontrou Cobrança; botão pendente ficou `disabled=true` e `aria-busy=true`.

Sem migrations, novas dependências ou execução da suíte de testes.
