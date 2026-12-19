# The CLI renders page HTML itself

Every page the CLI creates or updates carries the `render` HTML that the CLI produced from its own copy of the wiki's markdown pipeline (markdown-it plus the wiki's plugin list), rather than saving source alone and letting the server render it. REST writes do not queue a render, and the REST re-render route is limited to 10 pages per 5 minutes per user, so a bulk push relying on it would leave pushed pages blank to readers and invisible to search until the queue caught up — search text is derived from the render. The same pipeline is what `lint` parses with, so what `lint` checks is what the render will show.

## Considered Options

- **Save source only and queue re-renders** — simpler writes, but blank and unsearchable pages, and the 10-per-5-minutes cap makes bulk pushes impractical.
- **Write through MCP, which queues renders** — a render without the work, but MCP cannot create folders (see [0001](0001-pat-and-rest-over-oauth-mcp.md)).

## Consequences

- The CLI ports the wiki's frontend markdown renderer from `requarks/wiki`, which is AGPL-3.0; distributing the CLI carries AGPL obligations.
- The ported pipeline must be kept in step with the wiki version the CLI targets (3.10.0 at the time of writing).
