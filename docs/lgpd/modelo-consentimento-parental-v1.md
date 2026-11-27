# Modelo de consentimento do responsável legal - versão 2026-11-27.v1

> Texto PROVISÓRIO para revisão jurídica. Fonte única: src/lib/consent-terms.ts (o app exibe exatamente este texto; o hash SHA-256 fica gravado em public.consent_terms). Mudar o texto exige nova versão e novo aceite.

## Pontos para o(a) advogado(a) decidir

- Controlador e encarregado (DPO) reais (hoje não definidos; a política diz "TCC da UFPE").
- Lista de operadores e países (Supabase em São Paulo; funções da Vercel em Virgínia/EUA; Resend) e cláusulas de transferência internacional (art. 33).
- Base legal para crianças cadastradas por terapeuta/clínica (art. 11, II, f - tutela da saúde) e quem é controlador nesse caso.
- Retenção do próprio registro de consentimento após exclusão da conta (art. 16 e art. 8 §2).
- Aplicação do ECA Digital e versão em linguagem acessível/áudio (art. 14 §6).
- Se a finalidade (a) pode ser condição do serviço (art. 9 §3) - redação atual a trata como necessária.

## Resumo exibido (5 linhas)

- Você declara ser mãe, pai ou responsável legal pela criança.
- Os dados de saúde da criança ficam guardados para você acompanhar o cuidado.
- Ninguém vê esses dados sem você convidar e aprovar.
- Você pode mudar suas escolhas ou apagar tudo a qualquer momento, no seu perfil.
- O TEAmo não vende dados nem usa dados de saúde para propaganda.

## Declaração (caixa própria, desmarcada)

Declaro que sou mãe, pai ou responsável legal por esta criança e que as informações são verdadeiras.

## Finalidades (cada uma com caixa própria, nenhuma pré-marcada)

| Finalidade | Texto | Base legal registrada |
|---|---|---|
| dados_saude_crianca | Guardar e organizar os dados de saúde da criança (obrigatório): Diagnósticos, registros do dia a dia, documentos, agenda e evolução ficam guardados na sua conta para você acompanhar o cuidado. | lgpd_art11_I_art14_par1 |
| compartilhar_profissionais | Compartilhar com profissionais e cuidadores que eu convidar: Só quem você convidar e aprovar vê os dados. Você pode tirar o acesso quando quiser. | lgpd_art11_I_art14_par1 |
| compartilhar_link_externo | Compartilhar por link com código: Permite gerar links temporários, protegidos por código, para mostrar dados a quem você escolher. | lgpd_art11_I_art14_par1 |
| comunicacoes | Receber comunicações do TEAmo por e-mail: Novidades e conteúdos. Lembretes de segurança da conta continuam chegando. | lgpd_art7_I |

## Texto completo

```text
TERMO DE CONSENTIMENTO DO RESPONSÁVEL LEGAL - versão 2026-11-27.v1

1. Quem trata os dados. [CONTROLADOR A DEFINIR - nome, CNPJ/CPF e endereço] é o controlador dos dados. Encarregado (DPO): [NOME E CONTATO A DEFINIR].

2. Declaração. Ao aceitar, você declara ser mãe, pai ou responsável legal pela criança cadastrada (LGPD, art. 14, §1º) e que as informações fornecidas são verdadeiras.

3. Quais dados. Nome e data de nascimento da criança, diagnósticos, registros de rotina e de atendimento, documentos, agenda, metas e evolução terapêutica, e os dados da sua conta.

4. Para que, cada um com escolha própria:
 a) Guardar e organizar os dados de saúde da criança na sua conta (necessário para usar o TEAmo).
 b) Compartilhar com profissionais e cuidadores que você convidar e aprovar.
 c) Compartilhar por link temporário protegido por código.
 d) Enviar comunicações do TEAmo por e-mail.

5. Base legal. Consentimento específico e destacado do responsável legal para dados pessoais sensíveis de criança (LGPD, art. 11, I, e art. 14, §1º). Para comunicações, consentimento (art. 7º, I).

6. Com quem. Somente com as pessoas que você convidar e aprovar, e com os fornecedores que operam o serviço (hospedagem, banco de dados e envio de e-mail), sob contrato. [LISTA DE OPERADORES E PAÍSES A CONFIRMAR - transferência internacional, art. 33.]

7. Por quanto tempo. Enquanto sua conta existir. Ao excluir a conta, os dados são eliminados em até 30 dias, salvo guarda obrigatória por lei. O registro deste consentimento é mantido para comprovação (art. 8º, §2º).

8. Seus direitos. Confirmar, acessar, corrigir, levar seus dados, saber com quem foram compartilhados e revogar este consentimento a qualquer momento, sem custo, no seu perfil ou pelo contato do encarregado (art. 18). A revogação vale para frente e encerra os compartilhamentos.

9. Segurança. Os dados são protegidos com controle de acesso por conta, criptografia em trânsito e registro de acessos.

10. Mudanças. Se este termo mudar de forma relevante, pediremos um novo aceite.
```

## O que fica registrado a cada aceite ou mudança (no servidor, append-only)

Conta que consentiu, criança, finalidade, concedido/revogado, versão e hash SHA-256 do texto, base legal, declaração de responsável, método de verificação (sessão com e-mail confirmado e nível de autenticação), hash do IP (HMAC quando configurado), navegador (até 300 caracteres), origem (cadastro, perfil, novo aceite) e data/hora do servidor.
