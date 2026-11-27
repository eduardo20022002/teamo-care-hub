# Testes E2E do TEAmo (Playwright + axe-core)

Suíte de testes funcionais, de acessibilidade (axe-core, WCAG 2.2 AA) e de usabilidade, nos dois viewports do relatório de QA de 26/11/2026:

| Projeto   | Viewport | Observação                           |
| --------- | -------- | ------------------------------------ |
| `desktop` | 1366x768 | Chromium                             |
| `mobile`  | 390x844  | Chromium, `isMobile` e toque ligados |

Locale `pt-BR` e fuso `America/Sao_Paulo` em todos os testes.

## Rodar (um comando)

```bash
npm ci
npx playwright install chromium        # uma vez (no Linux/CI: npm run test:e2e:install)
npm run test:e2e                       # tudo: públicos rodam; logados ficam "skipped"
```

O comando faz um build do app com Supabase FICTÍCIO (`127.0.0.1:54321`, nada escuta lá), sobe `vite preview` na porta 4173 e roda os testes. Nenhum teste local toca no banco de produção. O build leva cerca de 15 s.

Outros scripts:

| Script                                 | O que faz                                                             |
| -------------------------------------- | --------------------------------------------------------------------- |
| `npm run test:e2e:public`              | só os testes públicos (é o que o CI roda em todo PR)                  |
| `npm run test:e2e:auth`                | só os logados (ver "Como ligar os testes logados"); roda com 1 worker |
| `npm run test:e2e:desktop` / `:mobile` | um viewport só                                                        |
| `npm run test:e2e:report`              | abre o último relatório HTML (`playwright-report/`)                   |
| `npm run test:e2e:typecheck`           | checa os tipos dos testes                                             |

Variáveis:

| Variável                                            | Para quê                                                                                             |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `E2E_BASE_URL`                                      | testa uma URL já publicada em vez do build local (não sobe servidor)                                 |
| `E2E_PORT`                                          | porta do preview local (padrão 4173)                                                                 |
| `E2E_REUSE_BUILD=1`                                 | reaproveita `.vercel/output` (só se você mesmo o gerou com Supabase fictício)                        |
| `E2E_EMAIL`, `E2E_PASSWORD`                         | conta de teste fictícia ("QA") para os testes logados                                                |
| `E2E_ALLOW_WRITE=true`                              | autoriza os testes que criam dados ("QA")                                                            |
| `E2E_ACCOUNT_IS_PREMIUM=true`                       | a conta é premium (compartilhamento externo exige; plano gratuito limita 10 registros e 1 documento) |
| `E2E_UNCONFIRMED_EMAIL`, `E2E_UNCONFIRMED_PASSWORD` | conta com e-mail NÃO confirmado (teste do problema 1)                                                |
| `E2E_EXTRA_BLOCKED_HOSTS`                           | hosts extras onde os testes logados nunca devem rodar                                                |

## Segurança dos testes

- **Públicos** só navegam. Os testes de formulário só enviam formulário VAZIO (a validação do navegador barra). Além disso, a fixture `tests/e2e/fixtures/public.ts` aborta qualquer requisição que não seja GET/HEAD para Supabase ou rotas de servidor do app, e os testes conferem que `blockedWrites` ficou vazio. Por isso podem rodar também contra produção (`E2E_BASE_URL=https://www.teamotech.online`), sem criar lead, fila de espera nem conta.
- **Logados** só rodam se TODAS estas condições valerem: `E2E_EMAIL`, `E2E_PASSWORD`, `E2E_ALLOW_WRITE=true` e `E2E_BASE_URL` definidos, e o host não estar na lista de bloqueio. A lista de bloqueio é fixa no código (`support/env.ts`): `teamotech.online`, `www.teamotech.online` e `teamo-care-hub-dev.vercel.app`, porque usam o Supabase de produção. Não há como religar por variável; para liberar um host novo ele simplesmente não deve estar na lista.
- Dados criados começam sempre com `QA` (ver `qa()` em `support/env.ts`): criança, registro, compromissos, documento, profissional, nome no perfil. O teste de compartilhamento revoga o link que criou. O resto deve ser apagado junto com a conta de teste.
- Nenhum segredo é commitado. Credenciais vêm de variáveis de ambiente ou dos Secrets do GitHub.

## Estrutura

```
playwright.config.ts            projetos desktop/mobile, baseURL por E2E_BASE_URL, webServer local
tests/e2e/
  public/                       rodam sempre (CI em todo PR)
    rotas.spec.ts               8 rotas públicas, '/', 404, rotas protegidas -> /login
    cadastro-termos.spec.ts     link de Termos, validação de login/cadastro, tela do código
    layout.spec.ts              sem overflow horizontal (390 e 1366)
    a11y.spec.ts                axe serious/critical + exceções conhecidas
    touch-targets.spec.ts       alvos >= 44 px
  authenticated/                só com variáveis (senão: skipped, com o motivo)
    confirmacao-email.spec.ts   problema 1 (conta com e-mail não confirmado)
    onboarding-crianca.spec.ts
    diario.spec.ts
    agenda.spec.ts
    documentos.spec.ts
    profissionais.spec.ts
    compartilhamento.spec.ts
    perfil-evolucao-busca.spec.ts
    sessao.spec.ts
    acessibilidade.spec.ts      nomes acessíveis, axe, toque >= 44 px, linguagem
  fixtures/public.ts            guarda de escrita + lista de rotas públicas
  fixtures/auth.ts              gate (skip com motivo) + página já logada
  support/                      env, known-issues, a11y (axe), touch, pages/ (page objects)
```

## Problemas conhecidos (relatório de 26/11/2026)

Cada problema aberto tem um teste ligado a ele e a anotação `known-issue` (aparece no relatório HTML).

- **Públicos**: usam `test.fail()`. Enquanto o problema existe, o teste "passa como falha esperada". Quando a Engenharia corrigir, o teste reprova com _Expected to fail, but passed_: é o sinal para **remover o `test.fail()`** (e a entrada em `KNOWN` de `public/a11y.spec.ts`), virando regressão permanente.
- **Logados**: só anotados (`annotateIssue`), sem `test.fail()`. Enquanto o problema existir, o teste reprova com a mensagem do problema; ao corrigir, passa sozinho.

| Problema                       | Teste(s)                                                                                   | Situação no `main` (execução local)                                                                  |
| ------------------------------ | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| P1 confirmação de e-mail       | `verificar-conta` (público, passa); `confirmacao-email` (logado)                           | tela do código existe e funciona                                                                     |
| P2 "Consulta" não salva        | `agenda` tipo Consulta (HTTP 201)                                                          | logado, não executado. No código atual o rótulo é "Consulta" (valor `consulta`)                      |
| P3 datas em UTC                | `diario` à noite (23h30 em São Paulo)                                                      | logado, não executado. Pela leitura do código, `RecordFormSheet.tsx:45` ainda usa UTC: deve reprovar |
| P5 rotas 404 / link Termos "#" | `cadastro-termos`, `rotas protegidas`                                                      | corrigido: passam                                                                                    |
| P6 alvos de toque              | `touch-targets` (público), `acessibilidade` (logado), axe `target-size`                    | aberto: olho da senha 16x16, links 17-20 px, caixa dos termos 18x18                                  |
| P7 botões só de ícone sem nome | `acessibilidade` (logado)                                                                  | logado, não executado                                                                                |
| P8 profissional exige e-mail   | `profissionais` sem e-mail                                                                 | logado, não executado. Pela leitura do código, ainda exige                                           |
| P9 linguagem clínica           | `acessibilidade` > linguagem, `agenda` gramática                                           | logado, não executado. Textos ainda existem no código                                                |
| P10 navegação                  | `rotas` ('/' com landing, test.fail), perfil/menu, evolução, "voltar" em compartilhamentos | '/' ainda só redireciona. Depende de decisão de produto                                              |
| Contraste em /cadastro         | axe `color-contrast`                                                                       | aberto: 7 nós (textos `#9CA3AF`)                                                                     |

Os problemas 4 (mensagens genéricas) e a fonte Inter/CSP não têm teste dedicado. A CSP é verificada pelo teste de cada rota (o console não pode ter violação de CSP), mas o `vite preview` local NÃO aplica os headers do `vercel.json`: essa checagem só tem valor contra uma URL publicada (`E2E_BASE_URL`).

## Como ligar os testes logados

Os testes logados criam dados. O Supabase atual é compartilhado com a produção, então eles ficam desligados até existir um **Supabase de testes separado**. Quando existir:

1. Deploy do app (Vercel Preview ou ambiente de testes) com as variáveis `VITE_SUPABASE_*`, `SUPABASE_*` do projeto de TESTES. Confira que NÃO é o projeto `oguqnqdqqqzvfrdztykz`.
2. No Supabase de testes, crie a conta fictícia de teste (e-mail confirmado, com ao menos uma criança ou deixe o teste de onboarding criar) e, se for testar compartilhamento, marque o plano como premium. Opcional: uma segunda conta com e-mail não confirmado.
3. Rode localmente:

   ```bash
   E2E_BASE_URL=https://<deploy-de-testes>.vercel.app \
   E2E_EMAIL=<conta-qa> E2E_PASSWORD=<senha> E2E_ALLOW_WRITE=true \
   E2E_ACCOUNT_IS_PREMIUM=true \
   npm run test:e2e:auth -- --project=desktop
   ```

4. No GitHub, para ligar no CI: Settings > Secrets and variables > Actions.
   - Secrets: `E2E_EMAIL`, `E2E_PASSWORD` (e, opcionais, `E2E_UNCONFIRMED_EMAIL`, `E2E_UNCONFIRMED_PASSWORD`).
   - Variables: `E2E_BASE_URL`, `E2E_ACCOUNT_IS_PREMIUM` (se aplicável) e, por último, `E2E_AUTH_ENABLED=true`. Sem esta última, o job `e2e-authenticated` nunca roda.
   - O job não roda em PR de fork (Secrets não existem lá).

Observações para quem for ligar:

- Os testes logados rodam em ordem e com 1 worker (compartilham a conta). Rodar os dois projetos cria dados duplicados "QA"; prefira `--project=desktop` e deixe o mobile para o toque e o axe.
- **Os testes logados foram escritos a partir da leitura do código-fonte e NÃO foram executados contra um app real** (não havia ambiente seguro). Compilam, listam e fazem skip corretamente. Espere ajustar seletores na primeira execução real.
- Não cobertos ainda: cadastro completo com leitura do código de 6 dígitos do e-mail (precisa de caixa temporária via API), cuidado compartilhado, terapeuta e clínica, medição dos dias da semana "S S Q Q" na visão mensal.

## Achados adicionais da leitura do código (a confirmar quando houver ambiente)

- `/busca` não encontra registros novos do diário (`searchAll` usa `listAttendanceRecords()`, que filtra `record_type IS NULL`).
- Botões de fechar dos Sheets têm nome "Close" (inglês); `ChildFormSheet`, `EventFormSheet` e `ProfessionalFormDialog` têm dois botões "Fechar".
- Botões "Adicionar" (documentos) e "Cadastrar" (profissionais) ficam sem nome acessível abaixo de 640 px (`hidden sm:inline`).
- Em `registros.tsx:298`, o botão "Buscar registros" não tem `onClick`.
- O `package-lock.json` do `main` estava fora de sincronia com o `package.json` (`npm ci` falhava); este PR o regenera com `npm install`.

## Adicionar testes

- Use os page objects de `support/pages/`; prefira `getByRole`/`getByLabel`. Muitos formulários não associam `<label>` ao campo: nesses, use `getByPlaceholder` (e isso é um achado de acessibilidade, ver P10).
- Dados criados: sempre `qa("descrição")`. Nunca dados reais de famílias.
- Problema novo: adicione a chave em `support/known-issues.ts` e use `annotateIssue`.
- Teste público novo: importe `test` de `../fixtures/public` (traz a guarda de escrita). Teste logado: importe de `../fixtures/auth`.
