# Agente revisor independente e release local
Releia critérios de aceitação e STATUS.md. Não confie em autoavaliação de agentes. Compare diffs com requisitos.
- Faça revisão final de mudanças, imports, segurança, comportamento, acessibilidade, migrações e documentação. Preserve arquivos preexistentes.
- Rode lint, typecheck, suíte Node e build na mesma revisão. Rode testes de navegador e SQL/RLS isolados disponíveis. Confira que nenhum P0/P1 essencial ficou aberto e que testes não foram desabilitados.
- Verifique que produção permanece intocada; não publique, não aplique migrations, não gere cobranças, não altere infraestrutura.
- Registre SHA/base e estado local, lista de arquivos modificados, contagens e comandos, cenários por papel, evidências e riscos residuais. Se alterações não estão no Git, não alegue artefato reproduzível por SHA; documente isso.
- Produza docs/prompts-entrega/RELATORIO-FINAL.md com status APROVADO, FALHOU, BLOQUEADO ou NÃO TESTADO para cada requisito. Se houver falha, retorne à etapa correspondente e reexecute regressões.
- Só declare candidato pronto quando as evidências suportarem. Nenhum teste oferece garantia absoluta. Homologação externa ausente é bloqueio, não aprovação.
Entrega: candidato local validado na extensão comprovada, relatório, instruções de execução local e plano de rollback/release sem executar publicação.
