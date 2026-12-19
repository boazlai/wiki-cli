# wiki-cli

A command-line tool that keeps a **Local tree** of markdown files in step with a Wiki.js wiki: **Push**, **Pull**, **Lint**, and single-page edits.

## Language

**Local tree**:
The directory of **Page** files, **Asset** files and folders that mirrors a subtree of the wiki.
_Avoid_: content dir, sync folder, working copy

**Page**:
A wiki document with a path, a title and markdown source, stored under that path in one locale.
_Avoid_: article, document, note

**Folder**:
A place in the wiki's tree that groups **Pages** and **Assets**; it may hold nothing, and may share its path with a **Page**.
_Avoid_: directory (on the wiki side), section

**Asset**:
A file on the wiki that is not a **Page** — an image, a PDF — named by its folder and file name.
_Avoid_: attachment, upload

**Frontmatter**:
The YAML block at the top of a local **Page** file that carries the page's metadata: title, description, tags, icon and icon colour.
_Avoid_: header, metadata block

**Render**:
The HTML stored beside a **Page**'s source; the wiki serves, searches and indexes the page from it.
_Avoid_: preview, HTML output

**Push**:
`wiki push` — make the wiki under a target path match the **Local tree**: create what is missing, update what differs.
_Avoid_: upload, sync up, deploy

**Pull**:
`wiki pull` — bring a wiki subtree down into a **Local tree**.
_Avoid_: download, sync down, fetch

**Lint**:
`wiki lint` — offline checks of local **Page** files and their references against the wiki's markdown dialect and metadata rules.
_Avoid_: validate, check, format

**Prune**:
The flag that lets **Push** or **Pull** delete entries absent on the other side; without it neither side ever deletes.
_Avoid_: mirror, clean

**Dry run**:
A run that reports what **Push** or **Pull** would do without changing either side.
_Avoid_: preview, check

**Reason**:
The sentence recorded with every **Page** write saying why the change was made.
_Avoid_: message, comment, commit message

**Token**:
The personal access token a profile of the CLI authenticates to the wiki with.
_Avoid_: API key, password, secret
