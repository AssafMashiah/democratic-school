// The AI apps that may connect to the MCP server, and how. An app is known by the addresses it returns to, so an app
// that is not in this list cannot start a sign-in. It can still use a personal key.
const host = (...names) => new RegExp(`^https://(?:${names.join("|").replaceAll(".", "\\.")})`).source;
const local = "^http://(?:localhost|127\\.0\\.0\\.1|\\[::1\\])(?::\\d{1,5})?";
const page = "[^?#\\s]*$"; // any path on a host that belongs to the app alone

// `document` is the public address that an app uses as its client id. Other apps register and get `id`.
// The Worker never fetches a document: the addresses it lists are repeated here.
const apps = [
  { id: "claude", name: "Claude", document: "https://claude\\.ai/oauth/mcp-oauth-client-metadata", returns: [host("claude.ai", "claude.com") + "/api/mcp/auth_callback$"] },
  { id: "claude-code", name: "Claude Code", document: "https://claude\\.ai/oauth/claude-code-client-metadata", returns: [local + "/callback$"] },
  { id: "chatgpt", name: "ChatGPT", document: "https://chatgpt\\.com/oauth/(?:[\\w-]+/)?client\\.json",
    returns: [host("chatgpt.com") + "/connector_platform_oauth_redirect$", host("chatgpt.com") + "/connector/oauth/[\\w-]+$"] },
  // Google gives this host to many services. The rest of the address says that it is a custom app in Gemini.
  // Google asks that a refresh token stays the same.
  { id: "gemini", name: "Gemini", returns: [host("oauth-redirect.googleusercontent.com") + "/[ar]/user_bound_custom-mcp-[^/?#\\s]+$"], keepsRefresh: true },
  { id: "grok", name: "Grok", returns: [host("grok.com", "console.x.ai") + "/connectors-oauth-exchange-code/?$"] },
  { id: "mistral", name: "Mistral", returns: [host("callback.mistral.ai") + "/" + page] },
  { id: "perplexity", name: "Perplexity", returns: [host("www.perplexity.ai", "enterprise.perplexity.ai") + "/rest/connections/oauth_callback$"] },
  // Grok's own bot signs in with the document of Cursor.
  { id: "cursor", name: "Cursor", document: "https://cursor\\.com/oauth/mcp-client\\.json", returns: [
    host("www.cursor.com") + "/(?:agents|bot)/mcp/oauth/callback$", host("grok.com") + "/connectors-oauth-exchange-code/?$", local + "/callback$"] },
  { id: "vscode", name: "VS Code", document: "https://vscode\\.dev/oauth/client-metadata\\.json",
    returns: [host("vscode.dev", "insiders.vscode.dev") + "/redirect/?$", local + "/(?:callback)?$"] },
  // Gemini CLI, Codex and other programs that open the browser on the same computer.
  { id: "computer", name: "אפליקציה במחשב הזה", returns: [local + "(?:/" + page + "|$)"] },
].map(app => ({ ...app, document: app.document && new RegExp(`^${app.document}$`), returns: app.returns.map(source => new RegExp(source)) }));

const returnsTo = (app, address) => URL.canParse(address) && app.returns.some(pattern => pattern.test(address));
export const appOf = clientId => apps.find(app => app.id === clientId || app.document?.test(clientId));

// The app that asks, when the address it wants to return to is its own.
export function askingApp(clientId, address) {
  const app = appOf(clientId);
  return app && returnsTo(app, address) ? app : null;
}

// The app that knows most of these addresses, with the addresses that it may use. Null when no app knows any.
// Any program can open an address on the same computer, so that alone never counts as a named app.
export function registeringApp(addresses) {
  const [best] = apps.map(app => ({ app, known: addresses.filter(address => returnsTo(app, address)) }))
    .filter(({ app, known }) => app.id === "computer" || known.some(address => address.startsWith("https:")))
    .sort((a, b) => b.known.length - a.known.length);
  return best.known.length ? best : null;
}

// The logos are in static/images/app-<logo>.svg, from LobeHub's icons (MIT licence, https://github.com/lobehub/lobe-icons).
const logos = { "Claude Code": "claude-code", Claude: "claude", ChatGPT: "chatgpt", "Gemini CLI": "gemini-cli", Gemini: "gemini", MiniMax: "minimax", Grok: "grok",
  Mistral: "mistral", Perplexity: "perplexity", Manus: "manus", Cursor: "cursor", Copilot: "copilot" };
// The logo of a connection. A personal key has the name that its owner typed, so only the exact name of an app counts.
export const logoOf = name => Object.entries(logos).find(([app]) => app.toLowerCase() === String(name).trim().toLowerCase())?.[1];

const mcpName = "Democratic school events";
const signIn = "נכנסים לניהול ומאשרים.";

// What the admin page shows for each app. `address` is the address of the MCP server.
// `way` is "sign-in", "key", "away" (not in Israel) or "none".
export const guides = address => [
  { name: "Claude", logo: "claude", way: "sign-in", link: "https://claude.ai/customize/connectors?" + new URLSearchParams({ modal: "add-custom-connector", connectorName: mcpName, connectorUrl: address }),
    steps: ["פותחים את הקישור. השם והכתובת כבר ממולאים.", "Add, ואז Connect.", signIn] },
  { name: "ChatGPT", logo: "chatgpt", way: "sign-in", link: "https://chatgpt.com/plugins", note: "החיבור נעשה באתר, במחשב. האפשרות תלויה בחשבון, ולא בכל חשבון היא מופיעה.",
    steps: ["אם אין כפתור הוספה: ב־Settings, Security מפעילים Developer mode.", "ב־Plugins: פלוס, ואז Add custom MCP server.", "מדביקים את הכתובת ובוחרים OAuth.", signIn] },
  { name: "Gemini", logo: "gemini", way: "away", link: "https://gemini.google.com", note: "Google פתחה את זה רק בארצות הברית, באנגלית ובחשבון אישי, ולכן בישראל זה כנראה לא יופיע. Gemini CLI עובד בכל מקום.",
    steps: ["Settings, ואז Connected Apps, ואז Add a custom app.", "מדביקים את הכתובת.", signIn] },
  { name: "Gemini CLI", logo: "gemini-cli", way: "sign-in", code: `gemini mcp add --transport http school ${address}`, steps: ["מריצים את הפקודה.", "בתוך Gemini: /mcp auth school", signIn] },
  { name: "MiniMax", logo: "minimax", way: "key", note: "MiniMax Code אינו תומך בכניסה מהדפדפן לשרת כזה, ולכן צריך מפתח אישי.",
    steps: ["יוצרים כאן מפתח אישי.", "ב־MiniMax Code: ניהול התוספים, MCP Servers, JSON.", "מדביקים את ההגדרות שיופיעו עם המפתח."] },
  { name: "Grok", logo: "grok", way: "sign-in", link: "https://grok.com/connectors", steps: ["New Connector, ואז Custom.", "מדביקים את הכתובת.", signIn] },
  { name: "Mistral", logo: "mistral", way: "sign-in", link: "https://chat.mistral.ai", steps: ["Connectors, ואז Add Connector, ואז Custom MCP Connector.", "שם בלי רווחים, למשל school, והכתובת. אחר כך Connect.", signIn] },
  { name: "Perplexity", logo: "perplexity", way: "sign-in", link: "https://www.perplexity.ai", steps: ["Plugins, ואז Add custom, ואז Add MCP connector, ואז Remote.", "מדביקים את הכתובת ובוחרים OAuth, ואז Connect.", signIn] },
  { name: "Manus", logo: "manus", way: "key", link: "https://manus.im", steps: ["יוצרים כאן מפתח אישי.", "Settings, Integrations, Custom MCP Servers, Add Server.", "מדביקים את הכתובת, בוחרים Bearer token ומדביקים את המפתח."] },
  { name: "Cursor, VS Code, Codex", logo: "cursor", way: "sign-in", steps: ["מוסיפים שרת MCP מרוחק (HTTP) עם הכתובת.", signIn, "אם הכניסה לא עובדת, אפשר להשתמש במפתח אישי."] },
  { name: "Copilot, Meta AI", logo: "copilot", way: "none", note: "האפליקציות לצרכנים אינן מאפשרות להוסיף שרת MCP משלך. ב־Copilot זה אפשרי רק בחשבון ארגוני, דרך מנהל המערכת." },
];

// The settings that MiniMax Code and similar apps take as JSON.
export const keySettings = (address, key) => JSON.stringify({ mcpServers: { school: {
  type: "streamable-http", url: address, headers: { Authorization: "Bearer " + key }, enabled: true,
} } }, null, 2);
