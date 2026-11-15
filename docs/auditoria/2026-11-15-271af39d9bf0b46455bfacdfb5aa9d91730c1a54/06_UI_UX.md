# UI/UX e telas

## Cobertura possível

Foi feita inspeção estática de rotas, páginas, componentes, proxy, headers e ações. O inventário encontrou 207 páginas e os grupos de operador, loja, cliente, rua, unidades, portal e captura de identidade.

Controles visíveis no código:

- separação de hosts/painéis no `src/proxy.ts`;
- demo/preview com gravações bloqueadas e fixtures explícitas;
- páginas sensíveis com `no-store`, `no-referrer` ou `noindex` quando aplicável;
- rotas de documentos privados com autorização, auditoria e URL curta;
- destinos de navegação examinados apontam para páginas/handlers existentes;
- nenhum stub inequívoco de link `#` ou TODO funcional foi confirmado na busca estática.

## Não verificado

O navegador não foi executado porque `pnpm.cmd dev` falhou antes de criar o processo com `spawn EPERM`. Portanto, não há conclusão sobre:

- fluxo visual completo de login, seleção de unidade, proposta, análise, venda, contrato e pagamento;
- teclado, foco, leitores de tela, contraste, responsividade e zoom;
- mensagens de erro, loading, retry, estado vazio e prevenção de duplo submit;
- console/network errors, cookies efetivos e separação real por host;
- navegação em cliente móvel e captura de câmera;
- inconsistências entre preview e backend.

Esses pontos devem ser executados em ambiente local/QA que permita iniciar o servidor, preferencialmente com dados sintéticos e sem produção.
