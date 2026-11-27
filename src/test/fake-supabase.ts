// Supabase falso em memória para testes unitários de autorização.
// Suporta o subconjunto usado pelas guardas: from().select().eq().not().is()
// .maybeSingle()/.single() e await direto. Só dados fictícios.
export type Row = Record<string, unknown>;

export function createFakeSupabase(tables: Record<string, Row[]>) {
  class Query {
    private filters: Array<(r: Row) => boolean> = [];
    constructor(private table: string) {}
    select(_cols?: string) { return this; }
    eq(col: string, val: unknown) { this.filters.push((r) => r[col] === val); return this; }
    is(col: string, val: unknown) { this.filters.push((r) => (val === null ? r[col] == null : r[col] === val)); return this; }
    not(col: string, op: string, val: unknown) {
      if (op === "is" && val === null) this.filters.push((r) => r[col] != null);
      return this;
    }
    order() { return this; }
    limit() { return this; }
    private rows() { return (tables[this.table] ?? []).filter((r) => this.filters.every((f) => f(r))); }
    async maybeSingle() { return { data: this.rows()[0] ?? null, error: null }; }
    async single() {
      const r = this.rows();
      return r.length === 1 ? { data: r[0], error: null } : { data: null, error: { message: "not found" } };
    }
    then<T>(resolve: (v: { data: Row[]; error: null }) => T) { return Promise.resolve({ data: this.rows(), error: null }).then(resolve); }
  }
  return { from: (table: string) => new Query(table) };
}
