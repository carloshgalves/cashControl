# B5 — Proposta visual para aprovação (não implementada)
 
Issue [#15](https://github.com/carloshgalves/cashControl/issues/15) · DEC-002 · ADR-0001. 
**Estado:** proposta de interação, não aprovação de UI. Backend já integrado.
 
## A. Cancelar compromisso
 
Ponto de entrada: detalhes de uma obrigação na Trilha financeira, Agenda ou Panorama. Ações secundárias junto de “Registrar pagamento”. Exibir “Cancelar obrigação” somente se a obrigação estiver aberta, sem pagamentos históricos, sem retenção confirmada e sem substituição por renegociação. A decisão final é do backend; o saldo líquido zero não prova ausência de pagamentos. Se elegibilidade não estiver demonstrada, não disponibilizar a ação.
 
```text
┌─ Cancelar obrigação ──────────────────────── × ┐
│ Internet residencial                            │
│ Vencimento: 20/12/2026         Em aberto        │
│ Valor original                       R$ 100,00  │
│ Pagamentos confirmados                 R$ 0,00  │
│                                                 │
│ Data do cancelamento    [ 30/11/2026 ]           │
│ Motivo (opcional)       [ Serviço cancelado  ]   │
│                                                 │
│ Efeito da confirmação                           │
│ Compromissos pendentes                −R$ 100,00 │
│ Saldo em contas                         R$ 0,00  │
│ O registro e o motivo permanecem no histórico.  │
│                                                 │
│ [Voltar]                  [Confirmar cancelamento]│
└─────────────────────────────────────────────────┘
```
 
## B. Registrar reembolso recebido
 
Ponto de entrada: movimento de despesa efetivamente pago, na tela Movimentos ou na Trilha. Não oferecer em entradas, transferências próprias, principal de empréstimos, pagamentos de cartão ou parcelas de renegociação cuja devolução é bloqueada pelo contrato. Confirmar a origem elegível no backend, e apresentar histórico de reembolsos.
 
```text
┌─ Registrar reembolso recebido ───────────── × ┐
│ Compra de material                             │
│ Despesa original                     R$ 150,00  │
│ Já devolvido                          R$ 30,00  │
│ Disponível para devolver             R$ 120,00  │
│                                                 │
│ Valor recebido           [ R$ 50,00        ]    │
│ Conta que recebeu        [ Carteira       ▼ ]   │
│ Meio de recebimento      [ Pix            ▼ ]   │
│ Data efetiva             [ 30/11/2026      ]    │
│ Motivo (opcional)        [ Devolução parcial ]   │
│                                                 │
│ Efeito após confirmação                         │
│ Saldo em contas                      +R$ 50,00  │
│ Ainda reembolsável                    R$ 70,00  │
│ Receita de trabalho                    R$ 0,00  │
│                                                 │
│ [Voltar]            [Confirmar valor recebido]   │
└─────────────────────────────────────────────────┘
```
 
Quando a despesa é uma baixa de obrigação, explicar que a devolução reduz o pagamento líquido e pode reabrir a pendência; exemplo: R$100 de obrigação, R$80 pagos, R$30 devolvidos → R$50 pagos líquidos, R$50 pendentes. Não cancelar automaticamente a obrigação. Não registrar devoluções apenas prometidas.
 
## C. Estados e acessibilidade
 
- Preservar a identidade visual atual: fundo marfim, verde escuro, tipografia serifada para títulos e formulários existentes. Desktop: modal de largura limitada; mobile: formulário rolável em tela de 390px, com confirmação visível, foco contido e retorno de foco.
- Preencher data civil local e exigir valor em centavos, conta própria e meio real. Nunca inferir o método do pagamento original. Motivo opcional.
- Durante envio, impedir clique duplicado, manter a mesma chave idempotente ao repetir a mesma solicitação, não confirmar antes de resposta 2xx. Em conflito, recarregar valores e apresentar a explicação; após sucesso, atualizar painel, histórico, alertas e relatórios. Não fazer atualização otimista de caixa.
- Reembolso parcial/total, limite excedido, registro inelegível, sessão expirada, concorrência, replay, mobile, ausência de contas, restauração de foco, isolamento A/B e dinheiro exato serão critérios do futuro E2E.
 
## D. Contratos existentes
- GET /api/obligations/:id e GET /api/obligations/:id/payments; POST /api/obligations/:id/cancel: idempotencyKey, canceledOn, reason.
- GET /api/refunds?originalMovementId=...; POST /api/refunds: idempotencyKey, originalMovementId, accountId, amount, method, refundedOn, reason.
- Um contrato de leitura explícito de elegibilidade pode ser necessário para evitar ações visualmente habilitadas em obrigações renegociadas, descontadas em folha ou já pagas/reembolsadas. Não deduzir elegibilidade apenas de paidCents ou direction. Revisar as restrições vigentes no schema antes da implementação.
 
**Decisão solicitada:** aprovar ou ajustar a localização das ações e os dois modais. Só depois implementar a UI de produção. 
