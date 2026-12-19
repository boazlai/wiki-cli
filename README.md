# wiki-cli

A command-line tool that keeps a **Local tree** of markdown files in step with a Wiki.js wiki: **Push**, **Pull**, **Lint**, and single-page edits. See [GLOSSARY.md](./GLOSSARY.md) for the vocabulary and [docs/adr/](./docs/adr/) for the decisions behind it.

It talks to the wiki's REST API (`/_api`) with a personal access token, renders page HTML itself with a port of the wiki's frontend markdown pipeline, and sends that `render` with every write so pages are readable and searchable immediately.

## Requirements

- Node.js 20 or newer
- A Wiki.js 3.10 wiki
- A personal access token from the wiki's **Profile → Access Tokens** with the scopes `pages:read`, `pages:write`, `assets:read`, `assets:write`

## Install

```sh
npm install -g @boazlai/wiki-cli   # puts `wiki` on your PATH
```

The unscoped `wiki-cli` on npm is an unrelated package — use the `@boazlai` scope.

From a checkout instead:

```sh
npm install
npm run build      # bundles dist/cli.js
npm link           # puts `wiki` on your PATH
```

`npm test` runs the unit tests, `npm run typecheck` type-checks the TypeScript.

## Login

```sh
wiki login --url https://wiki.example.com          # prompts for the token (hidden)
wiki login --url https://wiki.example.com --profile prod
echo $TOKEN | wiki login --url https://wiki.example.com     # non-interactive
```

Profiles and tokens are stored in `%APPDATA%\wiki-cli\config.json` (or `~/.config/wiki-cli/config.json`). `WIKI_TOKEN` overrides the token of the selected profile; `WIKI_URL` + `WIKI_TOKEN` run without any profile. Select a profile with `--profile <name>` or `WIKI_PROFILE`. `wiki logout` removes a profile.

## The Local tree

```
wiki-content/                     ← wiki push ./wiki-content [--to docs]
├── _folder.yml                   (optional) title: Guides
├── index.md                      → page at the sync root's path (with --to: the prefix path)
├── guides/
│   ├── _folder.yml               title: Guides
│   ├── index.md                  → page "guides" (a page and a folder can share a path)
│   ├── setup.md                  → page "guides/setup"
│   └── img/diagram.png           → asset "guides/img/diagram.png"
└── docs/manual.pdf               → asset "docs/manual.pdf"
```

- **Directory = Folder**, **`.md` file = Page**, everything else = **Asset**; dotfiles are ignored.
- **`index.md`** is the page at the folder's own path. At the sync root it needs `--to <path>` (there is no page at the site root).
- Local paths are normalised the wiki's way: lowercase, runs of spaces/`_`/`-` become one `-` (`My_Page.md` → `my-page`).
- **Frontmatter** holds the page metadata: `title`, `description`, `tags`, `icon` (Iconify reference `prefix:name`, e.g. `mdi:home`), `iconColor` (Tailwind palette name, e.g. `blue`). Title falls back to the first `# H1`, then the humanised file name.
- **`_folder.yml`** in a directory sets that folder's title (`title: Guides`). The only field it takes.
- Pages reference assets the way the wiki does: relative to the page's folder (`img/diagram.png`), from the site root (`/docs/manual.pdf`), or directly (`/_files/docs/manual.pdf`). The CLI's renderer rewrites all of them to `/_files/…`.
- A mermaid diagram must be wrapped, or the wiki shows the fence as source text:

  ````md
  ::block-diagram
  ```mermaid
  flowchart LR
    A --> B
  ```
  ::
  ````

## Commands

Every command accepts `--json` (machine-readable output on stdout) and `--profile <name>`. Exit codes: `0` ok, `1` failed, `2` lint errors.

### `wiki push <dir> [--to <path>] [--dry-run] [--prune] [--force] [--no-lint] [--concurrency N] [-m <reason>]`

Upsert the Local tree into the wiki under `--to` (site root without it):

1. Lints the tree; any lint **error aborts before a request is sent** (`--force` overrides, `--no-lint` skips).
2. Creates missing folders (and renames folder titles from `_folder.yml`).
3. Uploads assets that are missing or whose `fileSize` differs (assets before pages); `--force` re-uploads all.
4. Creates missing pages, updates pages whose content or metadata differs, skips identical ones.
5. `--prune` deletes remote pages and assets under the target path that are not in the Local tree (pages go to the recycle bin). Folders are left in place.
6. `--dry-run` reports what would happen without writing.

Every page write carries a reason: `-m/--message`, default `Pushed from <dir>`. Requests run 6 at a time by default and retry `429`/`5xx` with backoff.

### `wiki pull <dir> [--path <wiki path>] [--dry-run] [--prune] [--no-assets]`

Downloads the wiki subtree (pages, assets, folder titles) into a Local tree in the same format. Local files are overwritten when they differ. `--prune` deletes local pages and assets that no longer exist on the wiki; `--no-assets` skips binary files.

### `wiki lint [dir] [--to <wiki path>] [--remote]`

Offline checks of the Local tree with the same markdown pipeline the renderer uses. `--remote` also checks page/file targets and `::block-*` names against the live wiki.

**Errors**

| rule | what |
| --- | --- |
| `unclosed-fence` | a code fence is never closed |
| `unclosed-container` / `container-close` | a `::block-…` / `:::columns` container is not closed, closed by the wrong number of colons, or closed with nothing open |
| `mermaid-placement` | a `mermaid` fence outside `::block-diagram … ::` (renders as source) |
| `unknown-block` | a `::block-*` the wiki does not provide |
| `table-columns` | a table row whose column count differs from the first row |
| `empty-content` | a page with no content |
| `frontmatter` | invalid YAML, unknown fields, wrong types, bad `icon` (`prefix:name`), bad `iconColor` |
| `folder-meta` | unknown field or bad `title` in `_folder.yml` |
| `invalid-path` | a path a wiki path segment cannot hold, or `index.md` at the sync root |
| `duplicate-path` | two local files that normalise to the same page or asset path |
| `asset-name` | an asset file name the wiki would rename on upload (uppercase, spaces, …) |
| `asset-page-extension` | a file whose extension is a page extension on the site (`.html`, `.txt`), so it cannot be uploaded as an asset |
| `broken-page-link` / `broken-file-link` | a link, wikilink, image or HTML `<img>`/`<a>` target that resolves to no local page/file (or, with `--remote`, neither local nor the wiki) |
| `parse` | the markdown pipeline cannot render the page |

**Warnings**: `duplicate-h1` (an H1 repeating the frontmatter title), `heading-jump` (e.g. h2 → h4).

### `wiki page get <path>`

Prints the page as Frontmatter + markdown (the same shape as `pull`); `--json` prints the raw API record.

### `wiki page create <path> --file <file|->` / `wiki page update <path> --file <file|->`

Creates or replaces a page from a local file (stdin with `-`). Lints the file first (`--force` overrides, `--no-lint` skips). Update is a no-op when nothing changed. Takes `-m <reason>` (defaults `Created <path>` / `Updated <path>`).

### `wiki page delete <path> --yes` / `wiki page move <path> <newPath> [--no-links]`

Delete sends the page to the recycle bin and refuses without `--yes`. Move rewrites links on other pages that point at the old path unless `--no-links` is given.

### `wiki tree [path] [--depth N]` / `wiki search <query> [--limit N]`

List a folder (`--depth 0` direct children, up to `10`), or search the wiki.

## Notes

- The markdown pipeline in `src/markdown/vendor/` and the path/name rules in `src/paths.ts` are ported from [requarks/wiki](https://github.com/requarks/wiki) (AGPL-3.0). This CLI is therefore AGPL-3.0 too.
- Wiki.js 3.10's REST `POST …/pages` and `PATCH …/pages/{id}` do not render a page; the CLI produces the `render` HTML itself (see [ADR 0002](./docs/adr/0002-cli-renders-pages-itself.md)).
