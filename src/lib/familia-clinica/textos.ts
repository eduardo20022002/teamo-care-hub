// Textos das telas da família (fatia 1). Fonte: doc 52 (T6, T10, T11, T12) e
// R2 de Design (F1, F3). DX-17: mudança de texto passa por Design e Produto.
// Linguagem simples, sem "paciente", "glosa", "guia", "senha" ou "OTP".
import { textoHoras } from "./regras";
import {
  CLINIC_LINK_CONSENT_FULL_TEXT,
  CLINIC_LINK_CONSENT_KIND,
  CLINIC_LINK_CONSENT_VERSION,
} from "@/lib/clinic-link-consent-terms";

// Integração (27/11): o termo exibido e gravado é o do S4 (Segurança), o mesmo
// cujo hash o banco confere. Texto provisório até a revisão jurídica (doc 29).
export const TERMO_VINCULO = {
  kind: CLINIC_LINK_CONSENT_KIND,
  version: CLINIC_LINK_CONSENT_VERSION,
  label: "versão 1, de 27/11/2026",
} as const;

export function termoVinculoTexto(clinica: string): string {
  return `Clínica: ${clinica}\n\n${CLINIC_LINK_CONSENT_FULL_TEXT}`;
}

export const T = {
  prototipoSelo: "Protótipo - próxima etapa. Dados fictícios.",

  // ── T6 ───────────────────────────────────────────────────────────────────
  conviteTitulo: (c: string) => `A ${c} quer se conectar com você`,
  blocoMostra: "O que a clínica vai mostrar para você",
  blocoMostraItens: ["As sessões marcadas e o que aconteceu com elas", "Avisos da clínica"],
  blocoVe: "O que a clínica vai ver da sua conta",
  blocoVeItens: [
    "Nome e nascimento da criança que você escolher",
    "Se você confirmou ou avisou falta",
  ],
  blocoNaoVe: "O que a clínica não vai ver",
  blocoNaoVeItens: ["Seu diário, seus documentos e sua agenda pessoal"],
  caixaVinculo: (c: string) =>
    `Concordo que a ${c} mostre para mim as sessões e o que aconteceu com elas, e veja se confirmei ou avisei falta.`,
  caixaVinculoObrigatoria: "Necessária para conectar",
  declaracaoResponsavel: "Ao aceitar, você declara ser mãe, pai ou responsável legal pela criança.",
  lerTermo: `Ler o termo completo (versão 1, de 27/11/2026)`,
  aceitar: "Aceitar e continuar",
  agoraNao: "Agora não",
  motivoDesabilitado: "Marque a primeira caixa para continuar.",
  podeDesfazer: "Você pode desfazer a conexão quando quiser, em Menu > Quem acompanha.",

  escolherTitulo: (c: string) => `Qual criança a ${c} atende?`,
  escolherApoio: (c: string) =>
    `Escolha a criança que a ${c} atende. O app não liga cadastros por conta própria.`,
  criarDoCadastro: "Ainda não cadastrei. Criar a partir do cadastro da clínica",
  criarDoCadastroConfirma: (nome: string, nasc: string) =>
    `Vamos criar o perfil "${nome}, ${nasc}" na sua conta. Você pode mudar depois.`,
  conectar: "Conectar",
  escolhaACrianca: "Escolha a criança na lista.",
  voltar: "Voltar",

  prontoTitulo: (c: string) => `Tudo pronto. A ${c} está conectada.`,
  prontoTexto: (crianca: string) => `A próxima sessão de ${crianca} já aparece na sua agenda.`,
  verAgenda: "Ver agenda",

  e1: (c: string) => `Este convite venceu. Peça um novo à ${c}.`,
  e2: (emailMasc: string) =>
    `Este convite foi enviado para ${emailMasc}. Entre com esse e-mail ou peça à clínica para enviar para o seu.`,
  // U+2011 (hífen que não quebra): "e‑mail" não parte no título (Design R4).
  e2Titulo: "Este convite é para outro e\u2011mail",
  e2VoceEntrou: (emailMasc: string) => `Você entrou como ${emailMasc}.`,
  e2Entrar: (emailMasc: string) => `Entrar com ${emailMasc}`,
  e2Sair: "Sair",
  voltarAoInicio: "Voltar ao início",
  irParaInicio: "Ir para o início",
  ligarPara: (c: string) => `Ligar para a ${c}`,
  e3: "Este convite já foi aceito. Se não foi você, avise a clínica.",
  e4: (c: string, ate: string) =>
    `Tudo bem. A ${c} continua atendendo normalmente. Você pode aceitar até ${ate} pelo mesmo link.`,
  e5: "Não conseguimos salvar agora. Sua escolha não foi perdida. Tente de novo.",
  e6: (crianca: string, c: string) => `${crianca} já está conectada à ${c}.`,
  naoEncontrado: "Não encontramos este convite. Confira o link que a clínica enviou.",
  soDonoAceita: (dono: string | null) =>
    dono
      ? `Só quem cadastrou a criança no app pode aceitar. Peça para ${dono} abrir este convite.`
      : "Só o responsável legal cadastrado pela clínica pode aceitar este convite. Se for você, peça à clínica para atualizar o seu cadastro.",
  tentarDeNovo: "Tentar de novo",
  semContaTitulo: "Para ver o convite, entre na sua conta",
  semContaTexto: (emailMasc: string) => `O convite foi enviado para ${emailMasc}. Use esse e-mail.`,
  entrar: "Entrar",
  criarConta: (emailMasc: string) => `Criar conta com ${emailMasc}`,

  // ── T10 ──────────────────────────────────────────────────────────────────
  cartaoRotulo: (crianca: string) => `Clínica que acompanha ${crianca}`,
  proxima: (dia: string, hora: string) => `Próxima: ${dia}, ${hora}`,
  variasNoDia: (dia: string, n: number, lista: string) => `${dia}: ${n} sessões (${lista})`,
  confirmarPresenca: "Confirmar presença",
  confirmarTodas: (n: number) => `Confirmar as ${n}`,
  verUmaPorUma: "Ver uma por uma",
  naoVamos: "Não vamos poder ir",
  verTodas: "Ver todas as sessões",
  confirmada: "Confirmada",
  mudar: "Mudar",
  confirmadaToast: (dia: string, hora: string) => `Presença confirmada para ${dia}, ${hora}.`,
  confirmadasToast: (n: number, dia: string) => `${n} presenças confirmadas para ${dia}.`,
  avisouNaoVai: "Vocês avisaram que não vão",
  semSessoes: (c: string) => `A ${c} ainda não marcou sessões. Quando marcar, aparece aqui.`,
  erroConfirmar: (tel: string | null) =>
    `Não conseguimos confirmar agora. Tente de novo.${tel ? ` Se não der, ligue para a clínica: ${tel}.` : ""}`,
  semInternet: (tel: string | null) =>
    `Sem internet. Para confirmar, conecte-se${tel ? ` ou ligue para a clínica: ${tel}` : ""}.`,
  clinicaEncerrou: (c: string) =>
    `A ${c} encerrou a conexão. Seus dados e documentos continuam com você.`,
  entendi: "Entendi",
  erroCarregar:
    "Não conseguimos carregar as sessões da clínica. Isso não quer dizer que esteja vazio. Tente de novo.",

  // ── T11 ──────────────────────────────────────────────────────────────────
  sessoesDaClinica: "Sessões da clínica",
  soDaClinica: "Só da clínica",
  soDaClinicaLigado: "Só da clínica: ligado",
  reposicaoPrevista: "Reposição: a clínica vai propor um novo horário.",
  avisarTitulo: (c: string) => `Avisar a ${c}`,
  avisarTexto: (crianca: string, dia: string, hora: string) =>
    `Vamos avisar que ${crianca} não vai ${dia}, às ${hora}.`,
  motivoLegenda: "Motivo (opcional)",
  motivos: { crianca_doente: "Criança doente", imprevisto: "Imprevisto", outro: "Outro" },
  recadoRotulo: "Quer deixar um recado? (opcional)",
  recadoContador: (n: number, max: number) => `${n} de ${max} caracteres`,
  avisarClinica: "Avisar a clínica",
  regraAvisoTitulo: "Antes de avisar",
  regraAviso: (c: string, horas: number) =>
    `A ${c} pede aviso com ${textoHoras(horas)}. Avisando agora, a falta pode contar como sem aviso. Quer avisar mesmo assim?`,
  regraAvisoNoPrazo: (c: string, horas: number) =>
    `A ${c} pede aviso com ${textoHoras(horas)} de antecedência.`,
  avisadoToast:
    "Pronto, a clínica foi avisada. Se houver horário para repor, ela vai te avisar aqui.",
  erroAvisar: (tel: string | null) =>
    `Não conseguimos avisar agora. Nada foi enviado. Tente de novo.${tel ? ` Se não der, ligue para a clínica: ${tel}.` : ""}`,

  // ── T12 ──────────────────────────────────────────────────────────────────
  quemAcompanhaTitulo: "Clínicas que acompanham",
  quemAcompanhaApoio: "Clínicas que você conectou à conta das crianças.",
  conectadaDesde: (c: string, data: string) => `${c} - conectada desde ${data}`,
  deCrianca: (crianca: string) => `Acompanha ${crianca}`,
  oQueClinicaVe: "O que a clínica vê",
  desfazerConexao: "Desfazer conexão",
  desfazerTitulo: (c: string) => `Desfazer a conexão com a ${c}?`,
  desfazerTexto: (crianca: string) =>
    `As sessões da clínica saem da sua agenda agora e a clínica deixa de ver suas confirmações. ${crianca} continua sendo atendida, e a clínica guarda o histórico de atendimento, como manda a lei. Você pode se conectar de novo com um novo convite.`,
  manter: "Manter",
  desfeitaToast: (c: string) => `Conexão desfeita. A ${c} foi avisada.`,
  erroDesfazer: "Não conseguimos desfazer agora. A conexão continua ativa. Tente de novo.",
  nenhumaClinica: "Nenhuma clínica conectada. Quando uma clínica convidar você, ela aparece aqui.",

  clinicaDesfazerTitulo: (crianca: string) => `Desfazer a conexão com a família de ${crianca}?`,
  clinicaDesfazerTexto:
    "A família deixa de ver as sessões no app. O paciente e o histórico continuam na clínica.",
  clinicaMotivo: "Motivo",
  clinicaMotivos: {
    alta: "Alta",
    mudou_de_clinica: "Mudou de clínica",
    pedido_da_familia: "Pedido da família",
    outro: "Outro",
  },
  clinicaMotivoObrigatorio: "Escolha o motivo para continuar.",
  clinicaDesfeitaToast: "Conexão desfeita. A família foi avisada.",
} as const;
