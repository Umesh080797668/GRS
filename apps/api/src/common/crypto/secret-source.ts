import { readFileSync } from 'fs';

/**
 * Reads a secret from `NAME` or, if absent, from the file named by `NAME_FILE`.
 * `_FILE` variables work with Docker/Kubernetes secrets, systemd credentials,
 * Doppler/Infisical/Vault agents and SOPS-decrypted files, so no secret has to
 * sit in a plain environment variable.
 */
export function readSecret(
  name: string,
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  const direct = env[name];
  if (direct && direct.trim().length > 0) return direct;
  const file = env[`${name}_FILE`];
  if (file && file.trim().length > 0) {
    try {
      return readFileSync(file.trim(), 'utf8');
    } catch (err) {
      throw new Error(
        `Cannot read ${name}_FILE (${file}): ${(err as Error).message}`,
      );
    }
  }
  return undefined;
}

/** Turns "\n" escaped PEM text (common in .env files) into real newlines. */
export function normalizePem(pem: string): string {
  return pem.includes('\\n') ? pem.replace(/\\n/g, '\n') : pem;
}
