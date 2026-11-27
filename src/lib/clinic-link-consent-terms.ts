// Termo do vínculo família-clínica (LGPD art. 11, I e art. 14, §1º; decisão A17).
// Módulo compartilhado (cliente e servidor): só texto e constantes, sem segredo.
//
// REGRA: qualquer mudança no texto exige nova versão (CLINIC_LINK_CONSENT_VERSION)
// e nova linha em public.consent_terms (migração). O servidor recusa versão
// desconhecida e o banco confere o hash. O teste
// src/lib/__tests__/clinic-link-consent.test.ts falha se texto e migração divergirem.
//
// O texto é o mesmo para todas as clínicas: a clínica é identificada na tela
// e no registro (clinic_id + nome da clínica no momento do aceite).
// Texto PROVISÓRIO para revisão jurídica (doc 29 da pasta Startup Brain).

export const CLINIC_LINK_CONSENT_KIND = "vinculo_clinica" as const;
export const CLINIC_LINK_CONSENT_VERSION = "2026-11-27.v1" as const;

export const CLINIC_LINK_PURPOSES = ["vinculo_clinica", "vinculo_clinica_plano"] as const;
export type ClinicLinkPurpose = (typeof CLINIC_LINK_PURPOSES)[number];

/** Sem esta finalidade não há vínculo. */
export const CLINIC_LINK_REQUIRED_PURPOSE: ClinicLinkPurpose = "vinculo_clinica";

export const CLINIC_LINK_PURPOSE_LABELS: Record<ClinicLinkPurpose, { title: (clinic: string) => string; optional: boolean }> = {
  vinculo_clinica: {
    title: (clinic) =>
      `Concordo que a ${clinic} mostre para mim as sessões e o que aconteceu com elas, e veja se confirmei ou avisei falta.`,
    optional: false,
  },
  vinculo_clinica_plano: {
    title: () => "Quero ver a liberação do plano de saúde (quantas sessões faltam e até quando).",
    optional: true,
  },
};

export const CLINIC_LINK_CONSENT_FULL_TEXT = `TERMO DE CONSENTIMENTO PARA CONECTAR SUA CONTA A UMA CLÍNICA (versão 2026-11-27.v1)

Controlador do registro deste consentimento: Eduardo Meirelles Terra, responsável pelo TEAmo. Encarregado e canal de contato: os indicados na Política de Privacidade do TEAmo.

1. Qual clínica. A conexão vale só para a clínica cujo nome aparece na tela em que você aceita. Esse nome fica registrado junto do seu aceite. Outra clínica exige outro convite e outro aceite.

2. Para que serve. Com a conexão, a clínica mostra para você as sessões marcadas da criança que você escolher, o que aconteceu com elas (realizada, falta, remarcada) e os avisos que a equipe publicar. A clínica passa a ver o nome e a data de nascimento dessa criança na sua conta e se você confirmou presença ou avisou falta.

3. O que a clínica não vê. Seu diário, seus documentos, sua agenda pessoal e os dados de outras crianças da sua conta.

4. Plano de saúde (opcional). Se você marcar a segunda caixa e a clínica ligar essa opção, você vê quantas sessões o plano ainda cobre e até quando. Não marcar não muda o atendimento.

5. Quem aceita. Só a pessoa que cadastrou a criança no app e que a clínica registrou como responsável legal. Cada responsável legal aceita por si; o aceite de um não vale pelo outro, e um não desfaz a conexão do outro.

6. Base legal. Consentimento específico e em destaque de um dos pais ou responsável legal (LGPD, art. 11, I, e art. 14, §1º). O prontuário que a clínica mantém sobre o atendimento é dela e segue as regras próprias da clínica; ele não depende deste consentimento.

7. Como desfazer. Você pode desfazer a conexão a qualquer momento em "Quem acompanha". O efeito é imediato: as sessões da clínica saem da sua agenda e a clínica deixa de ver suas confirmações. O prontuário da clínica continua com ela.

8. O que guardamos como prova. Guardamos quem aceitou, quando, a versão e o código (hash) deste texto, a clínica e as caixas marcadas, além da revogação, se houver. Não guardamos o seu endereço IP. Se você excluir a sua conta, esse registro de prova fica guardado por 5 anos, sem acesso de ninguém da clínica, só para demonstrar que o consentimento foi pedido e respeitado (LGPD, art. 8º, §2º, e art. 16), e depois é apagado.

9. Seus direitos. Você pode pedir acesso, correção e informação sobre o uso dos dados, e revogar este consentimento, pelo canal do encarregado.`;
