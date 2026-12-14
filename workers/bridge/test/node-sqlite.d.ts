declare module "node:sqlite" {
  export class DatabaseSync {
    constructor(path: string);
    prepare(statement: string): {
      all(...bindings: unknown[]): unknown[];
      run(...bindings: unknown[]): unknown;
    };
    close(): void;
  }
}
