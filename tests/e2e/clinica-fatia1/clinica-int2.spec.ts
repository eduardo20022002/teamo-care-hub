import { test as base } from "@playwright/test";
import { formatFindings, seriousViolations } from "../support/a11y";
import { E2E } from "../support/env";
import { expect, semRolagemHorizontal, testeDoPapel } from "./papeis";

// Integração 2 (doc 66, rodada S3): N-01, N-02, N-03 (recepção convida),
// N-04 (protótipo da família) e N-05 (Convênios em 390 px). Contas qa-r4b-*
// da Clínica QA (TEAmo - Dev). Rodar em série (--workers=1).
//
// Limpeza das escritas: com E2E_DEV_SUPABASE_URL e E2E_DEV_SERVICE_KEY o teste
// apaga a sessão criada e arquiva o paciente; sem elas, deixa os dados "QA INT2".

const recepcao = testeDoPapel("recepcao");
const hojeSP = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const diaDaSemanaSP = () => {
  const d = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long" })
    .format(new Date())
    .split("-")[0];
  return d.charAt(0).toUpperCase() + d.slice(1);
};

async function devRest(path: string, init: RequestInit = {}) {
  const url = process.env.E2E_DEV_SUPABASE_URL;
  const key = process.env.E2E_DEV_SERVICE_KEY;
  if (!url || !key || !url.includes("lrbpuznfwqzhqudptnyj")) return null;
  const res = await fetch(`${url}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
      ...(init.headers ?? {}),
    },
  });
  return res.ok ? res.json() : null;
}

// ─── N-05: Convênios cabe em 390 px e mostra saldo e validade ────────────────
recepcao("N-05: Convênios sem rolagem lateral e axe sem violação séria", async ({ app: page }, info) => {
  await page.goto("/clinica/financeiro");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 15_000 });
  await page.waitForLoadState("networkidle");
  const achados = await seriousViolations(page);
  expect(achados, formatFindings(achados)).toEqual([]);
  if (info.project.name === "mobile") {
    await semRolagemHorizontal(page);
    const cartoes = page.getByRole("list", { name: "Autorizações" }).getByRole("listitem");
    if ((await cartoes.count()) > 0) {
      await expect(cartoes.first()).toContainText(/restantes?/);
      await expect(cartoes.first()).toContainText("Somente consulta");
    }
  }
  await page.screenshot({
    path: `test-results/int2-prints/${info.project.name}-recepcao-convenios.png`,
    fullPage: true,
  });
});

// ─── N-01 + N-02: agendar grava; antes da hora só "família avisou falta" ─────
recepcao(
  "N-01/N-02: novo agendamento grava e o Hoje não oferece Veio antes da hora",
  async ({ app: page }, info) => {
    info.skip(info.project.name === "mobile", "Uma escrita por rodada (desktop).");
    info.setTimeout(120_000);
    const crianca = "Criança QA Bento";
    const agora = Number(
      new Intl.DateTimeFormat("en-GB", {
        timeZone: "America/Sao_Paulo",
        hour: "2-digit",
        hourCycle: "h23",
      }).format(new Date()),
    );
    info.skip(agora >= 22, "Precisa de um horário livre mais tarde hoje (antes das 22h).");
    const hora = "23:00";
    await page.goto("/clinica/agenda");
    await page.getByRole("button", { name: "Novo agendamento" }).first().click();
    const d = page.getByRole("dialog", { name: "Novo agendamento" });
    await d.getByRole("combobox", { name: /Criança/ }).click();
    await page.getByRole("listbox").getByRole("option", { name: new RegExp(crianca) }).click();
    await d.getByLabel("Especialidade").selectOption({ label: "Fono" });
    const prof = process.env.E2E_CLINICA_TERAPEUTA_NOME ?? "QA R4B Terapeuta";
    await d.getByRole("combobox", { name: /Profissional/ }).click();
    await page.getByRole("listbox").getByRole("option", { name: new RegExp(prof) }).click();
    await d.getByLabel("Sala").selectOption({ index: 1 });
    await d.getByLabel("Dia da semana").selectOption({ label: diaDaSemanaSP() });
    await d.getByLabel("Horário").fill(hora);
    await d.getByRole("radio", { name: "Só uma vez" }).click();
    await d.getByLabel("A partir de").fill(hojeSP());
    await d.getByRole("button", { name: "Marcar sessões" }).click();
    // Com plano, aparece o aviso de cobertura: segue com "aguardando liberação".
    const continuar = d.getByRole("button", { name: "Continuar" });
    if (await continuar.isVisible({ timeout: 5_000 }).catch(() => false)) await continuar.click();
    await expect(page.getByText(/1 sessão marcada\./).first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/Não conseguimos salvar/)).toHaveCount(0);

    try {
      await page.goto("/clinica");
      const abre = page.getByText("A presença abre às 23h, no horário da sessão.");
      await expect(abre.first()).toBeVisible({ timeout: 15_000 });
      await expect(
        page.getByRole("button", { name: `Marcar que ${crianca} veio à sessão das 23h` }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("button", {
          name: `Registrar que a família de ${crianca} avisou falta na sessão das 23h`,
        }),
      ).toBeVisible();
      await page.screenshot({ path: `test-results/int2-prints/desktop-hoje-antes-da-hora.png` });
    } finally {
      await devRest(
        `clinic_sessions?clinic_id=eq.4988e57a-c716-432c-a322-42c5434352d4&patient_name=eq.${encodeURIComponent(crianca)}&session_date=eq.${hojeSP()}&start_time=eq.${hora}:00&status=eq.agendada`,
        { method: "DELETE" },
      );
    }
  },
);

// ─── N-03 + decisão do Atlas: a recepção salva paciente e convida a família ──
recepcao(
  "N-03: recepção salva paciente e cria o convite /convite-familia/",
  async ({ app: page }, info) => {
    info.skip(info.project.name === "mobile", "Escrita feita uma vez por rodada (desktop).");
    info.setTimeout(120_000);
    const sufixo = String(Date.now()).slice(-5);
    const nome = `Criança QA INT2 ${sufixo}`;
    await page.goto("/clinica/pacientes/novo");
    await page.getByLabel("Nome da criança").fill(nome);
    await page.getByLabel("Data de nascimento").fill("2021-04-12");
    await page.getByLabel("Diagnóstico ou hipótese").fill("Hipótese fictícia para teste");
    await page.getByRole("checkbox", { name: "ABA" }).check();
    await page.getByLabel("Nome do responsável").first().fill("Responsável QA INT2");
    await page.getByLabel("Parentesco").first().fill("pai");
    await page.getByLabel("Celular").first().fill("(81) 90000-0001");
    await page.getByLabel("E-mail").first().fill(`qa-int2-resp-${sufixo}@example.com`);
    await page.getByRole("radio", { name: "Particular" }).check();
    await page.getByRole("button", { name: "Salvar paciente" }).click();
    await expect(page.getByText("Paciente salvo. Quer marcar as sessões agora?").first()).toBeVisible(
      { timeout: 20_000 },
    );
    await expect(page.getByText(/fica disponível com a atualização/)).toHaveCount(0);
    await page
      .getByRole("button", { name: "Agora não" })
      .or(page.getByRole("link", { name: "Agora não" }))
      .first()
      .click();
    await expect(page.getByRole("heading", { level: 1, name: nome })).toBeVisible({
      timeout: 15_000,
    });
    try {
      await page.getByRole("tab", { name: "Família e acesso" }).click();
      await page.getByRole("button", { name: "Convidar família para o app" }).click();
      const dialogo = page.getByRole("dialog");
      await dialogo.getByRole("button", { name: "Criar convite" }).click();
      const link = dialogo.getByRole("textbox", { name: /Link do convite/ });
      await expect(link).toBeVisible({ timeout: 15_000 });
      await expect(link).toHaveValue(/\/convite-familia\/[A-Za-z0-9_-]{20,}$/);
      await page.screenshot({ path: `test-results/int2-prints/desktop-recepcao-convite.png` });
    } finally {
      await devRest(
        `patient_profiles?clinic_id=eq.4988e57a-c716-432c-a322-42c5434352d4&child_full_name=eq.${encodeURIComponent(nome)}`,
        { method: "PATCH", body: JSON.stringify({ archived_at: new Date().toISOString() }) },
      );
    }
  },
);

// ─── N-04: protótipo da família abre no staging (modo servidor) ──────────────
base("N-04: /prototipo/familia-clinica abre com a família ligada", async ({ page }, info) => {
  info.skip(!E2E.baseURL, "Defina E2E_BASE_URL.");
  info.skip(process.env.E2E_FAMILIA_LIGADA !== "1", "Build com VITE_FAMILIA_CLINICA_MODO ligado.");
  await page.goto("/prototipo/familia-clinica");
  await expect(page.getByText("Não encontramos esta página")).toHaveCount(0);
  await expect(page.locator("main, body").first()).toContainText(/convite|clínica/i, {
    timeout: 15_000,
  });
  const achados = await seriousViolations(page);
  expect(achados, formatFindings(achados)).toEqual([]);
  if (info.project.name === "mobile") await semRolagemHorizontal(page);
  await page.screenshot({
    path: `test-results/int2-prints/${info.project.name}-prototipo-familia.png`,
    fullPage: true,
  });
});
