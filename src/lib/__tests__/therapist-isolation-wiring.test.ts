// M7 · #99: regressão estática — a ServerFn confere a posse do paciente antes
// de ler a criança com service_role.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "vitest";

describe("#99 getTherapistPatientDashboardServer", () => {
  it("getTherapistPatientDashboardServer checa a posse antes de ler a criança", () => {
    const code = readFileSync(
      fileURLToPath(new URL("../therapist-dashboard.functions.ts", import.meta.url)),
      "utf8",
    );
    const start = code.indexOf("export const getTherapistPatientDashboardServer");
    const body = code.slice(start, code.indexOf("export const ", start + 1));
    const guard = body.indexOf("therapistOwnsChild(userId, data.childId)");
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(body.indexOf('.from("children")'));
    expect(body).toMatch(/from\("children"\)[\s\S]{0,120}\.eq\("user_id", userId\)/);
  });
});
