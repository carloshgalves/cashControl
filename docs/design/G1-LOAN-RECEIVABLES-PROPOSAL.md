# G1 — Proposta visual para aprovação

**Issue:** [#29](https://github.com/carloshgalves/cashControl/issues/29) · SPEC-007 · DEC-010/contrato de empréstimos · ADR-0001. Backend integrado (PR #51). Proposta de interface, ainda não implementada no aplicativo.

## Navegação e apresentação

Uma seção **Valores a receber** na navegação principal, com o mesmo sistema visual do cashControl. O painel apresenta:
- Principal em aberto (soma de `outstandingCents`), principal vencido (data civil local posterior ao vencimento e saldo positivo) e saldo atual em contas, em indicadores independentes.
- Lista de empréstimos com filtros Todos, Em aberto, Atrasados e Quitados, ordenada por vencimento.
- Detalhe: devedor, descrição, principal entregue, devolvido, remanescente, datas, conta de origem, progresso e histórico de devoluções, com conta receptora e data efetiva. Atraso é um estado de apresentação derivado; não altera a dívida. Pagamentos históricos preservados.
- No mobile, lista e detalhe empilhados, sem rolagem horizontal. Não misturar empréstimos concedidos com dívidas próprias, que pertencem à etapa G2.

## Formulário A — Registrar empréstimo concedido

Campos: pessoa, descrição, principal entregue, conta de origem, data da concessão e vencimento. Exigir conta própria e saldo suficiente nessa conta, não no patrimônio total. Mostrar impacto: caixa − principal, principal a receber + principal, renda/despesa de consumo inalteradas. Só confirmar dinheiro efetivamente entregue.

## Formulário B — Registrar devolução de principal

Disponível quando o saldo a receber é positivo. Valor efetivamente recebido, conta receptora, data efetiva. Limite: saldo a receber atualizado pelo servidor; data não anterior à concessão. Mostrar caixa + recebimento, principal a receber − recebimento, renda inalterada. Histórico preservado quando quitado. Não inferir juros, taxas, parcelas futuras ou cobranças automáticas.

## Contrato técnico existente

- GET/POST `/api/loans`; POST com `idempotencyKey, borrower, title, sourceAccountId, principal, lentOn, dueOn` (confirmar nomes exatos no handler antes de implementar).
- GET `/api/loans/:loanId`; GET/POST `/api/loans/:loanId/repayments`. POST com conta receptora, valor, data efetiva e chave idempotente, conforme contrato existente.
- Reusar `request`, `allPages`, `money`, `parseAmount`, sessão autenticada, layout e controles de diálogo existentes. Centavos inteiros; total exato ou falha explícita. Triggers persistidos continuam sendo autoridade final. Não confirmar antes de 2xx; preservar chave em retry idêntico, bloquear duplo envio, refazer snapshot e histórico, limpar estados no logout/401.
- Sem novos modelos de juros, calendário de parcelas, dados reais ou integração bancária. Não prometer funcionalidades além da API atual.

## Aceite e revisão

1. Saldo inicial R$1.000; concessão R$500 → saldo R$500 e principal a receber R$500, sem renda/despesa de consumo.
2. Devoluções efetivas de R$250 + R$250 → principal R$250 e R$0; saldo R$750 e R$1.000; histórico permanece.
3. Vencimento passado com principal pendente aparece em Atrasados; quitação remove o atraso sem excluir o histórico.
4. Valor excessivo, conta sem saldo, data anterior à concessão e dupla submissão não produzem lançamento indevido.
5. Desktop e 390px, foco de diálogo, Escape, loading/error, vazio, titular A/B, replay e sessão expirada.
6. CI local com Better Auth/D1/Chromium, regressões do MVP e revisão adversarial. Não confundir com homologação hospedada.

**Gate ADR-0001:** aguardar aceite visual explícito do painel e dos dois formulários antes de implementar a UI de produção. A prévia interativa entregue no chat é demonstrativa e não usa rede nem persistência.
