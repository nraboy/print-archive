# Product

What the app does and the rules it enforces. UI layout is in [frontend.md](frontend.md); implementation is in [backend.md](backend.md).

## Users and Roles

- Username and password only. **The application has no email functionality.**
- **Admin:** exactly one admin, always the very first user created. Admin rights cannot be transferred, and no other user can be promoted to admin.
- **Standard users:** everyone else.
- **Registration:** self-registration is always enabled (no toggle). The admin can also create users.
- **Password recovery:**
  - Standard users: the admin resets their password.
  - Admin: a shell script, run inside the container, resets the admin password.
- **Deleting a user (admin only):** the admin chooses to either absorb the user's projects into the admin account or delete them. This is the only way a project changes owner; there is no other ownership transfer. The user's collections are always deleted (they're only bookmarks; the projects they reference are unaffected). Both choices cover their trashed projects too: absorbed ones go to the admin's trash, and deleting is permanent.
- **Account settings (self-service):** users can only change their password and log out their other devices. Usernames cannot be changed. Users cannot delete their own accounts; only the admin can.
- **No display names.** The username is shown everywhere a user appears (project owner, cards without a designer, owner filter), with the capitalization it was registered with.

## Validation Rules

| Field                                                                      | Rules                                                                                                          |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Username                                                                   | Alphanumeric only, 3–20 chars, unique, case-insensitive (`Nic` and `nic` are the same user), cannot be changed |
| Password                                                                   | 6–50 chars; letters, numbers, and symbols allowed                                                              |
| Tags                                                                       | Letters, numbers and spaces only; max 25 chars; stored lowercase (entered in any case); max 5 per project      |
| Titles / names (project, collection, profile, category, original designer) | Max 100 chars                                                                                                  |
| Descriptions (project, collection, profile, version notes)                 | Max 10,000 chars, markdown                                                                                     |
| Photos                                                                     | JPG, PNG or WebP (judged by contents); max 50 MB and 100 megapixels; 8 per project and 1 per profile           |

Also: source URLs must be `http`/`https`, searches are capped at 100 characters, and repeated spaces in a tag collapse to one. The schemas in `packages/shared/src` are the source of truth.

## Permissions

- **Anonymous visitors (not logged in)** can browse, search, view (including the 3D viewer), and download every project and file, including "download all" ZIPs.
- **Login is required only to:** create and upload projects, edit your own projects, manage collections, change account settings, and use admin features.
- **Projects can only be edited** by their owner or the admin.
- **Collections are private** to the user who created them.

## Active Sessions

- The Security page lists where you're logged in: browser and operating system (or iPhone/iPad), IP address, when you logged in and when it was last active (to the day). "This device" is marked.
- Each other session has its own "Log out"; "Log out other devices" ends them all at once.
- Only your own: the admin can't see anyone's devices.
- Browsers hide exact versions and models (an iPad often appears as a Mac), and device names aren't available.

## User Dashboard

- At `/dashboard` ("Dashboard" in the sidebar) for every signed-in user, the admin included. It covers only that user's own things; the admin also has the separate admin dashboard.
- **Stats:** the user's projects, files (source files, documents and profiles), storage used (from the database: every version and photo, without thumbnails), and collections.
- **Lists:** newest projects (5), latest uploads (the 6 newest versions of any file in their projects), largest projects (6), and the projects most recently saved to their collections (5, each once).
- Signing in or registering leads to the dashboard, unless the login page was reached from a page that requires it (then back to that page). It is the first sidebar item for signed-in users. The site's root (`/`) is the project grid for everyone.

## Admin Dashboard

- At `/admin` ("Admin Dashboard" in the sidebar's Admin group). Sidebar items are in title case; group headings are shown in capitals.
- **Stats:** number of projects, users, and files; storage used on the files volume; largest projects. Trashed projects aren't counted or listed; the storage figure includes them, and a line under it says how much is in the trash.
  - "Files" counts logical files (source files, documents and profiles); every version is counted separately as well. Storage is measured on disk (models, documents, thumbnails and photos). Largest projects (top 10) are sized from the database: every version of every file, plus photos.
- **User management:** create users, reset passwords, delete users (with the absorb-or-delete-projects choice), and log out all users (every session but the admin's current one).
- **Category management.**
- **Library check:** shown as "Missing and leftover files", its "Check for problems" button compares the database with the files volume and lists records whose file is missing, files and folders no record points to, and partial files (interrupted copies). Files of trashed projects are expected, and a missing one is marked as in the trash. It only reports, except that partial files can be deleted with a second button. Nothing runs on a schedule. A file still being uploaded can show as missing until the check is run again.
- **Database backup:** a manual "download backup" button that exports the database only (no model files). No scheduled backups. The copy is made with SQLite's `VACUUM INTO` in the cache volume (a consistent snapshot while the app runs), streamed as `print-archive-<timestamp>.db`, and deleted once sent.
- **Library export:** an "Export library" button, separate from the backup, downloads every version of every model file, and every photo, as one ZIP with names a person can read. It is not a backup: the app can't import or restore it. Thumbnails, collections (private to each user) and trashed projects are left out.

  ```
  print-archive-export-<timestamp>.zip
    <Category>/<Project title>/
      README.md               owner, category, tags, designer, source, license, description,
                              profile descriptions, version notes, the documents and the photo list
      sources/organizer_base_v1.stl
      sources/organizer_base_v2.stl
      profiles/0.4mm PLA_v1.3mf
      documents/Assembly guide_v1.pdf
      photos/photo-1.webp     the project's photos, numbered in order
      photos/0.4mm PLA.webp   a profile's photo, under the profile's name
  ```

  Filenames follow [Downloads](#downloads). Folders with the same name are numbered (`Organizer (2)`), oldest project first.

- **Restore** is not in the UI; it is done with the `restore-database` command in the container (see [deployment.md](deployment.md)).

## Projects

A project is the top-level item in the library.

- **Required at creation:** title, at least one model or profile, and category (pre-selected as "Uncategorized").
- **Optional:** description, tags, source URL, original designer, license (the dropdown includes "None / Unknown").
- **Metadata:**
  - Title
  - Description (markdown)
  - Category (exactly one, chosen from the admin-managed list)
  - Tags (free-form, created by users, up to 5 per project)
  - Source URL
  - Original designer / credit
  - License (dropdown from the hardcoded list in `packages/shared/src/licenses.ts`: None / Unknown, the six CC BY 4.0 variants, CC0, GPL v3, MIT, Standard Digital File License, All rights reserved)
- **No auto-fill:** project details are always entered manually, even when the first upload is a 3MF that contains a title or designer. (Only profiles auto-fill.)
- **Related projects:** the project page shows an automatic feed of related projects based on shared tags and category. Projects are never explicitly linked to each other (no remix links).
  - Up to 8 projects, ranked by number of shared tags, with a boost for the same category; newest breaks ties. "Uncategorized" doesn't count as a shared category.
  - Excludes the current project. Hidden when nothing is related.
- **Contents:**
  - **Source files:** STL, FCStd (FreeCAD), .blend (Blender) and STEP (`.step` or `.stp`) files, downloadable and versioned. A source file is labeled with its v1 filename until the owner or admin renames it (see [Renaming](#renaming-source-files-and-documents)); the label stays the same across versions, with a version badge (e.g., "v3") next to it. Each version still shows the filename it was uploaded with ("from <filename>") when that differs from the label.
  - **Documents:** PDFs such as assembly guides and hardware lists. Downloadable (never shown in the browser) and versioned like source files, listed in their own section with their own "Add documents" button. Optional.
  - **Profiles:** 3MF-based print variants (see below).
- **Unique names within a project:** no two source files or documents can share a label (filename), and no two profiles can share a name. The comparison is case-insensitive, so ZIPs extract cleanly on Windows and macOS. A duplicate source filename is rejected on upload. If a profile's pre-filled name is already taken, the user must rename it before saving. Only versions of the _same_ file may share a name. A rename is rejected the same way, though changing only the capitalization of a file's own name is allowed.
- **At least one model or profile must always exist.** Documents don't count, and can always be deleted. Owners can delete whole files (all versions), but deleting the project's last remaining source file or profile (or the only version of it) is blocked. To remove everything, delete the project.
- **Deletion:** moves the project to the [trash](#trash). Deleting a file, profile, version or photo is immediate and permanent.
- **Images:** a project is shown by a [photo](#photos) if it has one, else by the 3MF's own plate image or a render of the model (see [frontend.md](frontend.md#3d-viewing-and-thumbnails)).

## Trash

- Deleting a whole project (owner or admin) moves it to the trash. Nothing else goes there.
- A trashed project is **hidden everywhere else**: the grid, search, category counts, the owner filter, related projects, collections, both dashboards' counts and lists, and the library export. Its page, editing and downloads are "not found" for everyone, the admin included.
- Collections remember it, so restoring puts it back where it was, in the collections and in the grid (its creation date doesn't change).
- **Trash** (`/trash`, sidebar) lists your own trashed projects, newest first, with each one's size and the total. You can restore one, delete one permanently, or empty the trash.
- **All Trash** (admin group) is everyone's, the admin's own included: the admin can restore or delete any of them, or empty everyone's trash at once.
- A project the admin trashed is in its **owner's** trash, and the owner may restore it or delete it permanently.
- Only a trashed project can be deleted permanently (apart from [deleting a user](#users-and-roles)). Nothing empties the trash on a schedule.
- On the Users page, a user's project count leaves out trashed projects; the delete-user dialog says how many more are in the trash.

## Photos

Uploaded pictures of the real print. The owner or admin adds them; model renders are never replaced or removed by them.

- **Project photos:** up to 8, in an order the owner chooses. The first is the **cover**.
- **Profile photo:** one per profile. It belongs to the profile, not a version, so it stays through new versions. It's shown instead of the render in the profile list, and alongside the plate renders on the project page.
- **Project image** (grid, collections, dashboard, related projects), the first available of: the cover, the default profile's photo, then the renders.
- **No cropping by the user.** Thumbnails (cards, the preview strip, the profile list) are center-cropped to 4:3, so parts of a photo of another shape are cut off there. The project page's large view shows the whole photo, with a blurred, enlarged copy filling the sides.
- **What's kept:** an upright copy no larger than 2400 px and the 4:3 thumbnail, both without metadata (camera photos can carry GPS coordinates). The file as uploaded is not kept.
- **Adding:** on the edit page, or optionally while creating a project or adding a profile. A profile's photo can also be changed with its name and description on the project page.
- "Download all" contains print files only, not photos.

## Categories and Tags

- **Categories:** a flat list (no nesting) managed by the admin. Every project has exactly one category (required).
  - **Built-in categories** (inserted by the `0_init` migration, listed in `BUILT_IN_CATEGORY_IDS`) cannot be renamed or deleted: "Uncategorized", Toys & Games, Household, Tools, 3D Printing, Miniatures, Fashion, Art and Education. The admin can add others. Additions to this list don't reach existing installs.
  - "Uncategorized" is the default for new projects.
  - Deleting a category moves its projects to "Uncategorized".
- **Tags:** free-form, created by any user while tagging. A project can have up to 5 (see Validation Rules). The admin manages them on the Tags page; every change applies to trashed projects too.
  - **Rename.** The new name follows the tag rules. Renaming to another tag's name merges the two, after saying so.
  - **Merge** two or more tags into one of their names. A project that had several of them ends with that tag once. Up to 101 tags can be merged at a time.
  - **Delete**, which removes the tag from every project.
  - **Clean up unused** removes the tags no project uses. A tag on a project in the trash is in use, so a restored project keeps its tags. Unused tags are never removed automatically.

## Profiles (Variants)

Profiles work like MakerWorld profiles: each one is a 3MF with its own print settings.

- **Default profile:** the owner marks one profile as the project's default, which is selected when the project page opens. The first profile created becomes the default automatically. If the default is deleted, the first remaining profile alphabetically becomes the default.
- **Selector ordering:** the default profile first, then the rest alphabetically by profile name.
- **A profile is strictly a 3MF.** STL, FCStd, .blend and STEP files live at the project level as source files.
- **Creating profiles:** a 3MF can be added at project creation (each becomes a profile, alongside any STL/FCStd/.blend/STEP source files) or later with "Add profile" on the project page (one 3MF at a time). The project page's "Add files" stays source-files only.
- **Name and description** are pre-filled from the parsed 3MF **when the profile is created**. Name: the 3MF's `ProfileTitle` metadata, else `Title`, else the filename without `.3mf`, else "Profile" (a file named just `.3mf`). Description: `ProfileDescription` (Bambu stores escaped HTML), converted to plain text, and shortened (ending in "…") if over the description limit. The browser reads the same metadata before upload so the user can edit the pre-filled values; the server parses the 3MF itself and stores its own result. The user may override them; a blank name falls back to the 3MF's, but a blank description is kept (the user cleared it on purpose). Overrides change only what is displayed, never the parsed data. New versions never change the profile's name or description (the parsed values are still stored per version); only the owner or admin changes them.
- **What is displayed, by data available:**
  - 3MF only: basic info near the profile selector: nozzle size, filament (e.g., "0.4mm PLA"), plate count.
  - 3MF + gcode.3mf: the basic info, plus **total** print time and **total** filament grams across all plates. With a partial slice, the totals cover the sliced plates and say so (e.g., "3 of 7 plates sliced").
  - Non-Bambu/Orca 3MF: still accepted as a profile; fields that can't be read are left blank.
- **One plate's settings:** from a plate's image, the print settings can be seen for that plate alone: its own time, filament and objects, plus the settings the plates share.
- **Partial gcode data** (e.g., not every plate sliced) is acceptable.
- **A gcode.3mf that doesn't match** the 3MF is refused with the list of differences. The owner or admin can then force the upload; the print settings say the numbers came from a file that didn't fully match.

## Versioning

The same rules apply to source files (STL/FCStd/.blend/STEP), documents (PDF) and profile 3MFs.

- New versions are created through an explicit "upload new version" action, never by re-uploading a file with the same name.
- **A new version must be the same file type** as the original (STL → STL, FCStd → FCStd, .blend → .blend, STEP → STEP with either extension, PDF → PDF, 3MF → 3MF). A different format is added as its own source file.
- Each version has an optional **notes** field describing the changes.
- **The project page only shows the latest version**: there is no version selector, so viewing, downloading and attaching gcode data all act on it. Older versions are kept, and the owner or admin can download them from the edit page. The notes of every version are listed in the profile's info modal and the source file's "Details".
- **Only the latest version can be deleted** (for example, to undo a mistaken upload). Version numbers are reused, so deleting v3 and uploading again creates a new v3. Gaps are not possible. Versions, whole files and whole profiles are deleted from the edit page, which is also where new versions are uploaded.

## Renaming Source Files and Documents

- The owner or admin can rename a source file or document from the "⋯" menu on the edit page. Profiles have their own name, changed in their "Edit details" dialog.
- The rename is for the file as a whole: **every version** downloads under the new name (single downloads, "Download all" and the library export). Each version keeps the filename it was uploaded with, shown as "from <filename>".
- Only the part before the extension can change; the extension (`.stl`, `.STP`, ...) stays as it was, so a file can't change type. Typing the extension anyway doesn't double it.
- The name is at most 200 characters and can't contain characters invalid in filenames (`< > : " / \ | ? *` or control characters); such a name is refused, not cleaned up.

## Downloads

- Each source file, document and profile can be downloaded individually, including older versions.
- A single download (and an "Open in slicer" link) is named `<project>_<label>_v<N>.<ext>`: the project's title, then the source file's label (its current name) or the profile's name, so files from different projects with the same profile or file name stay apart (e.g., `Desk Organizer_0.4mm PLA_v2.3mf`, `Desk Organizer_base_v3.stl`). Characters that are invalid in filenames are removed. The project part is cut to 50 bytes and the whole name to 240 bytes (the label is shortened; the version and extension are always kept), and cuts never split a character. A title with no characters a filename can use gets no prefix. "Open in slicer" links keep only ASCII letters, digits and `._-`, so a non-Latin project title can disappear from them; the browser download keeps it. The names follow the current project title and label, so renaming either changes every version's download name.
- Inside "Download all" and the library export the project is already the ZIP or folder name, so entries are named `<label>_v<N>.<ext>` without it. Names that end up identical are numbered (`PLA_v1 (2).3mf`).
- "Download all" streams a ZIP of the **latest version** of every source file, document and profile in the project. Older versions are never included. ZIP layout:

  ```
  <Project Title>.zip
    sources/organizer_base_v3.stl
    sources/organizer_lid_v1.fcstd
    profiles/0.4mm PLA_v2.3mf
    documents/Assembly guide_v2.pdf
  ```

## Browsing and Search

- **Search:** title, description, and tags only. Every word must match somewhere (case-insensitive substring); characters like `%` match literally. Only the first 8 words count, and case folding covers ASCII letters only.
- **Filters:** category, owner and designer. Categories are one-click tabs above the grid, each with its project count across the whole library; empty ones are hidden. "All" comes first, then the 6 categories with the most projects (ties by name); the rest are in a "More" menu, by name. "Uncategorized" is always last (in the menu when there is one), and a menu that would hold only one category shows it as a tab instead. A selected category from the menu also gets a tab. Owner is a dropdown listing only users who own a project. Designer is an exact match, ignoring capitalization, reached by clicking a project's designer; while on, the page heading reads "Projects Designed by <name>" in place of "Projects", and "Clear filters" removes it. It has no dropdown. The default view shows all projects. Search and filters live in the URL (`/?q=&category=&owner=&designer=`), so the project page links its owner, category, designer and tags to filtered views.
- **Sort:** newest first by **creation date** (the only option). Edits, new profiles, and new versions never reorder the grid.
- **Home page:** the newest-first project grid (no featured or pinned projects).
- **Grid cards** show only the thumbnail, project title, and the original designer, or the owner's username when no designer is listed. The title is cut off after 2 lines and the name under it after 1, both with an ellipsis. The owner filter still goes by owner.
- **Designer names are displayed in lowercase** (grid cards and the project page). They are stored as typed, and the edit form and library export keep that capitalization. Usernames are not lowercased.
- **Infinite scroll** (24 per page) using cursor (keyset) pagination on an indexed `createdAt`/`id`. Thumbnails are lazy-loaded static images with cache headers. List virtualization is optional.

## Collections

- Private to the user who creates them (bookmarks).
- **Fields:** name, plus an optional description.
- A project can be in any number of collections, owned by the same user or by different users.
- **Cover:** the image of a random project in the collection. A collection has no cover upload of its own.
- **Ordering:** by date added to the collection, most recent first.
- **Adding projects:** only from the project page, using an "Add to collection" menu (logged-in users). The menu can also create a new collection on the spot (with the project already in it). Projects are removed from a collection on its page.
- **Listing:** "Collections" in the sidebar; a user's collections are listed alphabetically. The cover is picked at random on each request (never stored). Another user's collection, including for the admin, is reported as not found.

## Non-Goals

These run against what the app is meant to be:

- Print tracking / print logs
- Printer or filament inventory
- Remix or explicit project-to-project links
- Social features

## Out of Scope (for now)

- Email of any kind
- Multiple admins / transferring admin rights
- Project ownership transfer (other than admin absorbing a deleted user's projects)
- Users deleting their own accounts
- Disabling registration
- Personal API tokens / public API contract
- Bulk import (folder or ZIP)
- Time-based trash purging
- A trash for files, profiles, versions or photos
- Duplicate file detection
- Slicers other than Bambu Studio and OrcaSlicer
- FCStd, .blend or STEP parsing or viewing
- Source file types beyond STL, FCStd, .blend and STEP (no OBJ, SCAD, etc.), and document types other than PDF
- Viewing or searching PDFs in the app
- Search or filtering by parsed data (material, print time, etc.)
- Auto-filling project details from uploaded files
- Featured / pinned projects
- Restorable backups of model files from the UI; importing a library export; scheduled backups; restore from the UI
- Internationalization (i18n)
- Publicly published Docker images and GitHub Actions workflows (a GitHub workflow is planned later)
