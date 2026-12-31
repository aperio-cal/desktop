# Aperio for the desktop

Aperio is a calendar, task and contact app for Windows, macOS and Linux that is built for the
keyboard and the screen reader first. This repository is its desktop app: a Tauri window with
a React interface. What Aperio does is decided in its core, which both this app and the one
for the phone are built on; it is here as the submodule `core/`.

- Website and guides: <https://aperiocal.app>
- The core, its documentation and the issues of all of Aperio:
  <https://github.com/aperio-cal/aperio>
- The app for iOS and Android: <https://github.com/aperio-cal/mobile>

## Build it

You need Rust, Node 24 and [wasm-pack](https://rustwasm.github.io/wasm-pack/), on Linux also
what the window, the sounds and the key store are built with:

```sh
sudo apt install build-essential libwebkit2gtk-4.1-dev libayatana-appindicator3-dev \
  librsvg2-dev libssl-dev libgtk-3-dev libsoup-3.0-dev libjavascriptcoregtk-4.1-dev \
  libasound2-dev
```

More is in [Getting started](https://aperiocal.app/developers/getting-started/).

```sh
git clone --recurse-submodules https://github.com/aperio-cal/desktop
cd desktop
npm ci
cargo xtask stage-plugins --build
npm run tauri dev
```

`cargo xtask dist` builds the portable folder that a release ships.

## Check it

```sh
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo xtask stage-plugins --build
cargo test --workspace
npx tsc --noEmit
npm run lint
npm test
```

## The core

`core` points at one commit of the core. To take a newer one:

```sh
git submodule update --remote core
```

Then run the checks, and commit the new pointer. A rule that both apps need belongs in the
core: change it there first, then move the pointer here.

## The adapters

What Aperio connects to (CalDAV, Exchange, Google and so on) are its adapters, each with a
repository of its own under <https://github.com/aperio-cal>. `Cargo.toml` names each with a
tag. For a newer one, change its tag, run `cargo update -p adapter-<name>-plugin` and then the
checks. It is built with the core that lies in `core`, whichever one it uses for itself.

`plugins/` has a shell of a few lines for each, which makes it a library the app loads. The
tests load what `cargo xtask stage-plugins --build` put beside the app, so run it before them.
To leave an adapter out, remove its folder there and its lines in `Cargo.toml`: the one with
its tag and those under `[profile.release.package…]`.

## Licence

MIT or Apache-2.0, as you like.
