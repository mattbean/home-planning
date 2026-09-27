# Roomy

A simple home planner: lay out a multi-floor house in 2D and 3D, with rooms, ceiling heights and furniture, without the learning curve.

- **Draw rooms, not walls.** Drag out a rectangle or click corner by corner. Rooms snap together and the walls build themselves, with exterior walls thicker than interior ones.
- **Everything snaps.** Corners line up with guides, rooms dock against each other, and furniture slides flush against walls and tucks into corners.
- **Type measurements the way you say them.** `12' 6"`, `12.5`, `150"`, `3.8 m` all work. Click any dimension on the plan to change it.
- **Multiple floors.** Stack floors, give each its own ceiling height, and trace over the floor below. Stairs cut through the floor above automatically. A single room can have a taller ceiling, like a double-height living room.
- **Live 3D.** A dollhouse view with a cutaway mode, and a walk-through at eye level (drag to look, WASD to move, click the floor to walk there).
- **Real furniture.** Around 50 pieces at standard sizes, each with a plan symbol and a 3D model: beds, sofas, kitchens, bathrooms, stairs, cars.
- **Walls you can open up.** Click a wall to add a door or window, or remove the wall while keeping the rooms as separate spaces.
- **Try variations.** Keep several plans and duplicate one to try a different layout.
- **Keeps your work.** Autosaves in the browser, with undo/redo, file save/open, and PNG export of the plan or a 3D snapshot.
- Feet and inches or metric, light and dark themes, and phone layouts.

## Run it

```bash
npm install
npm run dev           # http://localhost:5173 (the website's home page is at /home.html)
npm run build         # static site in dist/
npm run build:single  # dist-single/roomy.html: one file that opens anywhere, even from disk
npm test              # geometry, walls, snapping, openings and unit parsing
```

## Mac app

Roomy also runs as a Mac app, built with [Tauri](https://tauri.app): the same UI in a native window using the WebKit that ships with macOS, so the app is about 10 MB. It needs Rust 1.90 or newer through rustup (`rustup update stable`) and Xcode. The app scripts put rustup's `~/.cargo/bin` first on `PATH`, so an older Rust from Homebrew doesn't get in the way.

```bash
npm run app        # open the app in development, with hot reload
npm run app:build  # a local build: bundle/macos/Roomy.app and bundle/dmg/Roomy_<version>_aarch64.dmg under src-tauri/target/release/
                   # (without the signed update files; npm run release makes those)
```

Each plan is a file in `~/Library/Application Support/com.mattbean.roomy/Plans/`, in the same format as "Save to file". Every change is written right away (a drag when it ends), through a temporary file, so quitting or a crash can't lose the last edit or leave half a plan. Deleted plans move to `Plans/Deleted/`. WebKit's localStorage is only a cache that the files refill on each launch. The folder is named after the app identifier, so don't change the identifier in `src-tauri/tauri.conf.json`. "Save to file" and the image exports open the native save dialog. The build is ad-hoc signed, which is enough to run it on the Mac that built it. Other people can install it from the download page, but macOS asks them to allow it once in System Settings → Privacy & Security; signing with a Developer ID and notarizing with Apple removes that step.

### Use Roomy with Claude

Roomy includes an MCP server, so Claude Desktop and Claude Code can design and edit homes in it. Describe a home ("a 3-bed ranch with an open kitchen and a big deck") and Claude plans the rooms, lays them out, adds doors, windows and furniture, checks the result, looks at a drawing of it, and fixes what it finds. Every change shows up live in Roomy and can be undone there with ⌘Z.

To connect, open the menu in the Mac app → **Connect to Claude…**:

- **Claude Desktop:** click *Install in Claude Desktop*, then *Install* in Claude.
- **Claude Code:** run the `claude mcp add` command it shows (needs Node.js).

Claude gets these tools: `list_plans`, `get_plan`, `create_plan`, `edit_plan` (a batch of changes, all saved or none), `check_plan`, `render_plan` (a PNG of each floor), `get_catalog`, `get_design_guide`, `plan_history`, `revert_plan` and `show_in_roomy`, plus a `design_home` prompt.

How it works: the server (`mcp/`) is bundled into one file that ships inside the app, in `Roomy.app/Contents/Resources/mcp/`, so it updates along with Roomy. The Claude Desktop extension (`Roomy.mcpb`) is only a small launcher that finds the app and starts that file. The server edits the same plan files the app saves, using Roomy's own geometry code; the app watches the folder and shows each change as one undoable step. Before every write the server keeps the old version in `Plans/History/`, which `revert_plan` restores. Renders use the app's plan drawing, rasterized with resvg (WebAssembly).

```bash
npm run build:mcp                         # dist-mcp/: roomy-mcp.mjs, resvg.wasm, Roomy.mcpb
npm test                                  # includes the MCP tools, end to end over an in-memory client
npm run build:mcp && npx tsx mcp/eval.ts  # has a headless Claude design 10 homes from one sentence each,
                                          # then checks and renders them (EVAL_OUT sets the folder)
```

### Releasing

```bash
# bump "version" in package.json, commit, then:
npm run release -- "What changed, in a sentence"
```

This builds the app, signs the update with the key in `~/.tauri/roomy-updater.key` (password in the login Keychain as "Roomy updater key password"), uploads the `.dmg` and the update to the bucket, publishes `latest.json`, and tags the commit `v<version>`. Installed apps check for updates a few seconds after they open and offer an "Update to …" button; the menu also has "Check for updates…".

Keep a copy of the key and its password somewhere safe, such as a password manager. Installed apps only accept updates signed with that key, so without it they can't be updated and everyone would have to reinstall.

It's live at https://roomy-production-fdc4.up.railway.app, hosted on [Railway](https://railway.com). Every push to `main` deploys once CI passes. Railpack runs `npm run build`, then `npm start` runs `server/index.ts`, a small [Hono](https://hono.dev) server that Node runs directly (no build step). It serves:

- `/`: the home page (`home.html`, drawn with the app's own plan code from `src/home/`)
- `/app`: the web app, with long-lived caching for the hashed files in `dist/assets/`
- `/download`: the Mac app's download page, and `/download/mac` for the latest `.dmg`
- `/updates/latest.json` and `/updates/releases/…`: the feed the Mac app updates from

Release files live in a private Railway bucket (`releases`). The server hands out links to them that expire after 10 minutes.

The Railway project (the site and the bucket) is defined in `.railway/railway.ts`. Railway doesn't read that file on deploy, so after you change it run `railway config plan` to preview and `railway config apply` to apply.

## How it's built

React 19 + TypeScript + Vite. The plan is an SVG canvas, and the 3D view uses three.js through react-three-fiber. State lives in a single zustand store with immer, and undo/redo keeps snapshots per gesture.

All lengths are stored in meters. Walls are never stored: `src/lib/walls.ts` derives them from room outlines, merging edges that neighbouring rooms share and cutting holes for doors and windows. That's what makes rooms feel like they build themselves.

```
src/
  home/        the website's home page: the drawn-then-3D hero, measurement demo, furniture sheet
  lib/         geometry, walls, snapping, units, catalog (with procedural 3D models), ops
  store/       app state, undo history, sample house
  components/
    plan/      2D editor: SVG canvas, furniture symbols, empty state
    three/     3D: floors, walls, openings, furniture, walk controls
mcp/           the MCP server Claude uses: plan edits, furnishing, checks, renders, design guide
src-tauri/     the Mac app: window, plan files on disk and the folder watcher, save dialogs, icons
```
