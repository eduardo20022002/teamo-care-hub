// R4-C2: gateway ligado ao servidor, liga/desliga da rota do convite (S5) e
// dados fictícios plausíveis no protótipo (Design R4). Sem rede.
import { describe, expect, it } from "vitest";
import type { FamilyClinicSession as SessaoA, FamilyInviteView } from "@/types/fatia1";
import { familyConfirmInput } from "@/types/fatia1";
import {
  criarGatewayServidor,
  dataLocalDeIso,
  isoDeDataHoraLocal,
  mapearErroAceite,
  type ChamadasServidor,
} from "../gateway-servidor";
import {
  consumirConvitePendente,
  conviteFamiliaAtivo,
  guardarConvitePendente,
  modoFamiliaClinica,
  PENDING_FAMILY_INVITE_KEY,
} from "../regras";
import { criarGatewayPrototipo, diaUtilHora } from "../prototipo";
import { T } from "../textos";

const TOKEN = "A".repeat(43);

function memoria() {
  const m = new Map<string, string>();
  const chamadas: string[] = [];
  return {
    m,
    chamadas,
    getItem: (k: string) => (chamadas.push(`get:${k}`), m.get(k) ?? null),
    setItem: (k: string, v: string) => (chamadas.push(`set:${k}`), void m.set(k, v)),
    removeItem: (k: string) => (chamadas.push(`rm:${k}`), void m.delete(k)),
  };
}

const visao = (extra: Partial<FamilyInviteView> = {}): FamilyInviteView => ({
  state: "valido",
  clinicName: "Clínica Girassol QA",
  inviteEmailMasked: "gi***@example.com",
  viewerEmailMasked: null,
  expiresAt: "2026-12-04T12:00:00.000Z",
  viewerCanAccept: true,
  patientPreview: { name: "Criança QA", birthdate: "2020-05-10" },
  term: { kind: "vinculo_clinica", version: "2026-11-27.v1", sha256: "a".repeat(64) },
  children: [
    { id: "c1", name: "Criança QA 1", birthdate: "2020-05-10", alreadyLinked: false },
    { id: "c2", name: "Criança QA 2", birthdate: "2019-01-02", alreadyLinked: true },
  ],
  ...extra,
});

const sessaoA = (extra: Partial<SessaoA> = {}): SessaoA => ({
  id: "s1",
  childId: "c1",
  linkId: "l1",
  minNoticeHours: 48,
  clinicName: "Clínica Girassol QA",
  date: "2026-12-04",
  startTime: "09:00",
  durationMinutes: 50,
  specialty: "fono",
  professionalFirstName: "Bruno",
  location: "clinica",
  roomName: "Sala 2",
  status: "agendada",
  isReplacement: false,
  familyConfirmation: "pendente",
  canChangeConfirmation: true,
  familyNote: null,
  clinicMessage: null,
  ...extra,
});

function falso(over: Partial<ChamadasServidor> = {}) {
  const log: Array<[string, unknown]> = [];
  const c: ChamadasServidor = {
    verConvite: async (t) => (log.push(["verConvite", t]), { ok: true, data: visao() }),
    aceitar: async (i) => (
      log.push(["aceitar", i]),
      {
        ok: true,
        data: {
          linkId: "l1",
          childId: "c1",
          clinicName: "Clínica Girassol QA",
          connectedAt: "2026-11-27T10:00:00Z",
          childName: "Criança QA 1",
          termVersion: "2026-11-27.v1",
          revokedNotice: null,
        },
      }
    ),
    listarVinculos: async () => ({
      ok: true,
      data: [
        {
          linkId: "l1",
          childId: "c1",
          clinicName: "Clínica Girassol QA",
          connectedAt: "2026-11-27T10:00:00Z",
          childName: "Criança QA 1",
          termVersion: "2026-11-27.v1",
          revokedNotice: null,
        },
      ],
    }),
    desfazerVinculo: async (id) => (log.push(["desfazer", id]), { ok: true, data: undefined }),
    marcarAvisoVisto: async () => ({ ok: true, data: undefined }),
    listarSessoes: async (i) => (log.push(["listar", i]), { ok: true, data: [sessaoA()] }),
    responder: async (i) => (log.push(["responder", i]), { ok: true, data: [] }),
    ...over,
  };
  return { c, log };
}

describe("C2 · liga/desliga (S5: rota inerte com a variável desligada)", () => {
  it("só 'prototipo' e 'servidor' ligam", () => {
    expect(modoFamiliaClinica(undefined)).toBe("desligado");
    expect(modoFamiliaClinica("")).toBe("desligado");
    expect(modoFamiliaClinica("true")).toBe("desligado");
    expect(modoFamiliaClinica("Servidor")).toBe("desligado");
    expect(modoFamiliaClinica("servidor")).toBe("servidor");
    expect(modoFamiliaClinica("prototipo")).toBe("prototipo");
  });

  it("desligada: a rota não guarda o token", () => {
    const st = memoria();
    expect(conviteFamiliaAtivo("desligado", TOKEN)).toBe(false);
    expect(guardarConvitePendente(st, "desligado", TOKEN)).toBe(false);
    expect(st.chamadas).toEqual([]);
  });

  it("desligada: o Início apaga o que houver e não redireciona", () => {
    const st = memoria();
    st.m.set(PENDING_FAMILY_INVITE_KEY, TOKEN);
    expect(consumirConvitePendente(st, "desligado")).toBeNull();
    expect(st.m.has(PENDING_FAMILY_INVITE_KEY)).toBe(false);
  });

  it("ligada: guarda token válido, recusa malformado, e o Início consome uma vez", () => {
    const st = memoria();
    expect(guardarConvitePendente(st, "servidor", "../../login")).toBe(false);
    expect(guardarConvitePendente(st, "servidor", TOKEN)).toBe(true);
    expect(consumirConvitePendente(st, "servidor")).toBe(TOKEN);
    expect(consumirConvitePendente(st, "servidor")).toBeNull();
    st.m.set(PENDING_FAMILY_INVITE_KEY, "javascript:alert(1)");
    expect(consumirConvitePendente(st, "servidor")).toBeNull();
  });
});

describe("C2 · gateway do servidor", () => {
  it("convite: estado, e-mails mascarados e termo do banco", async () => {
    const { c } = falso({
      verConvite: async () => ({
        ok: true,
        data: visao({ state: "outro_email", viewerEmailMasked: "an***@example.com" }),
      }),
    });
    const p = await criarGatewayServidor(c).getInvite(TOKEN);
    expect(p.state).toBe("outro_email");
    expect(p.viewerEmailMasked).toBe("an***@example.com");
    expect(p.term?.version).toBe("2026-11-27.v1");
  });

  it("crianças vêm da mesma visão (sem segunda chamada) e marcam a já conectada (E6)", async () => {
    const { c, log } = falso();
    const gw = criarGatewayServidor(c);
    await gw.getInvite(TOKEN);
    const lista = await gw.listMyChildrenForInvite(TOKEN);
    expect(lista.map((x) => [x.id, x.alreadyLinkedToThisClinic])).toEqual([
      ["c1", false],
      ["c2", true],
    ]);
    expect(log.filter(([n]) => n === "verConvite")).toHaveLength(1);
  });

  it("aceite: só a caixa marcada, termo e hash do banco, declaração e sem IP", async () => {
    const { c, log } = falso();
    const gw = criarGatewayServidor(c);
    await gw.getInvite(TOKEN);
    const r = await gw.acceptInvite({
      inviteToken: TOKEN,
      child: { kind: "existente", childId: "c1" },
      decisions: [
        { purpose: "vinculo_clinica", granted: true },
        { purpose: "plano_saude", granted: true },
      ],
      termKind: "vinculo_clinica",
      termVersion: "2026-11-27.v1-qa",
      guardianDeclaration: true,
    });
    expect(r).toEqual({ ok: true, childName: "Criança QA 1", clinicName: "Clínica Girassol QA" });
    const enviado = log.find(([n]) => n === "aceitar")?.[1] as Record<string, unknown>;
    expect(enviado.purposes).toEqual([{ id: "vinculo_clinica", granted: true }]);
    expect(enviado.termVersion).toBe("2026-11-27.v1");
    expect(enviado.termSha256).toBe("a".repeat(64));
    expect(enviado.guardianDeclaration).toBe(true);
    expect(enviado.childChoice).toEqual({ mode: "existente", childId: "c1" });
    expect(JSON.stringify(enviado).toLowerCase()).not.toMatch(/\bip\b|ip_hash|ipaddress/);
  });

  it("aceite sem a caixa 1 não chama o servidor", async () => {
    const { c, log } = falso();
    const gw = criarGatewayServidor(c);
    const r = await gw.acceptInvite({
      inviteToken: TOKEN,
      child: { kind: "criar_do_cadastro_da_clinica" },
      decisions: [],
      termKind: "vinculo_clinica",
      termVersion: "x",
      guardianDeclaration: true,
    });
    expect(r).toEqual({ ok: false, code: "CONSENT_REQUIRED" });
    expect(log.some(([n]) => n === "aceitar")).toBe(false);
  });

  it("erros do servidor viram os códigos da tela", () => {
    expect(mapearErroAceite("convite_invalido")).toBe("INVALID");
    expect(mapearErroAceite("convite_outro_email")).toBe("OTHER_EMAIL");
    expect(mapearErroAceite("crianca_ja_conectada")).toBe("ALREADY_LINKED");
    expect(mapearErroAceite("nao_e_dono_da_crianca")).toBe("NOT_CHILD_OWNER");
    expect(mapearErroAceite("erro_interno")).toBe("NETWORK");
  });

  it("sessões: hora local de SP vira ISO, nome da criança do vínculo, aviso mínimo da clínica", async () => {
    const { c, log } = falso();
    const [s] = await criarGatewayServidor(c).listMyClinicSessions({
      from: "2026-11-13T03:00:00.000Z",
      to: "2027-01-26T02:59:00.000Z",
    });
    expect(s.startsAt).toBe("2026-12-04T12:00:00.000Z");
    expect(s.endsAt).toBe("2026-12-04T12:50:00.000Z");
    expect(s.childName).toBe("Criança QA 1");
    expect(s.minNoticeHours).toBe(48);
    expect(log.find(([n]) => n === "listar")?.[1]).toEqual({
      from: "2026-11-13",
      to: "2027-01-25",
    });
  });

  it("23h30 em SP fica no mesmo dia (sem toISOString().slice)", () => {
    expect(dataLocalDeIso("2026-11-28T02:30:00.000Z")).toBe("2026-11-27");
    expect(isoDeDataHoraLocal("2026-11-27", "23:30")).toBe("2026-11-28T02:30:00.000Z");
  });

  it("confirmar, desfazer (Mudar) e avisar falta usam a mesma ServerFn com a resposta certa", async () => {
    const { c, log } = falso();
    const gw = criarGatewayServidor(c);
    await gw.confirmSessions({ sessionIds: ["s1", "s2"] });
    await gw.undoConfirmation("s1");
    await gw.notifyAbsence({
      sessionId: "s1",
      reason: "crianca_doente",
      note: "febre",
      acknowledgedLateNotice: true,
    });
    const r = log.filter(([n]) => n === "responder").map(([, i]) => i);
    expect(r).toEqual([
      { sessionIds: ["s1", "s2"], answer: "confirmada" },
      { sessionIds: ["s1"], answer: "pendente" },
      { sessionIds: ["s1"], answer: "nao_vai", absenceReason: "doenca", note: "febre" },
    ]);
    const U = "00000000-0000-4000-8000-000000000001";
    for (const i of r as { sessionIds: string[] }[])
      expect(
        familyConfirmInput.safeParse({ ...i, sessionIds: i.sessionIds.map(() => U) }).success,
      ).toBe(true);
  });

  it("falha do servidor não confirma nada (UX-F3-06)", async () => {
    const { c } = falso({
      responder: async () => ({ ok: false, error: "dados_invalidos", message: "x" }),
    });
    expect(await criarGatewayServidor(c).confirmSessions({ sessionIds: ["s1"] })).toEqual({
      ok: false,
      code: "PAST",
    });
    const { c: c2 } = falso({
      responder: async () => {
        throw new Error("rede");
      },
    });
    expect((await criarGatewayServidor(c2).confirmSessions({ sessionIds: ["s1"] })).ok).toBe(false);
  });

  it("desfazer conexão chama a ServerFn com o vínculo", async () => {
    const { c, log } = falso();
    expect(await criarGatewayServidor(c).revokeLinkAsFamily("l1")).toEqual({ ok: true });
    expect(log).toContainEqual(["desfazer", "l1"]);
  });
});

describe("C2 · ajustes de Design", () => {
  const diaSemana = (iso: string) =>
    new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", weekday: "short" }).format(
      new Date(iso),
    );
  const horaSP = (iso: string) =>
    Number(
      new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Sao_Paulo",
        hour: "2-digit",
        hourCycle: "h23",
      }).format(new Date(iso)),
    );

  it("protótipo: só dias úteis, entre 8h e 18h, mesmo de madrugada na sexta", async () => {
    // Sexta, 27/11/2026, 02h29 em São Paulo (o caso do print com 4h e domingo).
    for (const agora of [
      new Date("2026-11-27T05:29:00Z"),
      new Date("2026-11-28T15:00:00Z"),
      new Date("2026-11-29T23:59:00Z"),
    ]) {
      const gw = criarGatewayPrototipo({ agora: () => agora });
      const sessoes = await gw.listMyClinicSessions({ from: "", to: "" });
      for (const s of sessoes) {
        expect(["Sat", "Sun"]).not.toContain(diaSemana(s.startsAt));
        expect(horaSP(s.startsAt)).toBeGreaterThanOrEqual(8);
        expect(horaSP(s.startsAt)).toBeLessThanOrEqual(18);
      }
    }
  });

  it("diaUtilHora pula o fim de semana", () => {
    const sexta = new Date("2026-11-27T05:29:00Z");
    expect(diaUtilHora(sexta, 1, 8)).toBe("2026-11-30T11:00:00.000Z"); // segunda, 8h
    expect(diaUtilHora(sexta, -1, 9)).toBe("2026-11-26T12:00:00.000Z"); // quinta, 9h
    expect(diaUtilHora(sexta, 1, 4)).toBe("2026-11-30T11:00:00.000Z"); // nunca 4h
  });

  it("textos: e-mail não quebra no título e toda tela sem ação tem saída", () => {
    expect(T.e2Titulo).toContain("e‑mail");
    expect(T.irParaInicio).toBe("Ir para o início");
    expect(T.voltarAoInicio).toBe("Voltar ao início");
    expect(T.e2Entrar("a***@example.com")).toBe("Entrar com a***@example.com");
    expect(T.soDaClinicaLigado).toBe("Só da clínica: ligado");
  });
});
