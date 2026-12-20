# Padrão de botões e hierarquia (ERP)

A cor do botão diz o que ele faz. A intenção vem do texto do botão (`src/components/erp/button-intents.ts`), aplicada por `ButtonColors` em todos os painéis; as cores ficam em `src/components/erp/button-colors.css`.

| Cor | Intenção (`data-intent`) | Começa com |
|---|---|---|
| Azul cheio | principal / avançar (sem intenção) | Analisar, Pegar próxima, Salvar, Continuar, Pesquisar |
| Verde | `approve` | Aprovar, Concluir, Confirmar, Dar baixa, Registrar pagamento, Liberar, Ativar, Pagar |
| Vermelho | `danger` | Recusar, Excluir, Cancelar, Desfazer, Remover, Bloquear, Estornar, Descartar, Revogar |
| Âmbar | `pending` | Pendência, Pedir, Solicitar, Adiar, Lembrar, Pausar, Retomar, Promessa, +1 dia, Segunda, Amanhã |
| Verde-azulado | `contact` | Cobrar, Enviar, WhatsApp, Ligar, Abrir conversa, Lembrete, Responder, Negociar |
| Roxo | `assign` | Assumir, Atribuir, Pegar para mim, Transferir |
| Cinza-escuro (contorno) | `file` | Exportar, Imprimir, Baixar, Extrato, Relatório, 2ª via, Emitir |
| Azul (contorno) | `navigate` | Abrir, Ver, Prévia, Voltar, Mais, Filtros, Detalhes, Histórico, Eventos, setas de período (← Mês anterior, Próximo mês →) e nomes de telas (Financeiro, Conciliação, Saúde, Cobrança de hoje) |

Botão principal da tela fica cheio na cor da intenção; botão secundário, menu e bloco da faixa de ações ficam com contorno e fundo claro da mesma cor. Para fixar uma cor manualmente, use `data-intent` e `data-intent-locked` no elemento.

Hierarquia: 1) título da tela (azul-marinho, 17 px); 2) título de quadro com barra azul à esquerda; 3) números dos indicadores em destaque; 4) rótulos em maiúsculas pequenas e textos de apoio em cinza.

Ação destrutiva repetida em cada linha ou cartão (por exemplo, Excluir numa lista de tarefas) fica com contorno vermelho e só preenche ao passar o mouse; a confirmação dentro do diálogo continua cheia.
