// M7 · #99: terapeuta não lê paciente de outro terapeuta.
import { describe, it, expect, vi } from "vitest";
import { createFakeSupabase } from "@/test/fake-supabase";

const db = createFakeSupabase({
  children: [
    { id: "crianca-t1", user_id: "terapeuta-1", name: "Paciente QA 1" },
    { id: "crianca-t2", user_id: "terapeuta-2", name: "Paciente QA 2" },
  ],
});
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: db }));

const { therapistOwnsChild } = await import("@/lib/therapist-access.server");

describe("#99 isolamento entre terapeutas", () => {
  it("terapeuta é dono do próprio paciente", async () => {
    expect(await therapistOwnsChild("terapeuta-1", "crianca-t1")).toBe(true);
  });

  it("terapeuta não é dono de paciente de outro terapeuta", async () => {
    expect(await therapistOwnsChild("terapeuta-1", "crianca-t2")).toBe(false);
    expect(await therapistOwnsChild("terapeuta-1", "inexistente")).toBe(false);
  });
});
