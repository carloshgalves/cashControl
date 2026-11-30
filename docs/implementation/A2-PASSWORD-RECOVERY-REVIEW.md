# A2 / SPEC-001 — Recuperação de senha e ciclo de vida da sessão

**Ticket:** [#9](https://github.com/carloshgalves/cashControl/issues/9). **Escopo:** backend e integração local. A interface de redefinição ainda depende de aprovação visual (ADR-0001); não há serviço de email real aprovado/configurado.

## Contrato implementado

- A recuperação é **desativada por padrão**. Exige `ENABLE_PASSWORD_RECOVERY=true` e a vinculação privada `PASSWORD_RECOVERY_MAILER`; sem ambos, o Worker retorna 404 às rotas de recuperação. O arquivo de configuração de exemplo não ativa o fluxo.
- A biblioteca Better Auth (versão fixada no lockfile) gera e valida os tokens, verifica validade, armazena o hash da senha e revoga sessões anteriores após a redefinição. Não há geração de credenciais ou hashing caseiro. Validade de token: 900 segundos; limitação de frequência de solicitações e redefinições: 5/minuto por chave de rate limiting da biblioteca.
- `POST /api/auth/request-password-reset` recebe email e redirectTo de mesma origem. O serviço privado recebe somente `{to,kind:"password_reset",url}` via binding. O endereço enviado é sempre criado pelo servidor em sua origem configurada: `/reset-password#token=...`. Não usa o destino fornecido pelo solicitante para enviar o link. O token está no fragmento, não no query string.
- A entrega é desacoplada da resposta pública via `ExecutionContext.waitUntil`. Falhas produzem apenas aviso genérico `RECOVERY_DELIVERY_FAILED`; não são impressos email, link ou token. A API não devolve token, não confirma a entrega nem deve revelar se o email existe.
- A tela futura lerá o fragmento, removerá imediatamente o token da URL sem navegação e enviará `{token,newPassword}` ao endpoint nativo `POST /api/auth/reset-password`. Sem armazenamento em localStorage, analytics, links externos ou logs. Nenhuma tela nova foi implementada.

## Limites da integração de entrega

A vinculação privada deve implementar `fetch(Request)` e aceitar POST no endereço lógico `https://recovery-mail.internal/send`. A chamada usa a vinculação interna do Worker, não um URL de serviço fornecido pelo cliente. O destinatário deriva da identidade devolvida pelo Better Auth. A resposta do serviço deve ser 2xx somente quando a entrega tiver sido aceita para processamento; o serviço de email, sua identidade, retries, autenticação entre serviços, monitoramento, quotas e política de privacidade ainda requerem homologação operacional.

**Não habilitar em produção antes de** aprovar tela e provedor de email, validar a titularidade dos endereços de cadastro e recuperação, SPF/DKIM/DMARC quando aplicáveis, política de recuperação, rate limit no proxy hospedado, latência e CPU da autenticação no Workers Free. Não afirmar atomicidade da revogação/senha em D1 sem prova específica de falhas concorrentes; a biblioteca e o adaptador são responsáveis pela implementação.

## Ensaio local

O CI utiliza `scripts/a2-password-recovery.mjs` e um Worker **exclusivamente de fixture** `scripts/fixtures/a2-recovery-worker.ts`, que importa o aplicativo real. O Worker padrão não importa a fixture. A fixture aceita apenas origem loopback fixa, destinatários `@example.test` e chave aleatória de teste mascarada no CI. O e-mail fica em uma tabela de mailbox sintética no D1 descartável, nunca em migrações da aplicação. A fixture pode expirar registros exclusivamente para teste. Nenhuma mensagem é enviada a pessoas reais.

Critérios:
1. Rota normal de recuperação desativada.
2. Duas sessões Alice, uma Bob; solicitação de email existente e inexistente com resposta pública equivalente; email sintético somente para Alice.
3. Link da recuperação com origem fixa e fragmento; token não consta da resposta pública; mailbox não acessível sem chave.
4. Token inválido e CSRF rejeitados. Token válido altera a senha; repetição não altera novamente. Senha anterior rejeitada, senha nova aceita.
5. Sessões anteriores de Alice deixam de acessar finanças; Bob não perde sua sessão. Saldo e titularidade de Alice preservados.
6. Token expirado e sessão expirada são rejeitados.
7. Testes de regressão de todos os domínios financeiros e typecheck/build.

## Revisão adversarial

- A execução inicial confirmou regressão e desativação por padrão. O primeiro workflow dependia da finalização do processo npx/Wrangler antes de iniciar outro Worker na mesma porta; essa suposição falhou. A revisão usa portas distintas e acrescenta a prova de expiração do token persistido.
- Validar o CI no SHA exato da PR antes de recomendar merge. Não confundir homologação local com homologação de email real, produção, CPU hospedada ou fechamento da issue #9.

Referências: [Better Auth — Email & Password](https://better-auth.com/docs/authentication/email-password), [Options](https://better-auth.com/docs/reference/options).
