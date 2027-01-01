/**
 * Compares two OpenAPI documents and lists changes that break existing clients
 * (the dashboard and every installed mobile app version).
 *
 * Breaking:  removed path/operation, removed response code, newly required
 *            parameter, removed parameter, newly required request-body property,
 *            removed response property.
 * Compatible: new operations, new optional parameters/properties.
 */
type Json = any;

function resolve(doc: Json, node: Json): Json {
  let n = node;
  let guard = 0;
  while (n && typeof n === 'object' && n.$ref && guard++ < 10) {
    n = n.$ref.replace(/^#\//, '').split('/').reduce((acc: Json, k: string) => acc?.[k], doc);
  }
  return n;
}

function props(doc: Json, schema: Json): { names: Set<string>; required: Set<string> } {
  const s = resolve(doc, schema) || {};
  const names = new Set<string>(Object.keys(s.properties || {}));
  const required = new Set<string>(s.required || []);
  for (const part of s.allOf || []) {
    const p = props(doc, part);
    p.names.forEach((n) => names.add(n));
    p.required.forEach((n) => required.add(n));
  }
  return { names, required };
}

function bodySchema(doc: Json, op: Json): Json {
  return resolve(doc, op?.requestBody)?.content?.['application/json']?.schema;
}

function responseSchema(doc: Json, op: Json, code: string): Json {
  return resolve(doc, op?.responses?.[code])?.content?.['application/json']?.schema;
}

export function findBreakingChanges(before: Json, after: Json): string[] {
  const out: string[] = [];
  const methods = ['get', 'post', 'put', 'patch', 'delete'];
  for (const [path, item] of Object.entries<Json>(before.paths || {})) {
    for (const m of methods) {
      const oldOp = item[m];
      if (!oldOp) continue;
      const label = `${m.toUpperCase()} ${path}`;
      const newOp = after.paths?.[path]?.[m];
      if (!newOp) {
        out.push(`${label}: operation removed`);
        continue;
      }
      for (const code of Object.keys(oldOp.responses || {})) {
        if (!newOp.responses?.[code]) out.push(`${label}: response ${code} removed`);
      }
      const oldParams: Json[] = (oldOp.parameters || []).map((p: Json) => resolve(before, p));
      const newParams: Json[] = (newOp.parameters || []).map((p: Json) => resolve(after, p));
      for (const p of oldParams) {
        if (!newParams.some((q) => q.name === p.name && q.in === p.in)) {
          out.push(`${label}: parameter ${p.in}:${p.name} removed`);
        }
      }
      for (const q of newParams) {
        const old = oldParams.find((p) => p.name === q.name && p.in === q.in);
        if (q.required && !old) out.push(`${label}: new required parameter ${q.in}:${q.name}`);
        else if (q.required && !old.required) out.push(`${label}: parameter ${q.in}:${q.name} is now required`);
      }
      const oldBody = props(before, bodySchema(before, oldOp));
      const newBody = props(after, bodySchema(after, newOp));
      for (const r of newBody.required) {
        if (!oldBody.required.has(r)) out.push(`${label}: request property "${r}" is now required`);
      }
      for (const code of Object.keys(oldOp.responses || {})) {
        const oldRes = props(before, responseSchema(before, oldOp, code));
        const newRes = props(after, responseSchema(after, newOp, code));
        for (const n of oldRes.names) {
          if (newRes.names.size > 0 && !newRes.names.has(n)) {
            out.push(`${label}: response ${code} property "${n}" removed`);
          }
        }
      }
    }
  }
  return out;
}

/** Stable key order so snapshots diff cleanly. */
export function canonicalize(value: Json): Json {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, canonicalize(value[k])]),
    );
  }
  return value;
}
