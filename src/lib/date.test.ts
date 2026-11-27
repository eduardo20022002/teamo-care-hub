/// <reference types="node" />
// Testes dos helpers de data. Rodam com `npm test` (node --test, sem dependências).
// Devem passar em qualquer fuso da máquina: TZ=UTC npm test, TZ=Asia/Tokyo npm test.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  APP_TIME_ZONE,
  addDaysISO,
  formatDateTimeLocal,
  isoDateInTimeZone,
  parseISODateLocal,
  toLocalISODate,
  todayISODate,
} from "./date.ts";

describe("todayISODate", () => {
  it("23h00 em São Paulo continua sendo o mesmo dia (UTC já é amanhã)", () => {
    const now = new Date("2026-11-26T23:00:00-03:00");
    assert.equal(now.toISOString(), "2026-11-27T02:00:00.000Z");
    assert.equal(todayISODate(now), "2026-11-26");
  });

  it("00h30 em São Paulo é o próprio dia", () => {
    assert.equal(todayISODate(new Date("2026-11-27T00:30:00-03:00")), "2026-11-27");
  });

  it("virada de mês e ano: 31/12 às 23h em SP ainda é 31/12", () => {
    assert.equal(todayISODate(new Date("2026-12-31T23:00:00-03:00")), "2026-12-31");
    assert.equal(todayISODate(new Date("2027-01-01T00:30:00-03:00")), "2027-01-01");
    assert.equal(todayISODate(new Date("2026-06-30T23:59:00-03:00")), "2026-06-30");
  });

  it("aceita outro fuso explicitamente", () => {
    const now = new Date("2026-11-27T02:00:00Z");
    assert.equal(todayISODate(now, "UTC"), "2026-11-27");
    assert.equal(todayISODate(now, "America/Manaus"), "2026-11-26");
  });

  it("usa America/Sao_Paulo como padrão", () => {
    assert.equal(APP_TIME_ZONE, "America/Sao_Paulo");
  });
});

describe("isoDateInTimeZone", () => {
  it("created_at 2026-05-23T01:30:00+00:00 é 22/05 em São Paulo", () => {
    assert.equal(isoDateInTimeZone("2026-05-23T01:30:00+00:00"), "2026-05-22");
  });

  it("aceita Date, epoch e timestamp sem offset explícito (Z)", () => {
    const ms = Date.UTC(2026, 4, 23, 12, 0, 0);
    assert.equal(isoDateInTimeZone(ms), "2026-05-23");
    assert.equal(isoDateInTimeZone(new Date(ms)), "2026-05-23");
    assert.equal(isoDateInTimeZone("2026-05-23T02:59:59.999Z"), "2026-05-22");
    assert.equal(isoDateInTimeZone("2026-05-23T03:00:00.000Z"), "2026-05-23");
  });

  it("string só-data é devolvida sem deslocamento", () => {
    assert.equal(isoDateInTimeZone("2026-05-23"), "2026-05-23");
  });

  it("entrada inválida não quebra", () => {
    assert.equal(isoDateInTimeZone("lixo"), "lixo");
    assert.equal(isoDateInTimeZone(""), "");
    assert.equal(isoDateInTimeZone(Number.NaN), "");
  });
});

describe("toLocalISODate", () => {
  it("usa os componentes locais do Date", () => {
    // Construído com componentes locais: o resultado independe do fuso da máquina.
    assert.equal(toLocalISODate(new Date(2026, 10, 26, 23, 0)), "2026-11-26");
    assert.equal(toLocalISODate(new Date(2026, 0, 1, 0, 0)), "2026-01-01");
    assert.equal(toLocalISODate(new Date(2026, 11, 31, 23, 59)), "2026-12-31");
  });

  it("funciona com aritmética de calendário local (setDate)", () => {
    const d = new Date(2026, 11, 30);
    d.setDate(d.getDate() + 3);
    assert.equal(toLocalISODate(d), "2027-01-02");
  });
});

describe("addDaysISO", () => {
  it("atravessa mês", () => {
    assert.equal(addDaysISO("2026-11-30", 1), "2026-12-01");
    assert.equal(addDaysISO("2026-12-01", -1), "2026-11-30");
  });

  it("atravessa ano", () => {
    assert.equal(addDaysISO("2026-12-31", 1), "2027-01-01");
    assert.equal(addDaysISO("2027-01-01", -1), "2026-12-31");
  });

  it("respeita ano bissexto", () => {
    assert.equal(addDaysISO("2028-02-28", 1), "2028-02-29");
    assert.equal(addDaysISO("2028-02-29", 1), "2028-03-01");
    assert.equal(addDaysISO("2026-02-28", 1), "2026-03-01");
    assert.equal(addDaysISO("2028-03-01", -1), "2028-02-29");
  });

  it("janelas longas (-180 dias)", () => {
    assert.equal(addDaysISO("2026-11-26", -180), "2026-05-30");
    assert.equal(addDaysISO("2026-11-26", 0), "2026-11-26");
  });
});

describe("parseISODateLocal", () => {
  it("YYYY-MM-DD vira meia-noite local do próprio dia", () => {
    const d = parseISODateLocal("2026-05-23");
    assert.equal(d.getDate(), 23);
    assert.equal(d.getMonth(), 4);
    assert.equal(d.getFullYear(), 2026);
    assert.equal(d.getHours(), 0);
  });

  it("timestamp completo segue new Date()", () => {
    const iso = "2026-05-23T01:30:00+00:00";
    assert.equal(parseISODateLocal(iso).getTime(), new Date(iso).getTime());
  });
});

describe("formatDateTimeLocal", () => {
  it("exibe data/hora de São Paulo", () => {
    const s = formatDateTimeLocal("2026-11-27T02:00:00Z");
    assert.match(s, /26\/11\/2026/);
    assert.match(s, /23:00/);
  });

  it("string só-data não muda de dia", () => {
    const s = formatDateTimeLocal("2026-05-23", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
    assert.equal(s, "23/05/2026");
  });
});
