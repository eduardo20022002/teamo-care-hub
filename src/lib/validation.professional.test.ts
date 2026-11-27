import { test } from "node:test";
import assert from "node:assert/strict";
import {
  emailSchema,
  hasProfessionalEmail,
  professionalForShareSchema,
  professionalSchema,
  PROFESSIONAL_EMAIL_INVALID_MSG,
  PROFESSIONAL_EMAIL_REQUIRED_FOR_SHARE_MSG,
  signInSchema,
  signUpSchema,
} from "./validation.ts";

const base = { name: "Dra. Exemplo", specialty: "Fonoaudiólogo(a)", phone: "" };

test("profissional: e-mail vazio é aceito e resulta em string vazia", () => {
  const r = professionalSchema.safeParse({ ...base, email: "" });
  assert.equal(r.success, true);
  assert.equal(r.success && r.data.email, "");
});

test("profissional: e-mail só com espaços é aceito como vazio", () => {
  const r = professionalSchema.safeParse({ ...base, email: "   " });
  assert.equal(r.success, true);
  assert.equal(r.success && r.data.email, "");
});

test("profissional: e-mail undefined é aceito", () => {
  const r = professionalSchema.safeParse({ ...base, email: undefined });
  assert.equal(r.success, true);
  assert.equal(r.success && r.data.email, "");
});

test("profissional: e-mail válido é aceito (com trim)", () => {
  const r = professionalSchema.safeParse({ ...base, email: "  nome@clinica.com.br " });
  assert.equal(r.success, true);
  assert.equal(r.success && r.data.email, "nome@clinica.com.br");
});

test("profissional: e-mail inválido é rejeitado com a mensagem nova", () => {
  const r = professionalSchema.safeParse({ ...base, email: "nome@clinica" });
  assert.equal(r.success, false);
  const issue = !r.success ? r.error.issues.find((i) => i.path[0] === "email") : undefined;
  assert.equal(issue?.message, PROFESSIONAL_EMAIL_INVALID_MSG);
  assert.equal(
    PROFESSIONAL_EMAIL_INVALID_MSG,
    "Digite um e-mail válido (ex.: nome@clinica.com.br) ou deixe em branco.",
  );
});

test("compartilhamento: e-mail do profissional continua obrigatório", () => {
  const r = professionalForShareSchema.safeParse({ ...base, email: "" });
  assert.equal(r.success, false);
  const issue = !r.success ? r.error.issues.find((i) => i.path[0] === "email") : undefined;
  assert.equal(issue?.message, PROFESSIONAL_EMAIL_REQUIRED_FOR_SHARE_MSG);
  assert.equal(
    professionalForShareSchema.safeParse({ ...base, email: "nome@clinica.com.br" }).success,
    true,
  );
});

test("hasProfessionalEmail trata vazio, null e undefined como ausente", () => {
  assert.equal(hasProfessionalEmail(""), false);
  assert.equal(hasProfessionalEmail("  "), false);
  assert.equal(hasProfessionalEmail(null), false);
  assert.equal(hasProfessionalEmail(undefined), false);
  assert.equal(hasProfessionalEmail("nome@clinica.com.br"), true);
});

test("login/cadastro: e-mail da pessoa usuária continua obrigatório", () => {
  const empty = emailSchema.safeParse("");
  assert.equal(empty.success, false);
  assert.equal(!empty.success && empty.error.issues[0]?.message, "Informe seu e-mail.");
  assert.equal(emailSchema.safeParse("nome@clinica").success, false);

  assert.equal(signInSchema.safeParse({ email: "", password: "x" }).success, false);
  assert.equal(signInSchema.safeParse({ password: "x" }).success, false);
  assert.equal(
    signUpSchema.safeParse({
      displayName: "Pessoa",
      email: "",
      password: "Senha@123",
      confirmPassword: "Senha@123",
    }).success,
    false,
  );
});
