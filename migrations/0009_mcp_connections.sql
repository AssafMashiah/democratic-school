-- Claude apps that an admin connected to the MCP server (/mcp). One row per connection, from the approval
-- until it is disconnected or expires. Codes and tokens are kept only as SHA-256 hashes. Times are Unix seconds.
CREATE TABLE mcp_connections (
  id INTEGER PRIMARY KEY,
  admin_id TEXT NOT NULL,
  admin_email TEXT NOT NULL,
  client_id TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  challenge TEXT NOT NULL,
  code_hash TEXT NOT NULL UNIQUE,
  code_expires INTEGER NOT NULL,
  access_hash TEXT UNIQUE,
  access_expires INTEGER,
  refresh_hash TEXT UNIQUE,
  previous_refresh_hash TEXT,
  refresh_expires INTEGER,
  refreshed_at INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX mcp_connections_previous ON mcp_connections (previous_refresh_hash);
