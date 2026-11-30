# A3 / SPEC-001 — Testes adversariais de isolamento transversal

**Issue:** [#10](https://github.com/carloshgalves/cashControl/issues/10) · **Natureza:** homologação automatizada de autorização e identidade em ambiente D1/Workerd **local descartável**, sem alterações na UI de produto.

## Alvo e premissas

O backend compartilha o mesmo controlador autenticado Better Auth entre todos os domínios financeiros, mas testes individuais por feature não detectam regressões em **fronteiras entre recursos**, **dados agregados**, **troca de sessão** ou **exportações**.

O ensaio A3 usa **duas identidades Better Auth reais (Alice/Bob)** e cria registros sintéticos com identificador reservado para Alice (conta, movimentação, obrigação, cartão, compra/fatura parcialmente paga, acordo G2, empréstimo G1, fonte de renda F3 e intenção de compra). Nenhum identificador é derivado do email em cabeçalhos, nem há acesso à API remota. Testes em SQLite in-memory complementam, mas não substituem, essa execução com sessão real e banco D1 local.

## Matriz de evidências

| Área | Exercício adversarial | Resultado esperado |
| --- | --- | --- |
| Sessão | Sem cookie, cookie fabricado, logout/revogação | HTTP 401 em leituras e operações sensíveis |
| IDOR horizontal | Leitura por ID de conta, movimento, obrigação, fatura, pagamentos, empréstimo, acordo, receita e intenção | Alice recebe 200; Bob 404 |
| Escalada por cabeçalho | `x-user-id`, `x-owner-id` maliciosos com cookie Bob | 404; nenhum dado de Alice |
| CRUD cruzado | Baixa de dívida, de fatura, de acordo, empréstimo, liquidação, reserva e lançamento com ID de Alice | Sem 2xx; saldo de Alice preservado |
| Dados agregados | Coleções, dashboard, alertas, timeline, planejamento, calendário | Bob continua sem linhas e com saldo zero; nenhuma marca privada |
| Cache | Alternância de quatro requisições Alice/Bob ao dashboard | Valores distintos e respostas `no-store` |
| F3 | POST potencial com fonte de renda alheia | 404; opt-in de Alice permanece só leitura |
| XLSX/PDF | Exportar com `accountId` alheio | 404; sem documento de Alice; exportação do próprio Bob com cache privado |
| CSRF | Origem externa em lançamento autenticado | 403, sem gasto ou movimentação |
| Navegador | Alice faz login, visualiza sua conta e sai; Bob entra, navega e recarrega a página em 390px | DOM não reaproveita a conta de Alice na sessão Bob, nem após recarregar em 390px |

O teste HTTP realiza 143 asserções na primeira versão; o ensaio de navegador complementa a matriz sem exigir telas ainda não aprovadas.

## Execução local

Com Node 22+, `npm ci`, `wrangler.toml` e `.dev.vars` **locais** com `ALLOW_SIGN_UP=true`, D1 configurado para ID fictício e todas as migrações aplicadas:

```sh
npm run typecheck
npm run ui:build
npm test
npm run ui:test

# Terminal 1: worker local na porta 8787
npx wrangler dev --local --ip 127.0.0.1 --port 8787 --config wrangler.toml
# Terminal 2: Vite preview local na porta 5173
npm run ui:preview
# Terminal 3:
npx playwright install --only-shell chromium
node scripts/a3-cross-domain-isolation.mjs
```

O workflow `.github/workflows/a3-cross-domain-isolation.yml` gera suas **próprias credenciais fictícias e temporárias**, restringe o D1 ao modo `--local` e não publica logs do Worker, dump, cookies, tokens ou dados pessoais reais como artefatos. Nenhuma credencial Cloudflare é usada.

## Revisão adversarial e escopo de conclusão

- A bateria precisa passar no **SHA exato** da PR; CI parcial ou em execução não equivale a homologação.
- Ao encontrar um 200 para ID de outro titular, vazamento em exportação, contaminação de dashboard ou erro de sessão, deve-se corrigir o contrato em vez de reduzir a severidade do teste ou aceitar a resposta.
- Não testar contra banco remoto nem usar sessões financeiras reais.
- A3 é **prova local de isolamento transversal no escopo coberto**, não garantia universal de segurança. Permanecem sem homologação: ambiente hospedado, variações operacionais de cache/proxy, provisionamento remoto, política de recuperação de conta e revisão de todos os futuros domínios.
- A3/#10, A2/#9 e A1/#8 permanecem **abertos** até seus demais critérios de homologação; não criar deploy ou aceitar dinheiro real por esta PR.

## Ciclo de revisão — navegador e limite de autenticação

- Primeira CI A3 com apenas API: 283 backend + 18 frontend e 143 verificações de autorização aprovadas.
- A primeira integração Playwright tentou um terceiro login de navegador ao final de dois logins na API e dois no navegador. O último clique ficou indisponível/expirou; esse comportamento não demonstra vazamento de dados entre sessões e pode estar relacionado à limitação de tentativas do Better Auth.
- A prova revisada conserva a transição essencial **Alice → logout → Bob** e adiciona **reload de Bob em viewport 390px**, verificando DOM e GET de contas; não executa um quinto login artificial que pode interferir no rate limit. A aprovação depende de novo CI verde no HEAD revisado.
