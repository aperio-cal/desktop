//! Load the bundled cal-adapter and sync-adapter plugins at
//! host startup (DESIGN.md §20.5 + §22.2).
//!
//! ## Path resolution
//!
//! The release zip lays plugins out next to the binary:
//!
//! ```text
//! Aperio-VERSION-PLATFORM/
//! ├── Aperio.exe
//! └── plugins/
//!     └── bundled/
//!         └── com.aperio.cal-adapter-caldav/
//!             ├── plugin.json
//!             └── com.aperio.cal-adapter-caldav.dll
//! ```
//!
//! At runtime [`build_manager`] looks `plugins/bundled/` up
//! relative to [`std::env::current_exe`], which gives the same
//! layout for the in-tree dev build (`target/<profile>/`) and
//! the release artifact.
//!
//! ## Dev workflow
//!
//! `cargo xtask stage-plugins --build` builds the adapters the app ships
//! (`plugins/`) and copies each, with its `plugin.json`, into
//! `target/<profile>/plugins/bundled/<id>/`. `npm run tauri dev` and
//! `npm run tauri build` run it themselves, through `tauri.conf.json`'s
//! `beforeDevCommand` / `beforeBuildCommand`. Without it that folder is empty:
//! the app starts, and every account says that its adapter is missing.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use plugin_core::{PluginManager, BUNDLED_PLUGINS_DIR, USER_PLUGINS_DIR};
use tracing::{info, warn};

/// Build a [`PluginManager`] populated by `dlopen`ing every
/// shared library found under `<binary-dir>/plugins/bundled/`
/// (read-only, ships with the app) AND
/// `<data_dir>/plugins/user/` (user-writable, populated by the
/// §20.7 `.aperio` installer).
///
/// Per-plugin load errors are logged but never fail the startup
/// — a broken plugin must NEVER keep the rest of the app from
/// coming up.
pub fn build_manager(data_dir: &Path) -> Arc<PluginManager> {
    let manager = PluginManager::new(cal_core::VERSION);

    // Bundled scan first — these are guaranteed to be present
    // on every install and shouldn't be overridden by a
    // community plugin with the same id (the duplicate-id
    // check in `PluginManager::insert` ensures the user-side
    // load fails, leaving the bundled copy active).
    match bundled_dir() {
        Some(bundled) => {
            info!(
                path = %bundled.display(),
                "scanning bundled plugins directory",
            );
            let errors = manager.scan_dir(&bundled);
            for err in errors {
                warn!(?err, "bundled plugin failed to load");
            }
        }
        None => {
            warn!(
                "couldn't resolve `plugins/bundled/` relative to current_exe(); \
                 no bundled plugins will load",
            );
        }
    }

    // User scan: `<data_dir>/plugins/user/`. Missing dir is
    // first-run-normal and PluginManager::scan_dir handles
    // that silently.
    let user_dir = user_plugins_dir(data_dir);
    info!(
        path = %user_dir.display(),
        "scanning user plugins directory",
    );
    let errors = manager.scan_dir(&user_dir);
    for err in errors {
        warn!(?err, "user plugin failed to load");
    }

    info!(plugin_count = manager.len(), "all plugins loaded");
    Arc::new(manager)
}

/// `<data_dir>/plugins/user/` — where the §20.7 installer
/// extracts `.aperio` archives.
pub fn user_plugins_dir(data_dir: &Path) -> PathBuf {
    data_dir.join(USER_PLUGINS_DIR)
}

/// Compute the bundled-plugins directory path:
/// `<dir-of-current-exe>/plugins/bundled/`. Returns `None` only
/// when [`std::env::current_exe`] fails (very rare — would mean
/// the OS lost track of the process binary).
fn bundled_dir() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let exe_dir = exe.parent()?;
    Some(exe_dir.join(BUNDLED_PLUGINS_DIR))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bundled_dir_resolves_under_current_exe() {
        let dir = bundled_dir().expect("current_exe should resolve");
        assert!(dir.ends_with("plugins/bundled") || dir.ends_with("plugins\\bundled"));
    }

    /// What `cargo xtask stage-plugins --build` put beside the profile's binary, somewhere above
    /// the test's own. Without it `cargo test` passes on a fresh checkout; CI stages first, and
    /// there an empty place is an error, as a skip reads as green.
    fn staged() -> Option<PathBuf> {
        let test = std::env::current_exe().expect("the test's own path");
        let staged = test
            .ancestors()
            .map(|folder| folder.join(BUNDLED_PLUGINS_DIR))
            .find(|folder| folder.is_dir());
        if staged.is_none() {
            assert!(std::env::var_os("CI").is_none(), "nothing is staged");
            eprintln!("skipping: run `cargo xtask stage-plugins --build` first");
        }
        staged
    }

    fn folders(staged: &Path) -> Vec<PathBuf> {
        let there = std::fs::read_dir(staged).expect("the staged folder");
        let folders = there.flatten().map(|it| it.path());
        folders.filter(|it| it.is_dir()).collect()
    }

    /// Every adapter the app ships loads, answers for what its manifest speaks of, and gets
    /// along with the others.
    #[test]
    fn what_is_staged_loads_and_gets_along() {
        let Some(staged) = staged() else { return };
        let manager = PluginManager::new(cal_core::VERSION);
        let errors = manager.scan_dir(&staged);
        assert!(errors.is_empty(), "{errors:?}");
        let loaded = manager.all();
        assert_eq!(loaded.len(), folders(&staged).len());
        for plugin in &loaded {
            // Staging copies a library and a manifest, and the library may be an older one.
            adapter_checks::is_what_it_says(plugin);
            // The exports are the shell's: one that forgets the sign-in builds and loads.
            adapter_checks::exports_what_it_says(plugin);
        }
        let host = host_core::builtin_adapters::builtin_manifests();
        adapter_checks::together(&manager, host, &["de", "en"]);
    }

    /// An adapter packed as an archive and installed from it loads as well.
    #[test]
    fn what_is_staged_survives_an_archive() {
        let Some(staged) = staged() else { return };
        let work = tempfile::tempdir().expect("a folder");
        let manager = PluginManager::new(cal_core::VERSION);
        for folder in folders(&staged) {
            let archive = work.path().join("packed.aperio");
            let packed = plugin_core::pack_archive(&folder, &archive).expect("packed");
            let shown = plugin_core::inspect_archive(&archive).expect("shown before installing");
            assert_eq!(shown.id, packed.id);
            let installed = plugin_core::install_archive(&archive, work.path().join("user"))
                .expect("installed");
            manager
                .load_from_dir(&installed.plugin_dir)
                .unwrap_or_else(|e| panic!("{}: {e}", packed.id));
        }
        assert!(!manager.is_empty());
    }
}
