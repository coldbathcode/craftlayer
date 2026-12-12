// Types for verify-all.mjs, used by tests/unit/verification-coverage.test.ts.
type Env = Record<string, string | undefined>;
export interface StepCall {
  command: string;
  args: string[];
  cwd: string;
  env: Env;
  /** Set for steps, never for the cleanup. */
  signal?: AbortSignal;
}
export declare const steps: string[];
export declare const stackSteps: Set<string>;
export declare function isolatedEnv(
  base: Env,
  options: { root: string; project: string; directory: string; port: number },
): Env;
export declare function verifyAll(options: {
  root: string;
  baseEnv: Env;
  project: string;
  directory: string;
  port: number;
  exec: (call: StepCall) => number | Promise<number>;
  readCredentials: (directory: string) => Env;
  removeDirectory: (directory: string) => void;
  log?: (line: string) => void;
  signal?: AbortSignal | undefined;
}): Promise<string[]>;
