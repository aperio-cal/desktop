//! `cargo xtask <task>` in the desktop's folder — what its build needs beside cargo and vite.

use std::env;
use std::path::PathBuf;
use std::process::{Command, ExitCode};

mod dist;
mod plugins;
mod ui_embedded;

/// Where the core is, seen from the desktop's folder.
const CORE: &str = "core";

fn main() -> ExitCode {
    let args: Vec<String> = env::args().skip(1).collect();
    let done = match args.first().map(String::as_str) {
        Some("stage-plugins") => plugins::stage(&args[1..]),
        Some("pack-plugins") => plugins::pack(&args[1..]),
        Some("ui-embedded") => ui_embedded::ui_embedded(&args[1..]),
        Some("dist") => dist::dist(&args[1..]),
        _ => Err(USAGE.to_string()),
    };
    match done {
        Ok(report) => {
            println!("{report}");
            ExitCode::SUCCESS
        }
        Err(err) => {
            eprintln!("error: {err}");
            ExitCode::FAILURE
        }
    }
}

const USAGE: &str = "\
cargo xtask <task>

Tasks:
  stage-plugins [--release] [--target <triple>] [--build | --check] [--dir <path>]
        Put every adapter the app ships (`plugins/`) into
        target/<profile>/plugins/bundled/<plugin-id>/ (or --dir), beside the
        app's binary, which looks for them there. What tauri.conf.json runs.

        --build   build them first, and nothing else.
        --check   change nothing and prove that they are all there: for CI, and
                  with --dir for a folder put together elsewhere, such as the
                  one of the macOS build for both processors.

  pack-plugins [--release] [--target <triple>] [--out <dir>]
        Pack every staged adapter into a `.aperio` archive, which the plugin
        installer reads: target/<profile>/plugins/packaged/ (or --out)
        `<plugin-id>-<version>-<triple>.aperio`.

  ui-embedded <binary> [--dist <dir>]
        Prove a built desktop binary carries its user interface: every file of
        the frontend build (dist/, or --dist) must be in the binary under the
        path Tauri serves it at (`/index.html`, `/assets/...`). Tauri embeds
        the frontend only with its `custom-protocol` feature, which
        `tauri build` switches on by itself and a plain `cargo build` does not;
        without it the binary loads the dev server's address and opens an
        empty window. For CI, after every artifact build. Changes nothing.

  dist [--no-build] [--version <v>] [--label <label>] [--out <dir>] [--zip]
        Build the desktop artifact as CI does and assemble its portable folder:
        `npm run tauri -- build` (plugins built and staged, frontend, binary
        with the frontend embedded), then `stage-plugins --release
        --check` and `ui-embedded`, then `Aperio-<version>-<label>/` with the
        binary and `plugins/` side by side, under dist-stage/ (or --out).
        Before building it says which built-in OAuth clients and keys the
        build can bake (names and source only). Run `npm ci` first.

        --no-build  skip the build: for CI, which runs `tauri build` as its
                    own step with the secrets in that step's environment.
        --version   default: the short commit; a leading `v` is dropped.
        --label     default: this platform, e.g. windows-x86_64.
        --zip       also write Aperio-<version>-<label>.zip beside the folder.
        Under GitHub Actions it appends `name=<folder>` to GITHUB_OUTPUT.";

/// The desktop's folder and the one its builds are in.
struct Desktop {
    root: PathBuf,
    target: PathBuf,
}

impl Desktop {
    fn find() -> Result<Self, String> {
        Self::of(&metadata(&["--no-deps"])?)
    }

    fn of(metadata: &serde_json::Value) -> Result<Self, String> {
        let folder = |field: &str| {
            metadata[field]
                .as_str()
                .map(PathBuf::from)
                .ok_or_else(|| format!("cargo metadata has no {field}"))
        };
        Ok(Self {
            root: folder("workspace_root")?,
            target: folder("target_directory")?,
        })
    }

    fn core(&self) -> PathBuf {
        self.root.join(CORE)
    }
}

fn cargo() -> String {
    env::var("CARGO").unwrap_or_else(|_| "cargo".to_string())
}

/// What cargo says of this workspace.
fn metadata(more: &[&str]) -> Result<serde_json::Value, String> {
    let out = Command::new(cargo())
        .args(["metadata", "--format-version", "1"])
        .args(more)
        .output()
        .map_err(|e| format!("cargo metadata: {e}"))?;
    if !out.status.success() {
        return Err(format!(
            "cargo metadata failed:\n{}",
            String::from_utf8_lossy(&out.stderr)
        ));
    }
    serde_json::from_slice(&out.stdout).map_err(|e| format!("cargo metadata: {e}"))
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    #[test]
    fn the_desktop_writes_no_marker_text_by_hand() {
        let desktop = Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
        marker_text::none_in(&[desktop.join("src-tauri/src")], 20);
    }

    /// `Cargo.toml` builds libraries for size and names those of Aperio, the adapters too, as
    /// built for speed; one it does not name would be slow without a word.
    #[test]
    fn every_crate_of_aperio_is_built_for_speed() {
        let lock = include_str!("../../Cargo.lock");
        let manifest = include_str!("../../Cargo.toml").replace("\r\n", "\n");
        let ours: Vec<&str> = lock
            .split("[[package]]")
            .skip(1)
            .filter(|package| !package.contains("source = \"registry"))
            .filter_map(|package| package.split('"').nth(1))
            .filter(|name| !name.ends_with("-cdylib"))
            // The app itself, and what only builds or tests it.
            .filter(|name| {
                let apart = [
                    "aperio",
                    "desktop-xtask",
                    "licence-list",
                    "adapter-checks",
                    "marker-text",
                ];
                !apart.contains(name)
            })
            .collect();
        // An adapter that uses one more crate of the core would bring it along a second time.
        let twice = lock.split("[[package]]").find(|package| {
            package.contains("source = \"git+") && !package.contains("name = \"adapter-")
        });
        assert_eq!(twice, None, "a crate of the core is named under `[patch]`");
        assert!(ours.contains(&"cal-core"), "{ours:?}");
        assert!(ours.contains(&"adapter-caldav"), "{ours:?}");
        for name in ours {
            let entry = format!("[profile.release.package.{name}]\nopt-level = 3\n");
            assert!(manifest.contains(&entry), "{name} is built for size");
        }
    }
}
