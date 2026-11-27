// R4-C2: telas da família ligadas ao backend real, no celular (390 px), com axe.
// Roda SÓ contra o build local apontado para o TEAmo - Dev:
//   VITE_FAMILIA_CLINICA_MODO=servidor npm run build && vite preview --port 4190
//   E2E_FAMILIA_SERVIDOR=1 E2E_BASE_URL=http://127.0.0.1:4190 \
//     npx playwright test tests/e2e/authenticated/familia-clinica-servidor.spec.ts --project=mobile --workers=1
// Precisa de SUPABASE_URL (Dev) e SUPABASE_SERVICE_ROLE_KEY no ambiente. Recusa
// qualquer projeto que não seja o Dev. Cria dados fictícios ("Criança QA C2") e
// apaga no fim. Entra nas contas QA de família com as senhas de E2E_QA_SENHAS (nenhuma
// senha fica no código). O convite é criado pela regra da parte A (createLinkInvite)
// com a identidade da conta de coordenação QA.
import { readFileSync } from "node:fs";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import { formatFindings, seriousViolations } from "../support/a11y";
import { createLinkInvite } from "@/server/clinic/links.service";

const DEV_REF = "lrbpuznfwqzhqudptnyj";
const URL_SB = process.env.SUPABASE_URL ?? "";
const RUN =
  process.env.E2E_FAMILIA_SERVIDOR === "1" &&
  URL_SB.includes(DEV_REF) &&
  !!process.env.SUPABASE_SERVICE_ROLE_KEY &&
  !!process.env.E2E_QA_SENHAS;

test.skip(!RUN, "Só contra o TEAmo - Dev (E2E_FAMILIA_SERVIDOR=1)");
test.describe.configure({ mode: "serial" });

const SHOTS = process.env.E2E_SHOTS_DIR;
const CLINIC = "4988e57a-c716-432c-a322-42c5434352d4"; // Clínica QA (Dev)
const ROOMS = ["321041b7-7404-469b-aa5d-8f9689da75c8", "1ebf8924-2bb9-4559-a277-e1fa80a43ef5"];
const EMAIL = {
  coord: "qa-coordenacao@example.com",
  terapeuta: "qa-terapeuta-1@example.com",
  mae: "qa-familia-4@example.com",
  pai: "qa-familia-5@example.com",
};
const ts = Date.now();
const NOME = `Criança QA C2 ${String(ts).slice(-4)}`;

let admin: SupabaseClient;
const ids: Record<keyof typeof EMAIL, string> = { coord: "", terapeuta: "", mae: "", pai: "" };
let patientId = "";
let guardianMae = "";
let guardianPai = "";
let tokenMae = "";
let tokenPai = "";
let filhoMae = "";
const sessoes: string[] = [];
const criancasCriadas: string[] = [];

// ── Utilitários ──────────────────────────────────────────────────────────────
const fmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  weekday: "short",
});
/** n-ésimo dia útil depois de hoje, em SP ("AAAA-MM-DD"). */
function diaUtil(n: number): string {
  let d = new Date();
  let faltam = n;
  for (;;) {
    d = new Date(d.getTime() + 86_400_000);
    const p = Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, x.value]));
    if (p.weekday !== "Sat" && p.weekday !== "Sun" && --faltam === 0)
      return `${p.year}-${p.month}-${p.day}`;
  }
}

async function entrar(page: Page, email: string) {
  // Senhas das contas QA do Dev ficam só num arquivo local (E2E_QA_SENHAS),
  // fora do repositório. O link mágico do admin falha no Auth do Dev
  // (one_time_tokens.expires_at, 27/11/2026).
  const senhas = JSON.parse(readFileSync(process.env.E2E_QA_SENHAS!, "utf8")) as Record<
    string,
    string
  >;
  const anon = createClient(URL_SB, process.env.SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: s, error: vErr } = await anon.auth.signInWithPassword({
    email,
    password: senhas[email],
  });
  if (vErr || !s.session) throw vErr ?? new Error("sem sessão");
  const valor = JSON.stringify(s.session);
  await page.addInitScript(
    ([k, v]) => {
      if (!window.sessionStorage.getItem("__c2_login")) {
        window.localStorage.setItem(k, v);
        window.sessionStorage.setItem("__c2_login", "1");
      }
    },
    [`sb-${DEV_REF}-auth-token`, valor],
  );
}

async function semViolacoes(page: Page, include?: string) {
  const v = await seriousViolations(page, include ? { include } : {});
  expect(v, formatFindings(v)).toEqual([]);
}
async function semRolagemHorizontal(page: Page) {
  const w = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(w).toBeLessThanOrEqual(page.viewportSize()!.width);
}
async function print(page: Page, nome: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${nome}.png`, fullPage: true });
}
async function novoConvite(guardianId: string) {
  const r = await createLinkInvite(ids.coord, { clinicId: CLINIC, patientId, guardianId });
  if (!r.ok) throw new Error(`convite: ${r.error}`);
  expect(r.data.url).toMatch(/\/convite-familia\/[A-Za-z0-9_-]{43}$/);
  return r.data.url.split("/convite-familia/")[1];
}

// ── Dados fictícios ──────────────────────────────────────────────────────────
test.beforeAll(async () => {
  if (!RUN) return;
  admin = createClient(URL_SB, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: list } = await admin.auth.admin.listUsers({ perPage: 1000 });
  for (const k of Object.keys(EMAIL) as (keyof typeof EMAIL)[]) {
    const u = list.users.find((x) => x.email === EMAIL[k]);
    if (!u) throw new Error(`conta QA ausente: ${k}`);
    ids[k] = u.id;
  }
  const { data: kids } = await admin.from("children").select("id").eq("user_id", ids.mae).limit(1);
  filhoMae = kids?.[0]?.id;

  const { data: p, error: pErr } = await admin
    .from("patient_profiles")
    .insert({
      clinic_id: CLINIC,
      child_full_name: NOME,
      child_birthdate: "2020-03-14",
      payer_type: "particular",
      source: "manual",
      care_status: "ativo",
      created_by: ids.coord,
    })
    .select("id")
    .single();
  if (pErr) throw pErr;
  patientId = p.id;

  for (const [email, rel, set] of [
    [EMAIL.mae, "mae", (v: string) => (guardianMae = v)],
    [EMAIL.pai, "pai", (v: string) => (guardianPai = v)],
  ] as const) {
    const { data: g, error } = await admin
      .from("patient_guardians")
      .insert({
        clinic_id: CLINIC,
        patient_id: patientId,
        full_name: `Responsável QA C2 (${rel})`,
        relationship: rel,
        email,
        is_legal_guardian: true,
        is_financial_guardian: rel === "mae",
        created_by: ids.coord,
      })
      .select("id")
      .single();
    if (error) throw error;
    set(g.id);
  }

  // 3 sessões no 2º dia útil (9h, 10h, 14h) e 1 no 4º dia útil (11h).
  const plano: [string, string, number][] = [
    [diaUtil(2), "09:05", 0],
    [diaUtil(2), "10:05", 1],
    [diaUtil(2), "14:05", 0],
    [diaUtil(4), "11:05", 1],
  ];
  for (const [date, hora, sala] of plano) {
    const { data: s, error } = await admin
      .from("clinic_sessions")
      .insert({
        clinic_id: CLINIC,
        patient_id: patientId,
        patient_name: NOME,
        therapist_user_id: ids.terapeuta,
        room_id: ROOMS[sala],
        location: "clinica",
        specialty: "fono",
        session_date: date,
        start_time: hora,
        duration_minutes: 50,
        session_type: "terapeutica",
        status: "agendada",
      })
      .select("id")
      .single();
    if (error) throw error;
    sessoes.push(s.id);
  }
  tokenMae = await novoConvite(guardianMae);
});

test.afterAll(async () => {
  if (!RUN || !admin) return;
  const passos: [string, () => PromiseLike<{ error: unknown }>][] = [
    ["sessões", () => admin.from("clinic_sessions").delete().in("id", sessoes)],
    ["vínculos", () => admin.from("patient_child_links").delete().eq("patient_id", patientId)],
    ["convites", () => admin.from("patient_link_invites").delete().eq("patient_id", patientId)],
    ["responsáveis", () => admin.from("patient_guardians").delete().eq("patient_id", patientId)],
    ["paciente", () => admin.from("patient_profiles").delete().eq("id", patientId)],
    ["crianças", () => admin.from("children").delete().in("id", criancasCriadas)],
  ];
  for (const [nome, f] of passos) {
    const { error } = await f();
    if (error) {
      console.warn(`[c2] limpeza de ${nome} não concluída; arquivando`);
      if (nome === "paciente")
        await admin
          .from("patient_profiles")
          .update({ archived_at: new Date().toISOString() })
          .eq("id", patientId);
    }
  }
});

test.beforeEach(({}, info) => {
  test.skip(info.project.name !== "mobile", "Só celular (390 px)");
});

// ── T6 ───────────────────────────────────────────────────────────────────────
test("sem login: só clínica e e-mail mascarado; guarda o convite para depois do login", async ({
  page,
}) => {
  await page.goto(`/convite-familia/${tokenMae}`);
  await expect(
    page.getByRole("heading", { name: "Para ver o convite, entre na sua conta" }),
  ).toBeVisible();
  await expect(page.getByText("A Clínica QA quer se conectar com você")).toBeVisible();
  await expect(page.getByText(/qa\*\*\*@example\.com/).first()).toBeVisible();
  await expect(page.getByText(NOME)).toHaveCount(0);
  expect(await page.evaluate(() => sessionStorage.getItem("teamo:pendingFamilyInvite"))).toBe(
    tokenMae,
  );
  await semViolacoes(page);
  await semRolagemHorizontal(page);
});

test("outro e-mail (E2): diz com qual conta entrou e tem saída", async ({ page }) => {
  await entrar(page, EMAIL.pai);
  await page.goto(`/convite-familia/${tokenMae}`);
  await expect(
    page.getByRole("heading", { name: "Este convite é para outro e‑mail" }),
  ).toBeVisible();
  await expect(page.getByText("Você entrou como qa***@example.com.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Entrar com qa***@example.com" })).toBeVisible();
  await expect(page.getByTestId("ir-inicio")).toHaveText("Voltar ao início");
  await semViolacoes(page);
  await semRolagemHorizontal(page);
  await print(page, "c2-t6-outro-email");
  await page.getByTestId("ir-inicio").click();
  await expect(page).toHaveURL(/\/dashboard/);
});

test("aceite real: nenhuma caixa marcada, consentimento gravado pelo S4 sem IP", async ({
  page,
}) => {
  await entrar(page, EMAIL.mae);
  await page.goto(`/convite-familia/${tokenMae}`);
  await expect(
    page.getByRole("heading", { name: "A Clínica QA quer se conectar com você" }),
  ).toBeVisible();
  const caixa = page.getByTestId("caixa-vinculo");
  await expect(caixa).not.toBeChecked();
  await expect(page.getByTestId("aceitar")).toHaveAttribute("aria-disabled", "true");
  await semViolacoes(page);
  await semRolagemHorizontal(page);
  // O termo mostrado é o do S4 (versão gravada no banco).
  await page.getByRole("button", { name: /Ler o termo completo/ }).click();
  await expect(page.getByText("Versão 2026-11-27.v1", { exact: true })).toBeVisible();
  await expect(page.getByText(/Não guardamos o seu endereço IP/)).toBeVisible();
  await page.getByRole("button", { name: "Fechar" }).first().click();
  await print(page, "c2-t6-consentimento");

  await caixa.check();
  await page.getByTestId("aceitar").click();
  await expect(
    page.getByRole("heading", { name: "Qual criança a Clínica QA atende?" }),
  ).toBeVisible();
  const opcoes = page.getByTestId("opcao-crianca");
  for (const o of await opcoes.all()) await expect(o).toHaveAttribute("aria-checked", "false");
  await semViolacoes(page);
  await print(page, "c2-t6-escolher-crianca");
  await page.getByRole("radio", { name: /Criança QA Enzo/ }).click();
  await page.getByTestId("conectar").click();
  await expect(page.getByTestId("convite-pronto")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Ir para o início" })).toBeVisible();
  await semViolacoes(page);
  await print(page, "c2-t6-pronto");

  const { data: link } = await admin
    .from("patient_child_links")
    .select("id, status, child_id, guardian_id, accepted_by_user_id, term_version")
    .eq("patient_id", patientId)
    .eq("accepted_by_user_id", ids.mae)
    .single();
  expect(link).toMatchObject({
    status: "ativo",
    child_id: filhoMae,
    guardian_id: guardianMae,
    term_version: "2026-11-27.v1",
  });
  const { data: livro } = await admin
    .from("consent_records")
    .select("*")
    .eq("patient_link_id", link!.id);
  expect(livro!.map((r) => [r.purpose, r.granted])).toEqual([["vinculo_clinica", true]]);
  expect(Object.keys(livro![0]).some((k) => /(^|_)ip(_|$)/.test(k))).toBe(false);
});

test("convite já usado (E3) tem saída", async ({ page }) => {
  await entrar(page, EMAIL.mae);
  await page.goto(`/convite-familia/${tokenMae}`);
  await expect(page.getByRole("heading", { name: "Convite já aceito" })).toBeVisible();
  await expect(page.getByTestId("ir-inicio")).toBeVisible();
  await semViolacoes(page);
});

// ── T10 e T11 ────────────────────────────────────────────────────────────────
test("Início: cartão da clínica e nome da criança sem corte", async ({ page }) => {
  await entrar(page, EMAIL.mae);
  await page.goto("/dashboard");
  await expect(page.getByText("Clínica que acompanha Criança QA Enzo")).toBeVisible({
    timeout: 15_000,
  });
  // Espera as sessões do cartão (sem esqueleto no print).
  await expect(
    page.getByRole("button", { name: /Confirmar as 3|Confirmar presença/ }).first(),
  ).toBeVisible({
    timeout: 15_000,
  });
  const cortados = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".truncate, .line-clamp-2")]
      .filter((el) => /Criança QA/.test(el.textContent ?? ""))
      .filter((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
      .map((el) => el.textContent),
  );
  expect(cortados).toEqual([]);
  await semViolacoes(page);
  await semRolagemHorizontal(page);
  await print(page, "c2-t10-inicio");
});

test("agenda: botões lado a lado, confirmar, mudar e avisar falta gravam no Dev", async ({
  page,
}) => {
  await entrar(page, EMAIL.mae);
  await page.goto("/agenda");
  const secao = page.locator("#sessoes-da-clinica");
  await expect(secao.getByRole("heading", { name: "Sessões da clínica" })).toBeVisible({
    timeout: 15_000,
  });
  const lado = secao.getByTestId("acoes-lado-a-lado").first();
  await expect(lado).toBeVisible({ timeout: 15_000 });
  const a = lado.getByRole("button", { name: "Confirmar presença" });
  const b = lado.getByRole("button", { name: "Não vamos poder ir" });
  const ba = (await a.boundingBox())!;
  const bb = (await b.boundingBox())!;
  expect(Math.abs(ba.y - bb.y)).toBeLessThan(2);
  expect(bb.x).toBeGreaterThan(ba.x + ba.width - 1);
  expect(Math.min(ba.height, bb.height)).toBeGreaterThanOrEqual(44);
  // A agenda pessoal antiga (fora da C) tem horários em #9CA3AF: achado
  // registrado no LEIA-ME. Aqui o axe olha a seção da clínica.
  await semViolacoes(page, "#sessoes-da-clinica");
  // A lista pessoal antiga usa -mx-5 e passa 4 px da tela (já existia na base):
  // aqui conferimos só a seção da clínica.
  const direita = await secao.evaluate((el) => el.getBoundingClientRect().right);
  expect(direita).toBeLessThanOrEqual(page.viewportSize()!.width);
  await print(page, "c2-t11-agenda");

  const estado = async (i: number) =>
    (
      await admin
        .from("clinic_sessions")
        .select("family_confirmation, absence_notified_by, absence_reason_code")
        .eq("id", sessoes[i])
        .single()
    ).data;

  await a.click(); // Confirmar presença (1ª sessão)
  await expect.poll(async () => (await estado(0))?.family_confirmation).toBe("confirmada");
  await secao
    .getByRole("button", { name: /^Mudar/ })
    .first()
    .click();
  await expect.poll(async () => (await estado(0))?.family_confirmation).toBe("pendente");

  // Espera a lista voltar ao estado "pendente" antes de avisar a falta da 1ª sessão (9h05).
  const primeira = secao.locator("li", { hasText: "9h05" });
  await expect(primeira.getByRole("button", { name: "Não vamos poder ir" })).toBeVisible();
  await primeira.getByRole("button", { name: "Não vamos poder ir" }).click();
  const dlg = page.getByRole("dialog");
  await expect(dlg).toBeVisible();
  await dlg.getByRole("radio", { name: "Criança doente" }).click();
  await semViolacoes(page, "[role=dialog]");
  await print(page, "c2-t11-avisar-falta");
  await dlg.getByRole("button", { name: "Avisar a clínica" }).click();
  await expect
    .poll(async () => await estado(0))
    .toMatchObject({
      family_confirmation: "nao_vai",
      absence_notified_by: "familia",
      absence_reason_code: "doenca",
    });

  // Filtro "Só da clínica" mostra que está ligado.
  const filtro = secao.getByRole("switch");
  await filtro.click();
  await expect(filtro).toHaveText("Só da clínica: ligado");
  await expect(filtro).toHaveAttribute("aria-checked", "true");
});

// ── Segundo responsável (S4) e T12 ───────────────────────────────────────────
test("segundo responsável: cria a criança a partir do cadastro e tem o próprio vínculo", async ({
  page,
}) => {
  tokenPai = await novoConvite(guardianPai);
  await entrar(page, EMAIL.pai);
  await page.goto(`/convite-familia/${tokenPai}`);
  await page.getByTestId("caixa-vinculo").check();
  await page.getByTestId("aceitar").click();
  await page.getByRole("radio", { name: /Criar a partir do cadastro da clínica/ }).click();
  await expect(page.getByText(`Vamos criar o perfil "${NOME}`)).toBeVisible();
  await page.getByTestId("conectar").click();
  await expect(page.getByTestId("convite-pronto")).toBeVisible({ timeout: 15_000 });

  const { data: links } = await admin
    .from("patient_child_links")
    .select("id, child_id, accepted_by_user_id, status")
    .eq("patient_id", patientId)
    .eq("status", "ativo");
  expect(links!.map((l) => l.accepted_by_user_id).sort()).toEqual([ids.mae, ids.pai].sort());
  const doPai = links!.find((l) => l.accepted_by_user_id === ids.pai)!;
  criancasCriadas.push(doPai.child_id);
});

test("Quem acompanha: o pai desfaz só o vínculo dele", async ({ page }) => {
  await entrar(page, EMAIL.pai);
  await page.goto("/compartilhamentos");
  const secao = page.getByTestId("clinicas-acompanham");
  await expect(secao.getByText("Clínica QA").first()).toBeVisible({ timeout: 15_000 });
  // As abas antigas da página (fora da C) têm contraste baixo: achado no LEIA-ME.
  await semViolacoes(page, "[data-testid=clinicas-acompanham]");
  await semRolagemHorizontal(page);
  await print(page, "c2-t12-quem-acompanha");
  await secao
    .getByRole("button", { name: /Desfazer conexão/ })
    .first()
    .click();
  const dlg = page.getByRole("alertdialog").or(page.getByRole("dialog"));
  await dlg.getByRole("button", { name: /^Desfazer/ }).click();
  await expect(page.getByText("Conexão desfeita. A Clínica QA foi avisada.")).toBeVisible();
  const { data } = await admin
    .from("patient_child_links")
    .select("accepted_by_user_id, status")
    .eq("patient_id", patientId);
  expect(data!.find((l) => l.accepted_by_user_id === ids.pai && l.status === "ativo")).toBeFalsy();
  expect(data!.find((l) => l.accepted_by_user_id === ids.mae)?.status).toBe("ativo");
});

test("responsável não legal (cuidadora) e convite vencido (E1) têm saída", async ({ page }) => {
  tokenPai = await novoConvite(guardianPai);
  await admin.from("patient_guardians").update({ is_legal_guardian: false }).eq("id", guardianPai);
  await entrar(page, EMAIL.pai);
  await page.goto(`/convite-familia/${tokenPai}`);
  await expect(
    page.getByRole("status").filter({ hasText: "Só o responsável legal" }),
  ).toBeVisible();
  await expect(page.getByTestId("ir-inicio")).toHaveText("Ir para o início");
  await semViolacoes(page);
  await print(page, "c2-t6-cuidador");

  await admin.from("patient_guardians").update({ is_legal_guardian: true }).eq("id", guardianPai);
  const ontem = new Date(Date.now() - 86_400_000).toISOString();
  const { error } = await admin
    .from("patient_link_invites")
    .update({ created_at: new Date(Date.now() - 2 * 86_400_000).toISOString(), expires_at: ontem })
    .eq("patient_id", patientId)
    .eq("guardian_id", guardianPai)
    .is("used_at", null)
    .is("revoked_at", null);
  if (error) throw error;
  await page.reload();
  await expect(page.getByRole("heading", { name: "Convite vencido" })).toBeVisible();
  await expect(page.getByTestId("ir-inicio")).toHaveText("Ir para o início");
  await semViolacoes(page);
  await print(page, "c2-t6-vencido");
  await page.getByTestId("ir-inicio").click();
  await expect(page).toHaveURL(/\/dashboard/);
});
