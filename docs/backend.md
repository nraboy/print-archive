# Backend

`apps/server` (Express, Prisma, SQLite) and `packages/shared`. Behavior rules are in [product.md](product.md).

## Code Map

Under `apps/server/src/`:

| Folder        | Holds                                                                                                                                                             |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `routes/`     | Request handling, one router per area (see [API](#api)), with their tests                                                                                         |
| `services/`   | Database work and DTO building (`projects.ts` also has the filename rules: `projectDownloadFilename` for single downloads, `versionDownloadFilename` inside ZIPs) |
| `files/`      | On-disk layout, uploads, content checks, ZIP reading, photo processing                                                                                            |
| `parsers/`    | STL, 3MF and gcode.3mf                                                                                                                                            |
| `auth/`       | Passwords, session tokens, cookies, devices, `requireAuth`/`requireAdmin`                                                                                         |
| `middleware/` | Errors, logging, rate limits, CSRF, security headers, project ownership                                                                                           |
| `scripts/`    | Migrate, restore, reset the admin password                                                                                                                        |

`app.ts` builds the app (tests call `createApp` directly); `index.ts` reads the config and starts it. `packages/shared/src` has one schema file per area, plus limits and licenses.

## Data Model

`apps/server/prisma/schema.prisma` is the source of truth; migrations are folders named `<N>_<name>` in order.

```
User ─< Session
User ─< Collection ─< CollectionItem >─ Project
User ─< Project >─ Category
Project >─< Tag
Project ─< SourceFile ─< SourceFileVersion
Project ─< Profile ─< ProfileVersion
Project ─< Photo          (profileId set = that profile's one photo)
```

- **Deletes cascade** from a project, file, profile, collection or user (sessions and collections). A project's owner and category are `Restrict`: move or delete the projects first.
- **Trash:** `Project.trashedAt` is set while a project is in the trash; its rows and files are otherwise untouched. **Every query that lists, counts or loads projects (or their files) must use `LIVE`, or `LIVE_SQL` in raw SQL** (`services/projects.ts`). `loadProject` already does, so routes that go through it need nothing. The library check and user deletion include trashed projects on purpose. `services/trash.ts` restores and deletes; deletion rechecks `trashedAt`, so it can't remove a project restored meanwhile.
- **Documents** are source files of kind `pdf` (`isDocumentKind` in shared). They share the routes, storage folder and versioning, but `fileCount` leaves them out of the at-least-one-file rule.
- **Case-insensitive uniqueness** uses a lowercased column (`usernameKey`, `Category.nameKey`, `SourceFile.labelKey`, `Profile.nameKey`). Set it whenever the name changes.
- **JSON columns:** `ProfileVersion.info` and `gcode` are parsed with the shared schemas on every read. A row that fails reads as empty (`readInfo`, `readGcode`), so **a new required field in `ThreeMfInfo` or `GcodeStats` would blank all existing data**: give it a default or migrate the rows.
- **Raw SQL** in `services/browse.ts`, `services/stats.ts` and `services/tags.ts` names tables and columns (including Prisma's `_ProjectToTag`); a schema rename won't be caught by the type checker there.
- Built-in categories are rows inserted by `0_init`, listed again in `BUILT_IN_CATEGORY_IDS`.

## API

Routers are mounted in `apps/server/src/app.ts`; request and response schemas are in `packages/shared/src`. "Edit" means the project's owner or the admin.

| Endpoint (under `/api`)                                                                                                                                                                           | Access                    | Router (`routes/`) |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- | ------------------ |
| `GET health`                                                                                                                                                                                      | anyone                    | `health.ts`        |
| `POST auth/register`, `login`, `logout`; `GET auth/me`                                                                                                                                            | anyone (`me` needs login) | `auth.ts`          |
| `POST account/password`, `account/sessions/revoke-others`; `GET account/sessions`; `DELETE account/sessions/:sessionId`                                                                           | login                     | `account.ts`       |
| `GET`, `POST admin/users`; `POST admin/users/:id/password`, `admin/users/sessions/revoke-all`; `DELETE admin/users/:id?projects=absorb\|delete`                                                   | admin                     | `admin-users.ts`   |
| `GET admin/stats`, `admin/backup`, `admin/export`, `admin/library-check`; `DELETE admin/library-check/partials`                                                                                   | admin                     | `admin.ts`         |
| `GET categories`                                                                                                                                                                                  | anyone                    | `categories.ts`    |
| `POST admin/categories`; `PATCH`, `DELETE admin/categories/:id`                                                                                                                                   | admin                     | `categories.ts`    |
| `GET admin/tags`; `POST admin/tags/merge`, `admin/tags/cleanup`; `PATCH`, `DELETE admin/tags/:id`                                                                                                 | admin                     | `tags.ts`          |
| `GET projects`, `projects/:id`, `projects/:id/related`, `projects/:id/download`                                                                                                                   | anyone                    | `projects.ts`      |
| `POST projects`                                                                                                                                                                                   | login                     | `projects.ts`      |
| `PATCH`, `DELETE projects/:id`                                                                                                                                                                    | edit                      | `projects.ts`      |
| `GET`, `DELETE trash`                                                                                                                                                                             | login, own only           | `trash.ts`         |
| `POST trash/:id/restore`; `DELETE trash/:id`                                                                                                                                                      | edit                      | `trash.ts`         |
| `GET`, `DELETE admin/trash`                                                                                                                                                                       | admin                     | `trash.ts`         |
| `POST projects/:id/sources`; `PATCH`, `DELETE .../sources/:fileId`; `POST .../sources/:fileId/versions`; `DELETE .../versions/:versionId`                                                         | edit                      | `projects.ts`      |
| `POST projects/:id/profiles`; `PATCH`, `DELETE .../profiles/:profileId`; `POST .../default`; `POST .../versions`; `DELETE .../versions/:versionId`; `PUT`, `DELETE .../versions/:versionId/gcode` | edit                      | `profiles.ts`      |
| `GET files/:versionId/download[/:filename]`, `files/:versionId/thumb.png`, `files/:versionId/plates/:plate.png`                                                                                   | anyone                    | `projects.ts`      |
| `PUT files/:versionId/thumbnail`                                                                                                                                                                  | edit                      | `projects.ts`      |
| `GET owners`                                                                                                                                                                                      | anyone                    | `projects.ts`      |
| `POST projects/:id/photos`; `PUT .../photos/order`; `DELETE .../photos/:photoId`                                                                                                                  | edit                      | `photos.ts`        |
| `GET photos/:photoId/small.webp`, `large.webp`                                                                                                                                                    | anyone                    | `photos.ts`        |
| `GET`, `POST collections`; `GET`, `PATCH`, `DELETE collections/:id`; `PUT`, `DELETE collections/:id/projects/:projectId`                                                                          | login, own only           | `collections.ts`   |
| `GET dashboard`                                                                                                                                                                                   | login                     | `dashboard.ts`     |

- `DELETE projects/:id` only moves the project to the trash. Permanent deletion is under `trash`.
- A trashed project's **thumbnails and photos are still served** (the trash pages show them, and browsers cache them anyway); its model downloads are a 404.
- Errors are `{ error: { message, issues?, mismatches? } }`. Throw `HttpError` (`middleware/error-handler.ts`); Zod errors become a 400 with `issues`. A 4xx set by Express or a body parser is kept, and an unreadable upload is a 400: a 500 means the server's fault.
- Each request is one log line: `error` for a 5xx, `debug` for a successful health check, else `info`.
- `GET collections?projectId=` marks which collections contain that project. Adding a project twice keeps the original date.
- `GET projects` takes `q`, `category`, `owner`, `designer` (exact, ignoring case), `cursor`, `limit` (1–100).

## Sessions and Access

- **Sessions:** one random token per login in an httpOnly cookie (`pa_session`); the `Session` table stores only its SHA-256.
- A session ends after **a year without use**. Use pushes the expiry back and re-sends the cookie, at most once a day, so most requests write nothing. Expired rows are deleted when presented and at startup.
- **Devices:** a session keeps the user agent and IP address it was last seen with, set at login and refreshed at renewal (so `lastUsedAt` is only accurate to a day). The user agent is stored raw and described when listed (`auth/device.ts`, using `bowser`), so better parsing applies to old sessions too. The IP is only as good as `TRUST_PROXY`.
- `authenticate` reads the session and user on **every request**, so logouts, revocations and deleted users take effect immediately. A cookie naming no live session is cleared.
- **Admin resets a password** or **deletes a user:** all of that user's sessions are revoked. **A user changes their own password:** their other sessions are revoked; the current one stays. **Log out other devices** (Security page) does the same without a password change. A user can also end any one of their own other sessions; the current one ends by logging out.
- **API access:** read endpoints are open to anonymous visitors (see [product.md](product.md#permissions)); writes require a session and the `X-Print-Archive` header (see [Security Baseline](#security-baseline)), so a manual client must send `X-Print-Archive: 1`. The API serves the web frontend, tests, and manual tools like Bruno. No personal API tokens.

## File Storage

- On-disk layout of the files volume is opaque (ID-based) but grouped per project and per logical file, with versions inside:

  ```
  <files>/projects/<projectId>/
    sources/<fileId>/v1.stl
    sources/<fileId>/v1.thumb.png
    sources/<fileId>/v2.stl
    sources/<fileId>/v2.thumb.png
    profiles/<profileId>/v1.3mf
    profiles/<profileId>/v1.thumb.png
    profiles/<profileId>/v1.plate2.png
    photos/<photoId>/{large,small}.webp
    profiles/<profileId>/photos/<photoId>/{large,small}.webp
  ```

- Thumbnails must be PNGs up to 2 MB and 2048 px, written through the cache volume and renamed into place.
- **A stored path only ever holds a whole file** (`FileStorage.moveIn`). In Docker the cache and files volumes differ, so `rename` fails and the file is copied to a `.partial` name beside the destination, then renamed. A version's row is still created just before its file arrives.
- **Order of rows and files** (photos differ, see [Photos](#photos)):
  - Adding a source file, profile or version writes the row, then moves the file in, and deletes the row if that fails. Creating a project deletes the whole project if any file fails.
  - Deleting removes the row, then the files, so a crash leaves stray files rather than a record without its file. Deleting one version also removes its thumbnail, as the number is reused.
  - Two uploads racing for the same version number or name hit the unique constraint and get a 409.
- Original filenames are stored in the database; a source file's label starts as its v1 name and can be renamed (extension fixed, `PATCH .../sources/:fileId`); downloads are named after the project title and the label, never the original (see [product.md](product.md#downloads)). A rename changes only `label` and `labelKey`; disk paths come from IDs.
- **URLs never use version numbers.** Every version record has a unique internal ID, and file and thumbnail URLs use it (e.g., `/api/files/<versionId>/thumb.png`). Because version numbers are reused after deletion, this keeps browsers from serving a stale cached file or thumbnail for a re-uploaded "v3". Regenerated thumbnails also get a cache-busting key (e.g., `?t=<thumbnailUpdatedAt>`). Users still see "v3" in the UI.
- Thumbnails live alongside the model version they belong to, so deleting a project, file or version removes its thumbnail with it.

## Plate Images

`services/plate-images.ts`. Bambu Studio and OrcaSlicer save a picture of each plate in the 3MF (`Metadata/plate_<N>.png`).

- Copied out after a profile or version upload, trimmed and centred on a 640×480 transparent PNG. The first plate's is the version's thumbnail; later ones are `v<N>.plate<M>.png`, served at `files/:versionId/plates/:plate.png`.
- `ProfileVersion.plateImages` lists the plates that have one. **Null means not tried:** at startup those versions are done in the background. A failure leaves it null and doesn't fail the upload.

## Photos

`files/photos.ts` (sharp) and `services/photos.ts`. Product rules are in [product.md](product.md#photos).

- **Processing:** the format is read from the contents; `autoOrient` applies the EXIF rotation; metadata is dropped (never call `keepMetadata`/`withMetadata`). Stored as `large.webp` (the whole photo, ≤ 2400 px long side) and `small.webp` (640×480, center-cropped). Decoding is capped at 100 MP and `sharp.cache(false)` keeps memory down.
- **URLs** carry only the photo record ID. A record's files never change (replacing a profile's photo makes a new record), so they are cached as immutable. Cache headers go in `sendFile`'s options (`files/caching.ts`), never `res.setHeader`, so a missing file's 404 isn't cached; the same applies to thumbnails.
- `multipart` upload: `file` plus a JSON `data` field (`profileId` for a profile's photo, else `{}`).
- A profile photo's folder is inside the profile's folder, and a project photo's inside the project's, so deleting a profile, project or user removes the files with no extra code. Deleting one photo removes its folder and renumbers the rest from 0.
- **Files before rows:** both sizes are written first, then one transaction adds the row (removing the replaced one, as `profileId` is unique), then the old folder is removed. A failure leaves the old photo as it was.
- The 8-photo limit is checked before the insert, without a lock: two simultaneous uploads could exceed it, which isn't worth preventing at this scale.

## Library Export

`services/export.ts`; the layout is in [product.md](product.md#admin-dashboard).

- The whole ZIP is planned first (database read in batches, every file stat'ed), then streamed. Nothing is written to disk and one file is open at a time.
- Entries are stored uncompressed, so `Content-Length` is exact and browsers show progress.
- `forceZip64Format` is required: without it yazl 3.3.1 predicts 76 bytes too many once the central directory passes 64 KB, and the download fails.
- A file already missing when planning is skipped, logged and marked in its project's README. One that disappears while streaming cuts the connection, so the download visibly fails.
- An aborted download closes the open file (`abort`).

## Leftovers and the Library Check

- **At startup** (`index.ts`, `FileStorage.init`): expired sessions are deleted, temp uploads wiped, and database backups staged in `<cache>/backups` removed (only `<uuid>.db`, in case the cache and database folders are the same).
- **Orphaned sessions** (a cleared cookie) need no cleanup of their own: the user can end them on the Security page, and they expire like any other.
- **Library check** (`services/library-check.ts`): lists `<files>/projects`, then reads the records in batches. A folder holding nothing any record points to is reported once, not file by file. A version's thumbnail path is always allowed, and counts as missing only if `thumbnailUpdatedAt` is set. Empty folders and `.DS_Store` are ignored.
- Only `.partial` files are ever deleted. A new kind of stored file must be added to the check, or it is reported as untracked.

## Download All

`GET projects/:id/download` checks that every file exists before sending anything (else a 500 naming the file). yazl reports later read errors on the `ZipFile`, not its output stream: **keep the `zip.on("error")` listener**, or the error is unhandled and stops the server. 3MF entries are stored, not deflated: they're ZIPs already.

## Serving the Web App

In production Express serves the built SPA, answering any other GET with `index.html`. A missing file under `/assets/` is a 404 instead: a tab left open over an upgrade must see its script as gone, not receive a page.

Files under `/assets/` have content-hashed names and are sent as `immutable` for a year; everything else, `index.html` included, is revalidated.

## Uploads

- **Max file size:** `MAX_UPLOAD_SIZE_MB` (default 1024). Up to 5 files per upload.
- **Multipart fields:** project creation takes `files` plus a JSON `data` field (metadata and profile names); adding sources takes `files`; adding a profile or version, or a gcode.3mf, takes `file`. Thumbnails are a raw `image/png` body. A text field may be 512 KB, since `data` carries every profile description; newlines arrive as CRLF and are normalized before length checks.
- Uploads stream into `<cache>/uploads` (`files/uploads.ts`) and are removed after the response; handlers move the ones they keep. The folder is wiped at startup.
- **Plain uploads with a progress bar.** No resumable or chunked uploads (unnecessary on a LAN).
- **Processing is synchronous:** the request waits for parsing (and gcode.3mf matching), so errors are reported immediately. No background job queue.

## File Parsing

- **Supported slicers:** Bambu Studio and OrcaSlicer. Other slicers' 3MFs are accepted with blank fields.
- **3MF** (`parsers/threemf.ts`): plates, nozzle, filaments, printer, a fixed list of slicer settings (`SETTINGS`), object names with per-object overrides (such as `layer_height` on one part), name and description (a description over the 10,000-character limit is shortened, not refused). Only the first 1 MB of `3D/3dmodel.model` plus `Metadata/model_settings.config` and `project_settings.config` are read, straight from the ZIP (no extraction to disk). Stored per version as JSON.
- **STL** (`parsers/stl.ts`): binary or ASCII, streamed; triangle count and dimensions in mm. An ASCII file may hold several solids, counted together.
- **FCStd:** only checked to be a ZIP. Stored and downloadable; no parsing or viewing.
- **Blender (`.blend`):** only checked to start with `BLENDER`, either as is or once decompressed (gzip before Blender 3.0, Zstandard since). Otherwise treated like FCStd.
- **STEP (`.step`, `.stp`):** one `step` kind for both extensions, only checked to start with `ISO-10303-21;`. Otherwise treated like FCStd.
- **PDF:** only checked for `%PDF-` within the first 1 KB. Download-only (sent as an attachment).
- The browser has its own ZIP reader and 3MF mesh loader; see [frontend.md](frontend.md#3d-viewing-and-thumbnails).

## gcode.3mf

`parsers/gcode3mf.ts` and `services/gcode.ts`. Product rules are in [product.md](product.md#profiles-variants) and here:

- Uploaded only to extract data. **Never stored.**
- Attached to one profile **and** version; a new 3MF version needs its own. Never accepted at project creation or with other files.
- The API accepts it for **any** version; the UI only offers the latest. Uploading again replaces the data; `DELETE` removes it.
- **It must match that version's 3MF.** Each file becomes a flat map of fields, and only fields present in both are compared (sorted-key JSON, hashed; diffed on mismatch):
  - every `project_settings.config` key except `version` (the slicer build),
  - plate metadata from `model_settings.config`, except `plater_id` and keys ending in `_file`,
  - each sliced plate's sorted object names (3MF plates vs. the gcode.3mf's `slice_info.config`).
- The ignore list was settled from real samples. Per-object setting overrides can't be compared, because the gcode.3mf doesn't contain them. A 3MF without slicer settings can't take a gcode.3mf.
- The user must save the 3MF in the same state it was sliced in. A mismatch is a 422 listing every differing field (`mismatches: [{ field, profile, gcode }]`).
- `?force=true` accepts a mismatch and stores `forced: true` in the stats, only when there were differences. It bypasses no other check.
- A plate counts as sliced when `Metadata/plate_N.gcode` is in the file. The gcode is never decompressed; stats come from `slice_info.config` (`prediction` seconds, `weight` grams, per-filament `used_m`/`used_g`). Partial slices are accepted.

## Security Baseline

Sized for a trusted LAN, but still sensible defaults:

- **Password hashing:** argon2id via `@node-rs/argon2`, library defaults (`auth/passwords.ts`). Logins for unknown usernames verify a dummy hash so timing doesn't reveal them.
- **Login rate limiting:** light per-IP and per-username throttling on login and registration (`middleware/rate-limit.ts`): per 15 minutes, 30 failed logins per IP, 10 failed logins per username, 10 registrations per IP. Successful logins don't count, since a household may share one IP.
- **Client IPs:** `X-Forwarded-For` is believed only from the proxies in `TRUST_PROXY` (default: loopback), since any device at home could otherwise fake it and dodge the limits.
- **Cookies:** the session cookie is `httpOnly` and `SameSite=Lax`; `Secure` is configurable for deployments behind an HTTPS reverse proxy.
- **CSRF:** every `/api` request other than GET, HEAD and OPTIONS needs a non-empty `X-Print-Archive` header (`CLIENT_HEADER`, `middleware/require-client-header.ts`), else 403. `SameSite` does not separate ports of one host; a custom header does, as long as **no CORS headers are ever sent**.
- **Response headers** (`middleware/security-headers.ts`): a Content Security Policy (own origin only, no framing by other sites), `nosniff` and `Referrer-Policy: same-origin`. No HSTS: plain HTTP must keep working.
- **Ownership before upload:** routes that take a file for a project run `requireProjectEditor` ahead of the parser, so only its owner or the admin can make the server store anything. New upload routes need it too.
- **Markdown:** `react-markdown` never renders raw HTML (no sanitizer is involved). Markdown images show only their alt text, and links open in a new tab with `noopener noreferrer nofollow`. Keep raw HTML off.
- **Upload validation:** extension and contents are both checked (`files/validation.ts`, the parsers), and the size limit enforced. Photos are judged by contents alone and always re-encoded.
- **ZIP safety** (`files/zip.ts`): entry names that could escape a folder are rejected, archives are capped at 10,000 entries, and decompression is bounded (16 MB per config file).
- **File paths** on disk are always built from database IDs, never from user-supplied names.
