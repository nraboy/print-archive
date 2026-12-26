# Frontend

`apps/web` (Vite, React, Shadcn, Tailwind, TanStack Query, React Router, three.js). Routes are in `apps/web/src/App.tsx`, pages in `src/pages/`, shared components in `src/components/`.

## Routes

| Path                                          | Page            | Access       |
| --------------------------------------------- | --------------- | ------------ |
| `/`                                           | Project grid    | anyone       |
| `/projects/:id` (`?profile=` selects one)     | Project         | anyone       |
| `/about`                                      | About           | anyone       |
| `/login`, `/register`                         | Sign in         | visitors     |
| `/dashboard`, `/account` (titled "Security")  | Own overview    | login        |
| `/projects/new`, `/projects/:id/edit`         | Create and edit | login, owner |
| `/collections`, `/collections/:id`            | Collections     | login        |
| `/trash`                                      | Trash           | login        |
| `/admin`, `/admin/users`, `/admin/categories` | Admin           | admin        |
| `/admin/tags`                                 | Tag manager     | admin        |
| `/admin/trash`                                | All trash       | admin        |

## Server State

TanStack Query keys, and what to refresh after a change:

- `["projects", id]` is one project. Mutations that return the project store it with `useStoreProject`; after a 204, use `useRefreshProject`.
- `["project-lists", …]` covers the grid, owners and related projects. `invalidateProjectLists` refreshes it and `["categories"]` (their counts); `useStoreProject` already calls it.
- `["collections", …]`: `invalidateCollections`.
- `["trash", "mine" | "all"]`. After trashing, restoring or deleting a project, call `useInvalidateTrashed` (`lib/trash.ts`), which refreshes every list and count the project appears in.
- `["admin", "tags"]`: after changing a tag, call `invalidateTags` (`lib/tags.ts`), which also refreshes project lists and every `["projects", id]`.
- Others: `["auth", "me"]`, `["account", "sessions"]`, `["dashboard", userId]`, `["admin", "stats"]`, `["admin", "users"]`.

## UI

- Shadcn + Tailwind.
- Themes: light, dark, and system. The theme is gray apart from `--destructive` and one blue (`--action`, Tailwind's blue-600 in both themes), used by the default button variant (the main actions) and by `--sidebar-primary` (the sidebar's app icon). `--primary` stays gray for category pills, badges, checkboxes and the like. There is no green.
- Navigating to a new page scrolls the window to the top (`components/app-shell.tsx`); back and forward keep the browser's own scroll position.
- Sidebar: main items (Dashboard, Projects, Collections, Trash; visitors see only Projects), then an "Admin" group (Admin Dashboard, Users, Categories, Tags, All Trash) and an "Account" group (Security). Its footer shows the version (a link to the About page), with the theme switch at the right, above a divider; below it, "Welcome <username>" with a log out button, or log in and register for visitors.
- No breadcrumbs, and no back links where a sidebar item already leads to the parent (a collection page): navigation is shallow. The edit page has a back button, since no sidebar item leads to its project.
- A failed render shows a message and a Reload button, never a blank page (`components/error-boundary.tsx`): around each page (the sidebar stays), around the whole app, and around the 3D viewer alone. Nothing reloads by itself.
- Desktop-first, but responsive on a best-effort basis using modern Shadcn/Tailwind patterns.
- The login and register cards are centered in the window both ways (`components/centered-page.tsx`).
- English only (no i18n).
- The theme is stored in `localStorage` (`print-archive-theme`) and applied before first paint by `public/theme-init.js`, which repeats that key.
- Admin pages show "Page not found" to everyone else. `?next=` on login only accepts same-site paths.
- Tall dialogs scroll only their `DialogBody`, so the title and close button stay in view; `DialogContent` gets `flex max-h-[85vh] flex-col`.
- **File pickers** (`components/file-picker.tsx`) turn away a `*.gcode.3mf` when it's picked, not on submit, because a `.3mf` accept would let it through. Detection is by filename, like the server. Only the gcode.3mf dialog opts in (`acceptSliced`). The picker also keeps a file dropped beside it from replacing the page (`useBlockStrayDrops`, `lib/drops.ts`); a form that hides its picker must call that itself.
- New projects are started from the button on the Projects page (or an empty dashboard), not from the sidebar.
- Sidebar items are in title case; group headings are shown in capitals.
- The sidebar follows the shadcn `sidebar-07` look, fixed open on desktop (a drawer behind a menu button on phones and upright tablets), with no collapsible nav items. The drawer applies below 768px wide, and in portrait up to 834px (an 11" iPad Pro); the query is in `hooks/use-mobile.ts` and its opposite is the `desktop:` variant in `index.css`, for styles that depend on whether the top bar is there.
- The app icon is `components/app-icon.tsx`, one path in the current text color (sidebar and phone header). `public/favicon.svg` is a second copy of the path: white, slightly thickened, on a blue square (`#2563eb`, the same blue as `--action`). Change both together. `print-archive.af` in the repository root is the Affinity source of the drawing.
- Home screen support is `public/manifest.webmanifest` (full screen, `display: standalone`) and PNG copies of the favicon: `apple-touch-icon.png` (180px, square corners, since iOS rounds them), `icon-192.png`, `icon-512.png` and `icon-maskable-512.png` (artwork shrunk into the safe circle). They aren't generated by the build, so regenerate them when the drawing changes. There is no service worker or offline support. Android Chrome needs HTTPS for a full install; over plain HTTP the icon opens in the browser.

## About Page

`/about`, open to everyone and reached only from the sidebar's version. It describes the project, its license, copyright and warranty notice (required by `NOTICE`), the GitHub repository and the maintainer. The links and names are constants in `lib/project-info.ts`; the repository links stay hidden while `REPOSITORY_URL` is null.

## API Client and Sessions

`lib/api.ts` wraps every request, parses responses with the shared Zod schemas, and on a 401 (the session has ended) calls the handler that drops the user and their cached data (`handleSessionExpired`, `lib/auth.ts`). Server state is cached with TanStack Query. The query client lives in its own module (`lib/query-client.ts`): creating it in `App.tsx` let hot reloading replace it, after which log out appeared to do nothing.

- **Uploads** use `api.upload` (XHR, for progress). It checks the session _before_ sending: a server or proxy that rejects an ended session mid-upload can reset the connection, which looks like a network error rather than a 401. A file is never sent twice, since that could create a second project or version.
- **Editing controls** use `useCanEdit` (`lib/auth.ts`: owner or admin), not a flag from the API, so they follow who is logged in.
- **Plain-link downloads that need a login** (the database backup and library export) must call `api.ensureSession()` first.

- **Every request that changes something** sends `CLIENT_HEADER`; `lib/api.ts` does it for both `fetch` and XHR, so make such calls through it.
- **Content Security Policy:** the built app may only load from its own origin (`apps/server/src/middleware/security-headers.ts`). No inline scripts; a new kind of resource (another origin, a worker, WebAssembly) needs adding to the policy. `pnpm dev` doesn't send it, so check with `pnpm build && pnpm e2e`. `lib/zod-config.ts` stops Zod probing `eval`.

## Project Page

- **Preview strip:** under the project image, the project's photos (cover first), then for every profile its photo and small images of its latest version (one per plate on multi-plate profiles), shown even when there's only one. A plate without an image shows a placeholder. A project without profiles shows its photos and then the one STL image (none if it only has a placeholder). The first is selected when the page opens (or the first of the profile named in `?profile=`). A project photo has no overlaid label, and its "View in 3D" opens the default profile, else the oldest STL; with neither (FCStd, .blend or STEP only) there's no button. The thumbnails have no captions; the selected one is shown large with the profile (and plate number and name) overlaid, and "View in 3D" then opens that profile and plate. Picking a thumbnail also selects its profile in the card (not the reverse: choosing in the card leaves the image as it is). The page never draws a model on its own. STL files aren't in the strip.
- **Profile list:** each profile shows its photo, else its render.
- **Long lists:** only the list scrolls inside the card; the selected profile's actions stay below it. Beside the preview, the card has the preview's fixed height (26rem) and the list takes what's left (about three profiles). Stacked on narrow screens, the list is capped past four profiles (the fifth peeks out).
- **Profile description and version notes:** not shown in the card. A profile with either has an info button on its list item, which opens a modal with the description and the notes of every version that has them.
- **Owner tools:** each profile's "⋯" menu has edit, make default, gcode.3mf add/replace/remove (hidden when the 3MF has no slicer settings) and thumbnail regeneration (hidden when the thumbnail is the 3MF's own image).
- **Forced gcode.3mf:** after a mismatch, the dialog lists the differences in place of the file picker, and offers "Choose another file" (starts over) and "Force Upload". The table takes the modal's free height, so there's one scroll area. A forced attempt that fails goes back to a checked "Upload". Print settings notes forced data (in the one-plate view, only for a sliced plate); the profile list doesn't.
- **Print settings** (modal from the profile's button), latest version only: print totals, printer, nozzle, filaments, slicer settings, notes, and per plate its name, time, grams, meters and objects with their overrides.
  - **Also over the large image**, as an icon-only button beside "View in 3D", on every profile's images (not on project photos or STL renders). On a plate of a multi-plate profile it shows just that plate: its time, grams, meters, filaments and objects, with the shared printer, nozzle, slicer settings and notes. A plate that isn't sliced lists the profile's filaments, labelled as such. Profile photos and single-plate profiles open the full modal. Both buttons use `components/print-settings-dialog.tsx`; the icon's tooltip is skipped when focus returns to it after a click.
- **Documents** (PDFs) have their own card above "Source files", with its own "Add documents" button. Visitors see it only when there are documents. Rows are the same as source files'.
- **Source file "Details"** (modal):
  - STL: dimensions and triangle count; every type: file size, all for the latest version.
  - The notes of every version that has them.

## Edit Page

`/projects/:id/edit`: a back button to the project page, the details form, then "Photos" (`components/project-photos.tsx`), "Profiles", "Source files" and "Documents" cards (`components/project-files.tsx`; a card with nothing in it is hidden). Adding new files and profiles stays on the project page.

- Source files and documents have "Rename…" first in their "⋯" menu (`RenameFileDialog` in `components/file-actions.tsx`): the name is edited and the extension is shown beside it, fixed. Profiles are renamed on the project page.
- Each entry has "New version" and a "⋯" menu holding both deletes, so no delete buttons are stacked down the page: "Delete latest version (vN)" (only when there is more than one) and "Delete file" / "Delete profile" (disabled for the project's last source file or profile) / "Delete document" (never disabled).
- An entry shows its current version (date, size, download); "N older versions" expands the rest. A version's notes are in a tooltip on an info icon (they can be long); it doesn't open on touch screens, where the project page's info and "Details" modals have the same notes.
- "Add photos" takes several files at once. Each photo's "⋯" menu has make cover, move earlier or later, and remove. A profile's "⋯" menu has add or replace photo, and remove it. On the project page, the profile's "Edit details" dialog changes the name, description and photo; the photo changes only on Save.
- These apply immediately, independent of the form's "Save changes" and "Cancel".

## Security Page

`/account`: change password, then "Active sessions" (`components/active-sessions.tsx`: this device first, each other one with a confirmed "Log out") and "Log out other devices". Changing the password or logging out others refreshes the list (`invalidateSessions`, `lib/sessions.ts`). Rules are in [product.md](product.md#active-sessions).

## Photos

- Picking a file uploads it; there is no editing step. `components/photo-upload.tsx` (`usePhotoUpload`) does it for an existing project, one file at a time; a file that fails is named and the rest still upload.
- Thumbnails arrive already cropped to 4:3, so cards, strip, list and tiles just show them. The project page draws the large photo whole over a blurred copy of its thumbnail; renders get no backdrop.
- **Photo fields in forms** (`components/pending-photos.tsx`): the new project page takes up to 8; the "Add profile" and "Edit profile" dialogs one, where picking again replaces it. Previews are center-cropped like the real thumbnails. While creating, photos are uploaded after the project or profile exists. If a project's fail, the edit page opens and says why; if a profile's does, the dialog says so and offers only "Close".

## 3D Viewing and Thumbnails

- **Code:** `lib/viewer/` (three.js, loaded lazily), `lib/zip.ts` (reads only the needed entries of a 3MF, ZIP64 included), `lib/thumbnails.ts` (background render queue), `lib/previews.ts` (the preview strip's images).
- **3MF images come from the file.** The server copies the slicer's plate images out at upload ([backend.md](backend.md#plate-images)), so no browser draws them, however complex the model.
- **3MF meshes:** the browser parses only the selected plate's objects, applying component and build transforms. A 3MF without plate data shows everything as one plate.
- **Viewable formats:** STL and 3MF. FCStd, .blend, STEP and PDF are download-only.
- **3MF viewer:** shows one plate at a time. With more than one, a control at the bottom (`components/plate-switcher.tsx`) has previous and next arrows around a button naming the current plate, which opens a scrollable list of all of them. The viewer and rendered thumbnails draw each 3MF plate in one filament colour: the one assigned to the most printed parts on it (painted surfaces aren't read; very light and dark colours are toned down so shapes stay visible). STLs and 3MFs without slicer settings are gray-blue. Colours are baked into a rendered thumbnail, so older ones need regenerating. The viewer parses on the main thread, so a very large model can freeze or crash the tab.
- **Thumbnails:** a 3MF's is its first plate's image from the file. STLs, and 3MFs without that image, get a browser-rendered snapshot from the same 3D viewer, stored next to the model version. No server-side rendering.
  - **Project thumbnail** (computed, never stored as a choice), the first available of:
    1. The cover photo
    2. The default profile's photo
    3. The default profile's latest version
    4. The oldest STL source file's latest version
    5. A placeholder (e.g., projects with only FCStd, .blend or STEP files)

    Because it's computed, it follows changes on its own (new default profile, new version, deleted file). A candidate whose latest version has no thumbnail is skipped in favor of the next one.

  - The **uploader's browser** renders and uploads a missing snapshot right after the upload (640×480 transparent PNG, fixed three-quarter view, Z-up like slicers; normals are recomputed because exporters often write bad ones). An STL is read and drawn in a Web Worker (`lib/viewer/stl-worker.ts`), so the page stays responsive; where a worker has no WebGL, and for 3MFs, it happens on the page. Not for files over `AUTO_RENDER_MAX_BYTES` (3MF 25 MB, STL 100 MB), which could freeze or crash the tab.
  - The **owner or admin** can generate or regenerate a rendered one, whatever the size.
  - Anonymous visitors never write thumbnails. Projects without one show a placeholder.

## Open in Bambu Studio / OrcaSlicer

- A menu next to the profile's download that opens the latest version's 3MF directly in the slicer using its URL scheme (as MakerWorld does). The Download button beside it is the fallback; a browser can't reliably tell whether a scheme handler ran. Verified against the slicers' source code and an installed Bambu Studio 2.9 on macOS:
- **Bambu Studio** registers `bambustudioopen://<url>` on macOS (its only scheme there) and `bambustudio://open?file=<url>` on Windows/Linux, and URL-decodes what follows. It trusts only MakerWorld hosts; for any other URL, public builds ask "This file is not from a trusted site, do you want to open it anyway?" and proceed on Yes.
- **OrcaSlicer** handles `orcaslicer://open?file=<url>` with no host allowlist.
- Slicers name the downloaded file after the URL's last path segment, so the link points at `/api/files/<versionId>/download/<safe name>.3mf` (the trailing filename is ignored by the server). The file URL is built from the page's origin, so the slicer's machine must be able to reach the same address.
- Downloads must work over IPv4 (Bambu Studio forces it), so the Vite dev server binds `127.0.0.1`.
- Status: Bambu Studio works on macOS; OrcaSlicer is untested.

## Accessibility

- Rely on Shadcn/Radix primitives for keyboard navigation, focus management, and ARIA.
- All interactive features are usable with a keyboard; thumbnails have alt text (the project title).
- Text meets 4.5:1 contrast in both light and dark modes.
- Color buttons with `variant` (Button, AlertDialogAction, AlertDialogCancel), not color classes. For other components that use `asChild`, extra classes are concatenated without `twMerge`, so a conflicting color can lose to the variant's.
- A confirm dialog whose action can fail keeps itself open: `event.preventDefault()` in the `AlertDialogAction`'s `onClick`, close in `onSuccess`, and show the error inside the dialog (see the admin delete buttons).
- Row delete buttons use the `ghost-destructive` button variant, which stays red on hover.
- `components/ui/button.tsx` (the default variant's blue, the hover colours and `ghost-destructive`) and `alert-dialog.tsx` (`className` goes to `Button`) differ from stock Shadcn. Keep those changes if a component is re-added.

## Adding Shadcn Components

- **shadcn CLI quirk:** `shadcn add` (v4.24) imports `cn` from an unrelated npm package named `cn` and installs it. After adding components, change `from "cn"` to `from "@/lib/utils"` in `apps/web/src/components/ui/` and run `pnpm remove cn` in `apps/web`.
