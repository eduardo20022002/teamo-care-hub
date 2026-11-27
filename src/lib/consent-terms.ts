// Termo de consentimento parental (LGPD art. 11, I e art. 14, §1º).
// Módulo compartilhado (cliente e servidor): só texto e constantes, sem segredo.
//
// REGRA: qualquer mudança no texto exige nova versão (PARENTAL_CONSENT_VERSION)
// e nova linha em public.consent_terms (migração). O servidor recusa versão
// desconhecida e o hash do texto é conferido no banco. O teste
// src/lib/__tests__/parental-consent.test.ts falha se texto e migração divergirem.
//
// Texto PROVISÓRIO para revisão jurídica (ver docs/lgpd/modelo-consentimento-parental-v1.md).

export const PARENTAL_CONSENT_KIND = "consentimento_parental" as const;
export const PARENTAL_CONSENT_VERSION = "2026-11-27.v1" as const;

export const CONSENT_PURPOSES = [
  "dados_saude_crianca",
  "compartilhar_profissionais",
  "compartilhar_link_externo",
  "comunicacoes",
] as const;
export type ConsentPurpose = (typeof CONSENT_PURPOSES)[number];

/** Finalidade obrigatória para guardar dados da criança no TEAmo. */
export const REQUIRED_PURPOSE: ConsentPurpose = "dados_saude_crianca";

/** Base legal registrada junto de cada finalidade. */
export const PURPOSE_LEGAL_BASIS: Record<ConsentPurpose, string> = {
  dados_saude_crianca: "lgpd_art11_I_art14_par1",
  compartilhar_profissionais: "lgpd_art11_I_art14_par1",
  compartilhar_link_externo: "lgpd_art11_I_art14_par1",
  comunicacoes: "lgpd_art7_I",
};

export const PURPOSE_LABELS: Record<ConsentPurpose, { title: string; detail: string }> = {
  dados_saude_crianca: {
    title: "Guardar e organizar os dados de saúde da criança (obrigatório)",
    detail:
      "Diagnósticos, registros do dia a dia, documentos, agenda e evolução ficam guardados na sua conta para você acompanhar o cuidado.",
  },
  compartilhar_profissionais: {
    title: "Compartilhar com profissionais e cuidadores que eu convidar",
    detail: "Só quem você convidar e aprovar vê os dados. Você pode tirar o acesso quando quiser.",
  },
  compartilhar_link_externo: {
    title: "Compartilhar por link com código",
    detail: "Permite gerar links temporários, protegidos por código, para mostrar dados a quem você escolher.",
  },
  comunicacoes: {
    title: "Receber comunicações do TEAmo por e-mail",
    detail: "Novidades e conteúdos. Lembretes de segurança da conta continuam chegando.",
  },
};

export const PARENTAL_CONSENT_SUMMARY = [
  "Você declara ser mãe, pai ou responsável legal pela criança.",
  "Os dados de saúde da criança ficam guardados para você acompanhar o cuidado.",
  "Ninguém vê esses dados sem você convidar e aprovar.",
  "Você pode mudar suas escolhas ou apagar tudo a qualquer momento, no seu perfil.",
  "O TEAmo não vende dados nem usa dados de saúde para propaganda.",
] as const;

export const PARENTAL_CONSENT_GUARDIAN_DECLARATION =
  "Declaro que sou mãe, pai ou responsável legal por esta criança e que as informações são verdadeiras.";

export const PARENTAL_CONSENT_FULL_TEXT = `TERMO DE CONSENTIMENTO DO RESPONSÁVEL LEGAL - versão ${PARENTAL_CONSENT_VERSION}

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

10. Mudanças. Se este termo mudar de forma relevante, pediremos um novo aceite.`;
