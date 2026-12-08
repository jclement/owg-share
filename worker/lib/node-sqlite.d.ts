// Tests only: the slice of Node's built-in SQLite the cleanup test uses. The
// worker program is typed with @cloudflare/workers-types, not Node's types.
declare module "node:sqlite" {
  interface StatementSync {
    run(...params: unknown[]): unknown;
    all(...params: unknown[]): unknown[];
    get(...params: unknown[]): unknown;
  }
  export class DatabaseSync {
    constructor(path: string);
    exec(sql: string): void;
    prepare(sql: string): StatementSync;
  }
}
