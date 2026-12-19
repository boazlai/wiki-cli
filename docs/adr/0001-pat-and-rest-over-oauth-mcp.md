# Personal access token over OAuth, REST over MCP

The CLI talks to the wiki's REST API (`/_api`) with a personal access token, not to the MCP endpoint (`/_mcp`) with an OAuth grant. The wiki's OAuth 2.1 grants are accepted on `/_mcp` only, and `/_mcp` has no tool to create a folder (empty, or with a title of its own) — `create_page` only implies folders named after the path segments — while pushing a local directory tree needs folders that the directory structure names. REST also has no MCP per-user request bucket (60 burst / 300 per minute).

## Considered Options

- **OAuth 2.1 + MCP `/_mcp`** — browser sign-in without pasting a token, but grants are refused on `/_api`, no folder tool exists in MCP, and each write needs a second call to queue a render.
- **Open WebUI's `/oauth/clients/mcp:wiki-reg/authorize`** — belongs to Open WebUI's own MCP client (`mcp:wiki-reg`), requires an Open WebUI session and keeps the grant in Open WebUI's database. Not usable from a CLI.

## Consequences

- The user pastes a personal access token once (`wiki login --token` or `WIKI_TOKEN`); no browser sign-in step.
- REST writes store whatever `render` HTML the caller sends and do not queue a render, and the REST re-render route is limited to 10 pages per 5 minutes per user. The CLI therefore produces the page HTML itself from the same markdown pipeline it uses for `lint` and sends it with every create/update.
