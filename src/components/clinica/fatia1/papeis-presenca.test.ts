import { describe, expect, it } from "vitest";
import { barraInferior, menuDoPapel, pode, podeAbrir } from "./papeis";
import { motivoDaMarca, mostraBotoesDePresenca, statusDaMarca } from "./presenca";
import { contarHoje } from "./hoje";

describe("menu por papel (doc 52, 3.3; doc 65)", () => {
  it("recepção: Hoje, Agenda, Pacientes e Convênios (consulta); sem Equipe, Avaliações e Grupos", () => {
    const ids = menuDoPapel("receptionist").map((i) => i.id);
    expect(ids).toEqual(["hoje", "agenda", "pacientes", "convenios"]);
    expect(pode.consultarConvenios("receptionist")).toBe(true);
    expect(podeAbrir("receptionist", "/clinica/equipe")).toBe(false);
    expect(podeAbrir("receptionist", "/clinica/grupos")).toBe(false);
    expect(podeAbrir("receptionist", "/clinica/pacientes/novo")).toBe(true);
  });
  it("terapeuta não vê Equipe nem agenda toda, e não agenda", () => {
    expect(menuDoPapel("therapist").map((i) => i.id)).not.toContain("equipe");
    expect(pode.agendar("therapist")).toBe(false);
    expect(pode.verAgendaToda("therapist")).toBe(false);
  });
  it("AT é papel próprio: só a própria agenda e presença nas próprias sessões", () => {
    expect(pode.marcarPresenca("at", true)).toBe(true);
    expect(pode.marcarPresenca("at", false)).toBe(false);
    expect(pode.agendar("at")).toBe(false);
  });
  it("recepção convida a família; só a coordenação desfaz a conexão", () => {
    expect(pode.convidarFamilia("receptionist")).toBe(true);
    expect(pode.desfazerConexao("receptionist")).toBe(false);
    expect(pode.desfazerConexao("coordinator")).toBe(true);
  });
  it("barra inferior: no máximo 3 fixos + Mais", () => {
    const { fixos, mais } = barraInferior("coordinator");
    expect(fixos.map((i) => i.rotulo)).toEqual(["Hoje", "Agenda", "Pacientes"]);
    expect(mais.map((i) => i.rotulo)).toContain("Equipe");
    expect(menuDoPapel("coordinator").some((i) => i.rotulo === "Grupos")).toBe(false);
  });
});

describe("presença (T9; doc 65 itens 1 e 2)", () => {
  it("sessão futura não mostra Veio/Faltou", () => {
    expect(
      mostraBotoesDePresenca({ session_date: "2026-11-28", status: "agendada" }, "2026-11-27"),
    ).toBe(false);
    expect(
      mostraBotoesDePresenca({ session_date: "2026-11-27", status: "agendada" }, "2026-11-27"),
    ).toBe(true);
    expect(
      mostraBotoesDePresenca({ session_date: "2026-11-20", status: "realizada" }, "2026-11-27"),
    ).toBe(false);
  });
  it("falta sempre leva motivo (constraint clinic_sessions_absence_reason_required)", () => {
    expect(motivoDaMarca("faltou_sem_aviso")).toEqual({
      absenceReasonCode: "sem_aviso",
      absenceNotifiedBy: null,
    });
    expect(motivoDaMarca("faltou_avisou", "doenca")).toEqual({
      absenceReasonCode: "doenca",
      absenceNotifiedBy: "familia",
    });
    expect(motivoDaMarca("veio")).toBeNull();
    expect(statusDaMarca("faltou_avisou")).toBe("falta_justificada");
  });
  it("contagens do Hoje", () => {
    const s = (d: string, h: string, extra = {}) => ({
      session_date: d,
      start_time: h,
      status: "agendada",
      ...extra,
    });
    const c = contarHoje(
      [
        s("2026-11-27", "08:00"),
        s("2026-11-27", "15:00", { family_confirmation: "confirmada" }),
        s("2026-11-25", "09:00"),
        s("2026-11-30", "09:00", { coverage_status: "pendente_autorizacao" }),
      ],
      "2026-11-27",
      "10:00",
    );
    expect(c).toEqual({ semConfirmacao: 1, presencaAMarcar: 2, aguardandoPlano: 1 });
  });
});
