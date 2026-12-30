// Sign-in for the MCP server (OAuth 2.1 with PKCE). An admin approves an AI app on /admin/connect, behind the usual
// admin sign-in, and the app gets its own tokens. An app without this sign-in uses a personal key that the admin made.
// Both open /mcp only: never the admin pages, and never the auth service.
import { accessOf, audit, can } from "./admins.mjs";
import { allow, json, readBytes, readForm, text } from "./http.mjs";
import { appOf, askingApp, registeringApp } from "./mcp-apps.mjs";

export const connectPath = "/admin/connect";
const scope = "events";
const codeLife = 5 * 60;
const accessLife = 60 * 60;
const refreshLife = 30 * 24 * 60 * 60;

const keyLife = 365 * 24 * 60 * 60;
const keyPrefix = "school_";
// A personal key is a row in mcp_connections too, with its name in place of a client id.
const keyClient = "key:";

const now = () => Math.floor(Date.now() / 1000);
const base64url = bytes => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const newSecret = () => base64url(crypto.getRandomValues(new Uint8Array(32)));
const sha256 = async value => base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));
const isSecret = value => /^[\w-]{43}$/.test(value ?? "");

// What the app may read before it signs in, or null for another route.
export function discovery(route, origin) {
  if (route === "/.well-known/oauth-protected-resource" || route === "/.well-known/oauth-protected-resource/mcp") {
    return json({ resource: origin + "/mcp", authorization_servers: [origin], scopes_supported: [scope], bearer_methods_supported: ["header"] });
  }
  if (route !== "/.well-known/oauth-authorization-server") return null;
  return json({
    issuer: origin,
    authorization_endpoint: origin + connectPath,
    token_endpoint: origin + "/oauth/token",
    registration_endpoint: origin + "/oauth/register",
    scopes_supported: [scope],
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    token_endpoint_auth_methods_supported: ["none"],
    code_challenge_methods_supported: ["S256"],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  });
}

// An app without a public document registers first. Nothing is stored: the id only says which known app it is,
// and the addresses in mcp-apps.mjs hold for everybody who uses that id.
export async function registerApp(request, env) {
  if (request.method !== "POST") return json({ error: "invalid_request" }, 405, { allow: "POST" });
  if (!await allow(env, request, "mcp-register")) return json({ error: "temporarily_unavailable" }, 429);
  const bytes = await readBytes(request, 16 * 1024);
  let asked;
  try {
    asked = JSON.parse(new TextDecoder().decode(bytes ?? new Uint8Array()));
  } catch {
    return json({ error: "invalid_client_metadata" }, 400);
  }
  const addresses = Array.isArray(asked?.redirect_uris) ? asked.redirect_uris.filter(address => typeof address === "string").slice(0, 20) : [];
  const found = registeringApp(addresses);
  if (!found) return json({ error: "invalid_redirect_uri", error_description: "This app is not on the list of the site. Use a personal key from /admin/connections." }, 400);
  return json({
    client_id: found.app.id, client_id_issued_at: now(), client_name: found.app.name, redirect_uris: found.known, scope,
    grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none",
  }, 201);
}

// The request of an app to connect, or null when it is not one of the known apps or asks for anything else.
export function readConnection(data, origin) {
  const fields = Object.fromEntries(["client_id", "redirect_uri", "response_type", "code_challenge", "code_challenge_method", "state", "resource"]
    .map(name => [name, data.get(name) ?? ""]));
  const client = askingApp(fields.client_id, fields.redirect_uri);
  if (!client) return null;
  if (fields.response_type !== "code" || fields.code_challenge_method !== "S256" || !isSecret(fields.code_challenge)) return null;
  if (fields.state.length > 8000 || (fields.resource && fields.resource !== origin + "/mcp")) return null;
  return { client, fields, redirect: new URL(fields.redirect_uri) };
}

// The address that takes the admin back to the app, with a code or with a refusal.
export async function answerConnection(env, user, { fields, redirect }, origin, approved) {
  const target = new URL(redirect);
  if (approved) {
    const code = newSecret();
    await env.DB.batch([
      env.DB.prepare("DELETE FROM mcp_connections WHERE COALESCE(refresh_expires, code_expires) < ?").bind(now()),
      env.DB.prepare(`INSERT INTO mcp_connections (admin_id, admin_email, client_id, redirect_uri, challenge, code_hash, code_expires)
        VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .bind(user.id, user.email, fields.client_id, fields.redirect_uri, fields.code_challenge, await sha256(code), now() + codeLife),
      audit(env, user, "mcp.connect"),
    ]);
    target.searchParams.set("code", code);
  } else {
    target.searchParams.set("error", "access_denied");
  }
  if (fields.state) target.searchParams.set("state", fields.state);
  target.searchParams.set("iss", origin);
  return target.href;
}

// Owners see the connections of everybody, and others only their own.
export async function connections(env, user) {
  const { results } = await env.DB.prepare(`SELECT id, admin_id, admin_email, client_id, refreshed_at, refresh_expires FROM mcp_connections
    WHERE refresh_expires > ? AND (? = 1 OR admin_id = ?) ORDER BY id DESC`).bind(now(), can(user, "people") ? 1 : 0, user.id).all();
  return results.map(row => row.client_id.startsWith(keyClient)
    ? { ...row, key: true, name: row.client_id.slice(keyClient.length) } : { ...row, name: appOf(row.client_id)?.name ?? row.client_id });
}

// A key for an app that cannot sign in. It is shown once and kept only as a hash. Null when the name is not valid.
export async function createKey(env, user, data) {
  const name = text(data.get("name"));
  if (!name || name.length > 60) return null;
  const key = keyPrefix + newSecret();
  const until = now() + keyLife;
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO mcp_connections (admin_id, admin_email, client_id, redirect_uri, challenge, code_hash, code_expires,
      access_hash, access_expires, refresh_expires, refreshed_at) VALUES (?, ?, ?, '', '', ?, 0, ?, ?, ?, ?)`)
      .bind(user.id, user.email, keyClient + name, await sha256(newSecret()), await sha256(key), until, until, now()),
    audit(env, user, "mcp.key"),
  ]);
  return { name, key };
}

// False when there is no such connection, or when it belongs to somebody else and the person is not an owner.
export async function disconnect(env, user, id) {
  if (!(await connections(env, user)).some(row => row.id === id)) return false;
  await env.DB.batch([env.DB.prepare("DELETE FROM mcp_connections WHERE id = ?").bind(id), audit(env, user, "mcp.disconnect", id)]);
  return true;
}

const refused = (error = "invalid_grant", status = 400) => json({ error }, status);
// The person behind a connection with what they may do now, or null when they may not connect apps (any more).
async function adminOf(row, env) {
  const user = { id: row.admin_id, email: row.admin_email };
  user.access = await accessOf(user, env);
  return can(user, "ai") ? user : null;
}
const drop = (env, row) => env.DB.prepare("DELETE FROM mcp_connections WHERE id = ?").bind(row.id).run();

// New tokens for a connection. `guard` makes sure that a code or a refresh token works once, also for two requests together.
async function issue(env, row, guard, value, kept) {
  const [access, refresh] = [newSecret(), kept ?? newSecret()];
  const result = await env.DB.prepare(`UPDATE mcp_connections SET access_hash = ?, access_expires = ?, previous_refresh_hash = ${kept ? "NULL" : "refresh_hash"},
    refresh_hash = ?, refresh_expires = ?, refreshed_at = ? WHERE id = ? AND ${guard}`)
    .bind(await sha256(access), now() + accessLife, await sha256(refresh), now() + refreshLife, now(), row.id, value).run();
  if (!result.meta.changes) return refused();
  return json({ access_token: access, token_type: "Bearer", expires_in: accessLife, refresh_token: refresh, scope });
}

async function exchangeCode(env, data) {
  const code = data.get("code");
  if (!isSecret(code)) return refused();
  const hash = await sha256(code);
  const row = await env.DB.prepare("SELECT * FROM mcp_connections WHERE code_hash = ?").bind(hash).first();
  if (!row) return refused();
  // A code that comes back a second time may have been stolen, so the connection it made ends too.
  if (row.access_hash) {
    await drop(env, row);
    return refused();
  }
  if (row.code_expires < now() || data.get("client_id") !== row.client_id || data.get("redirect_uri") !== row.redirect_uri ||
      await sha256(data.get("code_verifier") ?? "") !== row.challenge || !await adminOf(row, env)) return refused();
  return issue(env, row, "access_hash IS NULL AND code_hash = ?", hash);
}

async function refresh(env, data) {
  const token = data.get("refresh_token");
  if (!isSecret(token)) return refused();
  const hash = await sha256(token);
  const row = await env.DB.prepare("SELECT * FROM mcp_connections WHERE refresh_hash = ? OR previous_refresh_hash = ?").bind(hash, hash).first();
  if (!row || row.client_id !== data.get("client_id")) return refused();
  if (row.refresh_hash !== hash) {
    // Two refreshes at the same moment are normal. Later, an old token means that somebody else may hold a copy.
    if (row.refreshed_at < now() - 60) await drop(env, row);
    return refused();
  }
  if (row.refresh_expires < now() || !await adminOf(row, env)) return refused();
  return issue(env, row, "refresh_hash = ?", hash, appOf(row.client_id)?.keepsRefresh ? token : undefined);
}

export async function token(request, env) {
  if (request.method !== "POST") return json({ error: "invalid_request" }, 405, { allow: "POST" });
  if (!await allow(env, request, "mcp-token")) return json({ error: "temporarily_unavailable" }, 429);
  if (!request.headers.get("Content-Type")?.startsWith("application/x-www-form-urlencoded")) return refused("invalid_request");
  const data = await readForm(request);
  if (!data) return refused("invalid_request");
  try {
    if (data.get("grant_type") === "authorization_code") return await exchangeCode(env, data);
    if (data.get("grant_type") === "refresh_token") return await refresh(env, data);
    return refused("unsupported_grant_type");
  } catch (error) {
    console.error("MCP sign-in failed:", error.message);
    return json({ error: "temporarily_unavailable" }, 503);
  }
}

// The admin that a request to /mcp acts for, or null. The permissions are read every time.
export async function connectedAdmin(request, env) {
  const value = /^Bearer ((?:school_)?[\w-]{43})$/i.exec(request.headers.get("Authorization") ?? "")?.[1];
  if (!value) return null;
  const row = await env.DB.prepare("SELECT admin_id, admin_email FROM mcp_connections WHERE access_hash = ? AND access_expires > ?")
    .bind(await sha256(value), now()).first();
  return row ? adminOf(row, env) : null;
}

export const challenge = origin => json({ error: "invalid_token" }, 401, {
  "www-authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp", scope="${scope}"`,
});
