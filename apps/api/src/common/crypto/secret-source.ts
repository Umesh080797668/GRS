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

/**
 * Turns a PEM that went through an env var or a hosting dashboard into one OpenSSL can read.
 * Handles the usual damage: wrapping quotes, literal "\\n" instead of newlines, CRLF line
 * endings, and newlines flattened into spaces. The base64 body is re-wrapped at 64 columns.
 * Text that does not contain a PEM block is returned trimmed and otherwise unchanged.
 */
export function normalizePem(pem: string): string {
  let text = pem.trim();
  if (
    text.length >= 2 &&
    ((text.startsWith('"') && text.endsWith('"')) ||
      (text.startsWith("'") && text.endsWith("'")))
  ) {
    text = text.slice(1, -1).trim();
  }
  text = text.replace(/\\r/g, '').replace(/\\n/g, '\n').replace(/\r/g, '');
  const m = text.match(/-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/);
  if (!m) return text;
  const body = m[2].replace(/\s+/g, '');
  const lines = body.match(/.{1,64}/g) ?? [];
  return `-----BEGIN ${m[1]}-----\n${lines.join('\n')}\n-----END ${m[1]}-----\n`;
}
