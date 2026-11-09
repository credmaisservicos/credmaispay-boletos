# Isolamento do rascunho local e continuidade das fichas

**Objetivo:** não oferecer dados de outra conta no rascunho do navegador e manter a lista de fichas acessível com origens livres ou parâmetros repetidos.

**Escopo:** `src/components/application-form.tsx`, `src/app/loja/solicitacoes/nova/page.tsx`, `src/app/loja/fichas/page.tsx` e testes. Sem migration Postgres, dependência, regra financeira ou alteração visual.

## Contratos

- A chave atual `credmaispay-ficha-rascunho` não identifica loja nem usuário. O novo namespace `v2` usa loja e usuário da sessão nativa e a origem efetivamente carregada (nova ficha, cliente, ficha recebida ou solicitação retomada ou consulta rápida por CPF). O CPF usa SHA-256 com o contexto autenticado e não aparece por extenso na chave.
- A identidade React do formulário acompanha a chave. Trocar conta ou cadastro não conserva o estado do cliente anterior.
- Leitura, salvamento, descarte e limpeza do envio usam a mesma chave delimitada. Expiração de 24 horas e consentimento desmarcado na recuperação permanecem.
- A chave antiga não é copiada nem apagada: não há como provar quem é seu dono. Rascunhos antigos sem identificação deixam de ser oferecidos automaticamente. Rollback preserva ambas as versões; não há contração destrutiva nesta etapa.
- Chaves não são autorização: ações continuam usando sessão, papel e RLS. Nenhum identificador da URL determina o dono do rascunho.
- `origem` repetida na URL é ignorada. Origem livre como `__proto__` ou `constructor` é texto, nunca propriedade herdada renderizada como objeto/função.

## Execução

- [x] Reproduzir no componente real a oferta de rascunho de outra conta; testar conservação dos dados legados.
- [x] Passar chave autenticada e contexto ao formulário, isolando todas as operações locais e sua identidade React.
- [x] Cobrir recuperação própria, conta/loja/origem diferentes, expiração, descarte e Storage indisponível.
- [x] Reproduzir e corrigir filtros de origem repetidos e rótulos herdados na lista de fichas.
- [x] 12 regressões novas, 110 testes totais, lint e tipos aprovados; revisão independente e correção do achado sobre consulta por CPF.
- [ ] Sincronização com main; build CI do commit exato, rollback e saúde.

## Referências e validação

Ponytail full, correção pontual e orientação de migração compatível: mapear leitores/escritores, preservar dados e não migrar propriedade desconhecida. React: regra local `client-localstorage-schema.md`. Interface existente mantida; sem novo layout ou CSS. Sem WSL ou Docker local. Testes com memória/DOM isolados; nenhuma conta ou ficha real será alterada.

Evidências e recibo posterior ao commit: `.superpowers/store-draft-scope-20261108/`.