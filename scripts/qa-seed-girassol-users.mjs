#!/usr/bin/env node
// Seed fictício "Clínica Girassol QA" (doc 60 / doc 51) - CONTAS do Auth.
// Cria (ou reaproveita) as contas @example.com das personas. Idempotente.
// Os dados da clínica vêm depois, de supabase/seed/girassol_qa.sql (psql).
//
// Travas: aborta se a URL for de produção; exige QA_SETUP_CONFIRM=<ref do projeto>.
// Senhas aleatórias só no arquivo QA_CREDENTIALS_FILE (fora do repositório).
//
//   QA_SETUP_CONFIRM=lrbpuznfwqzhqudptnyj SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
//   QA_CREDENTIALS_FILE=~/.teamo-girassol.json node scripts/qa-seed-girassol-users.mjs
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, existsSync, chmodSync } from "node:fs";

const PROD_REF = "oguqnqdqqqzvfrdztykz";
const url = process.env.SUPABASE_URL ?? "";
const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const credFile = process.env.QA_CREDENTIALS_FILE ?? "";
const ref = (url.match(/^https:\/\/([a-z]{20})\.supabase\.co/) ?? [])[1];

if (!url || !key || !credFile) throw new Error("Defina SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY e QA_CREDENTIALS_FILE.");
if (url.includes(PROD_REF) || ref === PROD_REF) throw new Error("Recusado: URL de PRODUÇÃO.");
if (!ref || process.env.QA_SETUP_CONFIRM !== ref) throw new Error(`Confirme com QA_SETUP_CONFIRM=${ref ?? "<ref>"}.`);

const PEOPLE = [
  ["girassol-renata", "Renata Girassol QA"], ["girassol-marcos", "Marcos Girassol QA"],
  ["girassol-joice", "Joice Girassol QA"], ["girassol-claudia", "Cláudia Girassol QA"],
  ["girassol-lucas", "Lucas Girassol QA"], ["girassol-bianca", "Bianca Girassol QA"],
  ["girassol-henrique", "Henrique Girassol QA"], ["girassol-patricia", "Patrícia Girassol QA"],
  ["girassol-ana", "Ana Girassol QA"], ["girassol-carlos", "Carlos Girassol QA"],
  ["girassol-juliana", "Juliana Girassol QA"], ["girassol-lourdes", "Lourdes Girassol QA"],
];

const headers = { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
const creds = existsSync(credFile) ? JSON.parse(readFileSync(credFile, "utf8")) : {};

async function listUsers() {
  const all = [];
  for (let page = 1; page < 50; page++) {
    const r = await fetch(`${url}/auth/v1/admin/users?page=${page}&per_page=200`, { headers });
    if (!r.ok) throw new Error(`listUsers ${r.status}`);
    const { users } = await r.json();
    all.push(...users);
    if (users.length < 200) break;
  }
  return all;
}

const existing = new Map((await listUsers()).map((u) => [u.email, u]));
let created = 0;
for (const [local, name] of PEOPLE) {
  const email = `${local}@example.com`;
  if (existing.has(email)) continue;
  const password = `Qa!${randomBytes(12).toString("base64url")}`;
  const r = await fetch(`${url}/auth/v1/admin/users`, {
    method: "POST", headers,
    body: JSON.stringify({ email, password, email_confirm: true, user_metadata: { full_name: name, qa: true } }),
  });
  if (!r.ok) throw new Error(`createUser ${email}: ${r.status}`);
  creds[email] = password;
  created++;
}
writeFileSync(credFile, JSON.stringify(creds, null, 2));
chmodSync(credFile, 0o600);
console.log(`Contas Girassol QA: ${PEOPLE.length} no total, ${created} criadas agora.`);
