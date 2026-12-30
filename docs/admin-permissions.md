# Admin permissions

Status: **done** (live since 2026-12-30)

The agent that implements this changes the status to `doing`, and to `done` when it is live.

## Goal

1. The two current users keep full read and write access everywhere.
2. Each new user gets access per area of the admin, chosen by an owner.
3. An AI app connected over MCP can do what its user can do, and never more.

## What is there today

- **Owners** are the ids in the `ADMIN_USERS` secret. Only they open `/admin/members`.
- **Members** are rows in `admin_members`. An owner invites and removes them at `/admin/members`. Every member can do everything except manage members.
- MCP checks on every call that the person is still an admin, but not what they may do.
- MCP has tools for events, places and WhatsApp groups (groups are read-only). It has none for pages, team or registrations.
- Every admin sees all connected AI apps at `/admin/connections`, and can disconnect those of other people.

## Decisions

The owner answered on 2026-12-30:

1. Both current users are full admins.
2. An area that is not chosen is closed. People, permissions and connections are managed together, around `/admin/connections`, with a simpler flow and guides.
3. MCP also gets tools for pages, team and WhatsApp groups.
4. Only full admins see reports, CSV files and tables with family data. None of it goes through MCP.
5. Events, places, groups and links are one permission.

Added on the same day: logos of the AI apps, a friendlier admin, and a search with ⌘K.

## Permissions

| Area | Covers | Levels |
| --- | --- | --- |
| Events | Events, places, WhatsApp groups, links and QR codes | None, view, edit |
| Pages | `/admin/pages` | None, view, edit |
| Team | `/admin/team` | None, view, edit |
| AI apps | Connecting apps over MCP | On or off |
| Full admin | Everything above, and reports, registrations and family data | On or off |

Owners (`ADMIN_USERS`) and the managers they choose manage people and permissions. Members from before the change keep full access.

## Managing people

- **Add:** email, name and permissions at `/admin/members`.
- **Change:** open the person's row and save. It applies at once, also to connected apps.
- **Revoke MCP only:** turn off "אפליקציות AI" in the row. Connections and keys are deleted.
- **Disconnect one app:** the button beside it, in the row or at `/admin/connections`.
- **Remove:** "הסרת גישה" in the row. The admin and all connections end together.

## Rollout

1. PR into `dev`. The migration runs there by itself.
2. Check on dev with one limited member and one connected AI app.
3. The owner applies `0015_member_permissions.sql` to production, with a restore point first, as `AGENTS.md` describes.
4. PR into `main`.
5. At `/admin/members`, check that the second user shows "מנהל הרשאות" after the owner turned it on.

## Follow-up answers

The owner answered on 2026-12-30:

1. Both current users manage permissions for now, through a switch in the admin instead of the secret: "ניהול אנשים והרשאות". Only an owner (`ADMIN_USERS`) turns it on or off.
2. "Images for the LLMs" meant the logos of the apps. Uploading photos over MCP stays closed.
