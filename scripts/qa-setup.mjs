#!/usr/bin/env node
// Seed fictício "QA" para o ambiente de testes (Supabase "TEAmo - Dev").
//
// Cria, de forma idempotente:
//   - contas fictícias (domínio reservado example.com, sem e-mail enviado):
//     1 coordenação de clínica, 3 terapeutas, 5 famílias, 1 conta da suíte E2E
//     (premium) e 1 conta com e-mail NÃO confirmado (teste do problema 1);
//   - 1 "Clínica QA" com 2 salas, 3 terapeutas, 6 pacientes fictícios
//     (fila -> cadastro aprovado), agenda recorrente, sessões das próximas
//     2 semanas e da semana passada, e 4 autorizações de convênio fictícias;
//   - 6 crianças fictícias nas 5 famílias, com agenda (terapia, consulta,
//     medicação, escola) e 1 profissional sem e-mail ("Dra. Fictícia QA").
//
// Segurança:
//   - ABORTA se a URL apontar para o projeto de produção.
//   - Exige QA_SETUP_CONFIRM=lrbpuznfwqzhqudptnyj (ref do projeto de testes).
//   - Senhas são geradas aqui e gravadas só em QA_CREDENTIALS_FILE (chmod 600,
//     fora do repositório). Nada de senha ou chave no stdout.
//
// Uso:
//   SUPABASE_URL=https://<ref-de-testes>.supabase.co \
//   SUPABASE_SERVICE_ROLE_KEY=<chave secreta do projeto de TESTES> \
//   QA_SETUP_CONFIRM=<ref-de-testes> \
//   QA_CREDENTIALS_FILE=$HOME/.teamo-qa-credentials.json \
//   node scripts/qa-setup.mjs
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const PRODUCTION_REF = "oguqnqdqqqzvfrdztykz";
const url = process.env.SUPABASE_URL ?? "";
const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const confirm = process.env.QA_SETUP_CONFIRM ?? "";
const credFile = process.env.QA_CREDENTIALS_FILE ?? "";

function die(msg) {
  console.error(`qa-setup: ${msg}`);
  process.exit(1);
}
if (!url || !key) die("defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY do projeto de TESTES");
if (url.includes(PRODUCTION_REF)) die("URL de PRODUÇÃO detectada. Abortado.");
const ref = new URL(url).hostname.split(".")[0];
if (confirm !== ref) die(`QA_SETUP_CONFIRM precisa ser igual ao ref do projeto (${ref})`);
if (!credFile) die("defina QA_CREDENTIALS_FILE (fora do repositório)");

const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

// UUID determinístico a partir de um rótulo (idempotência entre execuções).
function qid(label) {
  const h = createHash("sha256").update(`teamo-qa:${label}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (d, n) => new Date(d.getTime() + n * 86400000);
// Horário de São Paulo (UTC-3, sem horário de verão desde 2019) -> UTC.
const spToUtc = (dateStr, hh, mm = 0) =>
  new Date(`${dateStr}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00-03:00`);

async function must(label, p) {
  const { error, data } = await p;
  if (error) die(`${label}: ${error.message}`);
  return data;
}

// ── 1. Contas ───────────────────────────────────────────────────────────────
const ACCOUNTS = [
  {
    key: "coord",
    email: "qa-coordenacao@example.com",
    name: "Coordenação QA",
    type: "clinic_coordinator",
  },
  {
    key: "t1",
    email: "qa-terapeuta-1@example.com",
    name: "Terapeuta QA 1",
    type: "therapist",
    specialty: "Psicologia (ABA)",
    council: "CRP",
  },
  {
    key: "t2",
    email: "qa-terapeuta-2@example.com",
    name: "Terapeuta QA 2",
    type: "therapist",
    specialty: "Fonoaudiologia",
    council: "CRFa",
  },
  {
    key: "t3",
    email: "qa-terapeuta-3@example.com",
    name: "Terapeuta QA 3",
    type: "therapist",
    specialty: "Terapia Ocupacional",
    council: "CREFITO",
  },
  ...[1, 2, 3, 4, 5].map((n) => ({
    key: `f${n}`,
    email: `qa-familia-${n}@example.com`,
    name: `Família QA ${n}`,
    type: "parent",
  })),
  { key: "e2e", email: "qa-e2e@example.com", name: "Conta E2E QA", type: "parent", premium: true },
  {
    key: "unconfirmed",
    email: "qa-nao-confirmado@example.com",
    name: "Conta QA não confirmada",
    type: "parent",
    unconfirmed: true,
  },
];

const creds = existsSync(credFile) ? JSON.parse(readFileSync(credFile, "utf8")) : {};
const existing = new Map();
for (let page = 1; ; page++) {
  const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
  if (error) die(`listUsers: ${error.message}`);
  for (const u of data.users) existing.set(u.email, u.id);
  if (data.users.length < 200) break;
}

const uid = {};
for (const a of ACCOUNTS) {
  creds[a.email] ??= randomBytes(18).toString("base64url");
  if (existing.has(a.email)) {
    uid[a.key] = existing.get(a.email);
    await must(
      `senha ${a.key}`,
      db.auth.admin.updateUserById(uid[a.key], { password: creds[a.email] }),
    );
  } else {
    const data = await must(
      `createUser ${a.key}`,
      db.auth.admin.createUser({
        email: a.email,
        password: creds[a.email],
        email_confirm: !a.unconfirmed,
        user_metadata: { user_type: a.type, full_name: a.name, qa: true },
      }),
    );
    uid[a.key] = data.user.id;
  }
  await must(
    `profile ${a.key}`,
    db
      .from("profiles")
      .update({
        full_name: a.name,
        user_type: a.type,
        terms_accepted_at: new Date().toISOString(),
        ...(a.type === "parent" ? { parent_plan: a.premium ? "premium" : "free" } : {}),
        ...(a.type === "therapist" ? { therapist_plan: "free" } : {}),
      })
      .eq("id", uid[a.key]),
  );
}
writeFileSync(credFile, JSON.stringify(creds, null, 2));
chmodSync(credFile, 0o600);

const therapists = ACCOUNTS.filter((a) => a.type === "therapist");
await must(
  "therapist_profiles",
  db.from("therapist_profiles").upsert(
    therapists.map((t, i) => ({
      user_id: uid[t.key],
      specialty: t.specialty,
      council_type: t.council,
      council_number: `QA-000${i + 1}`,
      council_state: "SP",
      bio: "Perfil fictício para testes (QA).",
      attendance_setting: "clinica",
      attendance_modality: "presencial",
      patient_count_range: "6-10",
      weekly_hours_range: "20-30h",
    })),
    { onConflict: "user_id" },
  ),
);

// ── 2. Clínica ──────────────────────────────────────────────────────────────
const clinicId = qid("clinic");
await must(
  "clinic",
  db.from("clinics").upsert({
    id: clinicId,
    name: "Clínica QA",
    slug: "clinica-qa",
    owner_id: uid.coord,
    services: ["ABA", "Fonoaudiologia", "Terapia Ocupacional"],
    address: { cidade: "Cidade Fictícia", uf: "SP", observacao: "endereço fictício (QA)" },
  }),
);
await must(
  "clinic_members",
  db.from("clinic_members").upsert([
    {
      id: qid("m-coord"),
      clinic_id: clinicId,
      user_id: uid.coord,
      role: "coordinator",
      joined_at: new Date().toISOString(),
    },
    ...therapists.map((t) => ({
      id: qid(`m-${t.key}`),
      clinic_id: clinicId,
      user_id: uid[t.key],
      role: "therapist",
      joined_at: new Date().toISOString(),
    })),
  ]),
);
const rooms = [qid("room-1"), qid("room-2")];
await must(
  "clinic_rooms",
  db.from("clinic_rooms").upsert([
    {
      id: rooms[0],
      clinic_id: clinicId,
      name: "Sala QA 1",
      capacity: 2,
      resources: ["mesa", "tatame"],
      active: true,
    },
    {
      id: rooms[1],
      clinic_id: clinicId,
      name: "Sala QA 2",
      capacity: 4,
      resources: ["espelho"],
      active: true,
    },
  ]),
);

// ── 3. Crianças, fila, cadastro e convênio ─────────────────────────────────
// 6 crianças em 5 famílias (a família 1 tem duas).
const KIDS = [
  { key: "k1", family: "f1", name: "Criança QA Ana", birth: "2019-03-14", pay: "convenio" },
  { key: "k2", family: "f1", name: "Criança QA Bento", birth: "2021-07-02", pay: "convenio" },
  { key: "k3", family: "f2", name: "Criança QA Caio", birth: "2018-11-20", pay: "convenio" },
  { key: "k4", family: "f3", name: "Criança QA Duda", birth: "2020-01-09", pay: "particular" },
  { key: "k5", family: "f4", name: "Criança QA Enzo", birth: "2017-05-30", pay: "convenio" },
  { key: "k6", family: "f5", name: "Criança QA Flor", birth: "2022-02-17", pay: "particular" },
];
const fam = (k) => ACCOUNTS.find((a) => a.key === k);

await must(
  "children",
  db.from("children").upsert(
    KIDS.map((k) => ({
      id: qid(`child-${k.key}`),
      user_id: uid[k.family],
      name: k.name,
      birth_date: k.birth,
      relation: "responsavel",
      created_by_type: "parent",
      diagnoses: ["TEA (fictício)"],
    })),
  ),
);

await must(
  "queue_entries",
  db.from("queue_entries").upsert(
    KIDS.map((k, i) => ({
      id: qid(`queue-${k.key}`),
      clinic_id: clinicId,
      child_name: k.name,
      child_birthdate: k.birth,
      child_diagnosis: "TEA (fictício)",
      modalidades: ["ABA"],
      responsavel_nome: fam(k.family).name,
      responsavel_email: fam(k.family).email,
      factor_a: { sem_servico_atual: i % 2 === 0, diagnose_recente: i < 2, idade_critica: i === 5 },
      factor_b: { comportamento_desafio: i % 3 === 0, gravidade: "moderado" },
      factor_c: { renda_baixa: i % 2 === 1, responsavel_solo: false, distancia_km: 5 },
      status: "agendado",
    })),
  ),
);

await must(
  "patient_profiles",
  db.from("patient_profiles").upsert(
    KIDS.map((k) => ({
      id: qid(`patient-${k.key}`),
      clinic_id: clinicId,
      queue_entry_id: qid(`queue-${k.key}`),
      child_full_name: k.name,
      child_birthdate: k.birth,
      guardians: [{ nome: fam(k.family).name, email: fam(k.family).email, ficticio: true }],
      payment_type: k.pay,
      insurance_data:
        k.pay === "convenio"
          ? { operadora: "Convênio Fictício QA", carteirinha: `QA-${k.key.toUpperCase()}-0000` }
          : null,
      consent_given: true,
      consent_date: new Date().toISOString(),
      status: "aprovado",
      approved_by: uid.coord,
      approved_at: new Date().toISOString(),
    })),
  ),
);

const today = new Date();
const insured = KIDS.filter((k) => k.pay === "convenio");
const auths = insured.map((k, i) => ({
  id: qid(`auth-${k.key}`),
  clinic_id: clinicId,
  patient_profile_id: qid(`patient-${k.key}`),
  insurance_plan: "Convênio Fictício QA",
  authorization_number: `QA-AUT-000${i + 1}`,
  // a 3ª vence em 10 dias (status "vencendo"); as demais valem 90 dias
  valid_from: iso(addDays(today, -30)),
  valid_until: iso(addDays(today, i === 2 ? 10 : 60)),
  sessions_authorized: 20,
  status: i === 2 ? "vencendo" : "ativa",
  notes: "Autorização fictícia (QA).",
  created_by: uid.coord,
}));
await must("insurance_authorizations", db.from("insurance_authorizations").upsert(auths));

// ── 4. Agenda da clínica ───────────────────────────────────────────────────
const schedules = KIDS.map((k, i) => ({
  id: qid(`sched-${k.key}`),
  clinic_id: clinicId,
  queue_entry_id: qid(`queue-${k.key}`),
  therapist_user_id: uid[therapists[i % 3].key],
  room_id: rooms[i % 2],
  patient_name: k.name,
  day_of_week: 1 + (i % 5), // segunda a sexta
  start_time: `${String(8 + i).padStart(2, "0")}:00`,
  duration_minutes: 50,
  session_type: "terapeutica",
  starts_on: iso(addDays(today, -14)),
  ends_on: iso(addDays(today, 90)),
  active: true,
}));
await must("clinic_recurring_schedules", db.from("clinic_recurring_schedules").upsert(schedules));

const sessions = [];
for (const s of schedules) {
  const kid = KIDS.find((k) => s.patient_name === k.name);
  const auth = auths.find((a) => a.patient_profile_id === qid(`patient-${kid.key}`));
  for (let d = -7; d <= 14; d++) {
    const day = addDays(today, d);
    if (day.getDay() !== s.day_of_week) continue;
    sessions.push({
      id: qid(`session-${s.id}-${iso(day)}`),
      clinic_id: clinicId,
      recurring_schedule_id: s.id,
      therapist_user_id: s.therapist_user_id,
      room_id: s.room_id,
      patient_name: s.patient_name,
      session_date: iso(day),
      start_time: s.start_time,
      duration_minutes: 50,
      session_type: "terapeutica",
      status: "agendada",
      insurance_authorization_id: auth?.id ?? null,
    });
  }
}
// ignoreDuplicates: não reabre sessão já "realizada" (evita debitar a cota de novo).
await must(
  "clinic_sessions",
  db.from("clinic_sessions").upsert(sessions, { ignoreDuplicates: true }),
);
// Sessões passadas viram "realizada" (o gatilho debita a cota do convênio só
// na transição, então rodar de novo não debita duas vezes).
await must(
  "clinic_sessions realizadas",
  db
    .from("clinic_sessions")
    .update({ status: "realizada" })
    .eq("clinic_id", clinicId)
    .lt("session_date", iso(today))
    .eq("status", "agendada"),
);

// ── 5. Agenda das famílias ─────────────────────────────────────────────────
await must(
  "professionals",
  db.from("professionals").upsert({
    id: qid("prof-f1"),
    user_id: uid.f1,
    name: "Dra. Fictícia QA",
    specialty: "Neuropediatria",
    email: "",
  }),
);
const events = [];
KIDS.forEach((k, i) => {
  const owner = uid[k.family];
  const childId = qid(`child-${k.key}`);
  for (const w of [0, 1]) {
    const day = iso(addDays(today, 1 + i + w * 7));
    events.push({
      id: qid(`ev-ter-${k.key}-${w}`),
      user_id: owner,
      child_id: childId,
      type: "terapia",
      title: "Terapia ABA (QA)",
      professional_name_raw: therapists[i % 3].name,
      start_at: spToUtc(day, 8 + i).toISOString(),
      end_at: spToUtc(day, 9 + i).toISOString(),
      locale: "Clínica QA",
      status: "upcoming",
      type_data: {},
    });
  }
  const consulta = iso(addDays(today, 3 + i));
  events.push({
    id: qid(`ev-con-${k.key}`),
    user_id: owner,
    child_id: childId,
    type: "consulta",
    title: "Consulta de rotina (QA)",
    professional_id: k.family === "f1" ? qid("prof-f1") : null,
    professional_name_raw: k.family === "f1" ? null : "Profissional Fictício QA",
    start_at: spToUtc(consulta, 14).toISOString(),
    end_at: spToUtc(consulta, 15).toISOString(),
    status: "upcoming",
    type_data: {},
  });
  events.push({
    id: qid(`ev-esc-${k.key}`),
    user_id: owner,
    child_id: childId,
    type: "escola",
    title: "Reunião na escola (QA)",
    start_at: spToUtc(iso(addDays(today, 5)), 10).toISOString(),
    status: "upcoming",
    type_data: {},
  });
});
// Evento às 23h de São Paulo (02h UTC do dia seguinte): valida a correção de datas.
const late = iso(addDays(today, 2));
events.push({
  id: qid("ev-23h-k1"),
  user_id: uid.f1,
  child_id: qid("child-k1"),
  type: "medicacao",
  title: "Medicação noturna 23h (QA)",
  start_at: spToUtc(late, 23).toISOString(),
  status: "upcoming",
  type_data: {},
});
await must("agenda_events", db.from("agenda_events").upsert(events));

// ── Resumo (sem segredos) ──────────────────────────────────────────────────
const count = async (t, f) => {
  let q = db.from(t).select("*", { count: "exact", head: true });
  if (f) q = f(q);
  const { count: n, error } = await q;
  if (error) die(`count ${t}: ${error.message}`);
  return n;
};
console.log(
  JSON.stringify(
    {
      projeto: ref,
      contas: ACCOUNTS.length,
      clinicas: await count("clinics"),
      terapeutas_na_clinica: await count("clinic_members", (q) => q.eq("role", "therapist")),
      criancas: await count("children"),
      pacientes_clinica: await count("patient_profiles"),
      autorizacoes_convenio: await count("insurance_authorizations"),
      agenda_recorrente: await count("clinic_recurring_schedules"),
      sessoes_clinica: await count("clinic_sessions"),
      eventos_agenda_familias: await count("agenda_events"),
      credenciais_em: "QA_CREDENTIALS_FILE (fora do repositório)",
    },
    null,
    2,
  ),
);
