//! The adapters this app ships, as the libraries it loads.
//!
//! An adapter comes from a repository of its own as a Rust library. What makes it loadable is a
//! shell of a few lines in `plugins/<name>/`, which writes the exports the loader looks for: it
//! is a crate of its own, as the app itself could hold the exports of one adapter only. The app
//! ships those that have a shell; a test holds them to what `Cargo.toml` names.
//!
//! They are staged after the build and not by a build script. One of those runs while cargo
//! still compiles the shells, and would find a library missing, or yesterday's.

use std::collections::{BTreeMap, BTreeSet};
use std::env::consts::{DLL_EXTENSION, DLL_PREFIX};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use serde_json::Value;

use super::{metadata, Desktop, USAGE};

/// One adapter the app ships.
#[derive(Debug)]
struct Plugin {
    /// The crate of the loadable library.
    shell: String,
    /// Where the adapter's plugin crate lies, with its `plugin.json`: a folder of cargo's.
    folder: PathBuf,
    /// The id in that manifest, which names the staged folder too.
    id: String,
}

/// What was asked for on the command line.
#[derive(Default)]
struct Asked {
    release: bool,
    build: bool,
    check: bool,
    target: Option<String>,
    dir: Option<PathBuf>,
    out: Option<PathBuf>,
}

impl Asked {
    /// `takes` are the options this task has.
    fn read(args: &[String], takes: &[&str]) -> Result<Self, String> {
        let mut asked = Self::default();
        let mut rest = args.iter();
        while let Some(arg) = rest.next() {
            if !takes.contains(&arg.as_str()) {
                return Err(format!("unknown argument `{arg}`\n\n{USAGE}"));
            }
            let mut value = || {
                rest.next()
                    .ok_or_else(|| format!("{arg} needs a value\n\n{USAGE}"))
            };
            match arg.as_str() {
                "--release" => asked.release = true,
                "--build" => asked.build = true,
                "--check" => asked.check = true,
                "--target" => asked.target = Some(value()?.clone()),
                "--dir" => asked.dir = Some(value()?.into()),
                _ => asked.out = Some(value()?.into()),
            }
        }
        Ok(asked)
    }

    /// Where cargo puts what is built this way.
    fn built(&self, target: &Path) -> PathBuf {
        let mut folder = target.to_path_buf();
        folder.extend(&self.target);
        folder.join(if self.release { "release" } else { "debug" })
    }
}

/// `stage-plugins`: every adapter beside the app's binary, where it looks for them.
pub fn stage(args: &[String]) -> Result<String, String> {
    let takes = ["--release", "--build", "--check", "--target", "--dir"];
    let asked = Asked::read(args, &takes)?;
    if asked.build && asked.check {
        return Err("--build changes what is staged and --check does not; ask for one".into());
    }
    let metadata = metadata(&[])?;
    let desktop = Desktop::of(&metadata)?;
    let plugins = shipped(&metadata)?;
    let built = asked.built(&desktop.target);
    let staged = match &asked.dir {
        Some(dir) => dir.clone(),
        None => built.join("plugins").join("bundled"),
    };
    if !asked.check {
        if asked.build {
            build(&plugins, &asked, &desktop.root)?;
        }
        clear(&plugins, &staged)?;
        for plugin in &plugins {
            copy(plugin, &built, &staged)?;
        }
    }
    check(&plugins, &staged)
}

/// `pack-plugins`: every staged adapter as a `.aperio` archive, which the plugin installer reads.
pub fn pack(args: &[String]) -> Result<String, String> {
    let asked = Asked::read(args, &["--release", "--target", "--out"])?;
    let metadata = metadata(&[])?;
    let built = asked.built(&Desktop::of(&metadata)?.target);
    let folder = built.join("plugins");
    let out = asked.out.unwrap_or_else(|| folder.join("packaged"));
    // In the name, as nothing in the archive says it.
    let triple = match asked.target {
        Some(triple) => triple,
        None => host_triple()?,
    };
    let plugins = shipped(&metadata)?;
    for plugin in &plugins {
        let staged = folder.join("bundled").join(&plugin.id);
        let version = said_by(&staged, "version")?;
        let archive = out.join(format!("{}-{version}-{triple}.aperio", plugin.id));
        // Read back too: an archive nobody has opened may be one nobody can.
        plugin_core::pack_archive(&staged, &archive)
            .and_then(|_| plugin_core::inspect_archive(&archive))
            .map_err(|e| format!("{}: {e}", archive.display()))?;
    }
    Ok(format!(
        "packed {} plugins into {}",
        plugins.len(),
        out.display()
    ))
}

/// The shells of this workspace, each with the adapter it is for.
///
/// A shell is a member that builds a library to load and depends on `plugin-sdk`, whose macro
/// writes the exports. Whatever else it depends on is an error and not a reason to pass it over:
/// a shell that is not recognised is an adapter missing from the app without a word.
fn shipped(metadata: &Value) -> Result<Vec<Plugin>, String> {
    let list = |value: &Value| value.as_array().cloned().unwrap_or_default();
    let packages = list(&metadata["packages"]);
    let named = |package: &Value| package["name"].as_str().unwrap_or_default().to_string();
    // An adapter lies in cargo's folder for what comes by git, its manifest with it.
    let folders: BTreeMap<String, PathBuf> = packages
        .iter()
        .filter_map(|it| {
            let manifest = Path::new(it["manifest_path"].as_str()?);
            Some((named(it), manifest.parent()?.to_path_buf()))
        })
        .collect();
    let members = list(&metadata["workspace_members"]);
    let mut plugins = Vec::new();
    for package in packages.iter().filter(|it| members.contains(&it["id"])) {
        let loadable = list(&package["targets"])
            .iter()
            .any(|it| list(&it["crate_types"]).contains(&"cdylib".into()));
        let mut asks: Vec<_> = list(&package["dependencies"])
            .iter()
            .filter(|it| it["kind"].is_null())
            .map(named)
            .collect();
        if !loadable || !asks.contains(&"plugin-sdk".to_string()) {
            continue;
        }
        let shell = named(package);
        asks.retain(|it| it != "plugin-sdk");
        let [adapter] = asks.as_slice() else {
            return Err(format!(
                "{shell} is a shell around one adapter: it depends on `plugin-sdk` and on that \
                 adapter's `-plugin` crate, not on {asks:?}",
            ));
        };
        let folder = folders
            .get(adapter)
            .ok_or_else(|| format!("cargo does not say where {adapter} is"))?
            .clone();
        let id = said_by(&folder, "id")?;
        plugins.push(Plugin { shell, folder, id });
    }
    plugins.sort_by(|a, b| a.id.cmp(&b.id));
    if plugins.is_empty() {
        return Err("there is no shell in `plugins/`, so the app would connect to nothing".into());
    }
    Ok(plugins)
}

/// One text of the `plugin.json` in `folder`.
fn said_by(folder: &Path, field: &str) -> Result<String, String> {
    let path = folder.join("plugin.json");
    let wrong = |what: String| format!("{}: {what}", path.display());
    let text = fs::read_to_string(&path).map_err(|e| wrong(e.to_string()))?;
    let manifest: Value = serde_json::from_str(&text).map_err(|e| wrong(e.to_string()))?;
    match manifest[field].as_str() {
        Some(said) if !said.trim().is_empty() => Ok(said.to_string()),
        _ => Err(wrong(format!("no {field}"))),
    }
}

/// Builds the shells and nothing else: not the app, which `tauri build` builds with its
/// interface in it.
fn build(plugins: &[Plugin], asked: &Asked, root: &Path) -> Result<(), String> {
    let args = build_args(plugins, asked);
    println!("stage-plugins: cargo {}", args.join(" "));
    let done = Command::new(super::cargo())
        .args(&args)
        .current_dir(root)
        .status()
        .map_err(|e| format!("cargo build: {e}"))?;
    match done.success() {
        true => Ok(()),
        false => Err(format!("cargo build failed ({done})")),
    }
}

fn build_args(plugins: &[Plugin], asked: &Asked) -> Vec<String> {
    let mut args = vec!["build".to_string()];
    args.extend(asked.release.then(|| "--release".to_string()));
    if let Some(triple) = &asked.target {
        args.extend(["--target".to_string(), triple.clone()]);
    }
    for plugin in plugins {
        args.extend(["-p".to_string(), plugin.shell.clone()]);
    }
    args
}

/// Removes the staged folders of adapters the app no longer ships: it loads whatever lies there.
/// Only Aperio's own, as somebody may have put a plugin beside them.
fn clear(plugins: &[Plugin], staged: &Path) -> Result<(), String> {
    for name in strangers(plugins, staged) {
        fs::remove_dir_all(staged.join(&name)).map_err(|e| format!("{name}: {e}"))?;
        println!("stage-plugins: removed {name}, which the app no longer ships");
    }
    Ok(())
}

/// The folders of Aperio's own in `staged` that belong to none of `plugins`.
fn strangers(plugins: &[Plugin], staged: &Path) -> Vec<String> {
    let ours: BTreeSet<_> = plugins.iter().map(|it| it.id.as_str()).collect();
    let there = fs::read_dir(staged).into_iter().flatten().flatten();
    there
        .filter(|it| it.path().is_dir())
        .filter_map(|it| it.file_name().into_string().ok())
        .filter(|name| name.starts_with("com.aperio.") && !ours.contains(name.as_str()))
        .collect()
}

/// The library under the name the loader looks for first, and its manifest.
fn copy(plugin: &Plugin, built: &Path, staged: &Path) -> Result<(), String> {
    let stem = plugin.shell.replace('-', "_");
    let library = built.join(format!("{DLL_PREFIX}{stem}.{DLL_EXTENSION}"));
    if !library.is_file() {
        return Err(format!(
            "{} is not built; `--build` builds it first",
            library.display()
        ));
    }
    let folder = staged.join(&plugin.id);
    let done = fs::create_dir_all(&folder)
        .and_then(|()| fs::copy(&library, folder.join(library_of(plugin))))
        .and_then(|_| {
            fs::copy(
                plugin.folder.join("plugin.json"),
                folder.join("plugin.json"),
            )
        });
    done.map(|_| ()).map_err(|e| format!("{}: {e}", plugin.id))
}

fn library_of(plugin: &Plugin) -> String {
    format!("{}.{DLL_EXTENSION}", plugin.id)
}

/// Every adapter is staged with both halves, and none of Aperio's own beside them.
fn check(plugins: &[Plugin], staged: &Path) -> Result<String, String> {
    let mut wrong: Vec<_> = strangers(plugins, staged)
        .iter()
        .map(|name| format!("{name} is there and not one the app ships"))
        .collect();
    for plugin in plugins {
        for file in [library_of(plugin), "plugin.json".to_string()] {
            let file = staged.join(&plugin.id).join(file);
            if !file.is_file() {
                wrong.push(format!("{} is missing", file.display()));
            }
        }
    }
    if !wrong.is_empty() {
        return Err(format!(
            "the staged plugins are not those the app ships:\n  {}",
            wrong.join("\n  ")
        ));
    }
    Ok(format!(
        "{} plugins are staged in {}",
        plugins.len(),
        staged.display()
    ))
}

/// The triple this machine builds for.
fn host_triple() -> Result<String, String> {
    let rustc = std::env::var("RUSTC").unwrap_or_else(|_| "rustc".to_string());
    let out = Command::new(rustc)
        .arg("-vV")
        .output()
        .map_err(|e| format!("rustc -vV: {e}"))?;
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .find_map(|line| line.strip_prefix("host: "))
        .map(|host| host.trim().to_string())
        .ok_or_else(|| "rustc -vV names no host".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// A folder with a `plugin.json` in it, as cargo has one for each adapter.
    fn adapter(root: &Path, id: &str) -> PathBuf {
        let folder = root.join("git/checkouts/x-abc123/deadbee/adapter-x-plugin");
        fs::create_dir_all(&folder).unwrap();
        fs::write(
            folder.join("plugin.json"),
            json!({ "id": id, "version": "1.0.0" }).to_string(),
        )
        .unwrap();
        folder
    }

    fn asks(names: &[&str]) -> Value {
        names
            .iter()
            .map(|name| json!({ "name": name, "kind": null }))
            .collect()
    }

    /// What cargo says of a shell in this workspace, of the adapter it is for, and of a library
    /// that only came along with something.
    fn told(folder: &Path, shell_asks: &[&str]) -> Value {
        let loadable = json!([{ "crate_types": ["cdylib"] }]);
        json!({
            "workspace_members": ["shell"],
            "packages": [
                { "id": "shell", "name": "adapter-x-cdylib", "targets": loadable,
                  "manifest_path": "plugins/x/Cargo.toml", "dependencies": asks(shell_asks) },
                { "id": "git", "name": "adapter-x-plugin", "targets": [],
                  "manifest_path": folder.join("Cargo.toml"), "dependencies": [] },
                { "id": "stranger", "name": "stranger", "targets": loadable,
                  "manifest_path": folder.join("Cargo.toml"),
                  "dependencies": asks(&["plugin-sdk", "adapter-x-plugin"]) },
            ],
        })
    }

    #[test]
    fn a_shell_is_shipped_with_the_adapter_from_its_own_repository() {
        let root = tempfile::tempdir().unwrap();
        let folder = adapter(root.path(), "com.example.x");
        let plugins = shipped(&told(&folder, &["plugin-sdk", "adapter-x-plugin"])).unwrap();
        let [plugin] = plugins.as_slice() else {
            panic!("one shell of ours: {plugins:?}");
        };
        assert_eq!(plugin.shell, "adapter-x-cdylib");
        assert_eq!(plugin.id, "com.example.x");
        assert_eq!(plugin.folder, folder);
    }

    #[test]
    fn a_shell_around_none_or_two_is_refused() {
        let root = tempfile::tempdir().unwrap();
        let folder = adapter(root.path(), "com.example.x");
        for asks in [&["plugin-sdk"][..], &["plugin-sdk", "a-plugin", "b-plugin"]] {
            let err = shipped(&told(&folder, asks)).unwrap_err();
            assert!(err.contains("a shell around one adapter"), "{err}");
        }
        let err = shipped(&told(&folder, &["adapter-x-plugin"])).unwrap_err();
        assert!(err.contains("connect to nothing"), "{err}");
    }

    /// One that `Cargo.toml` names and no shell is around would be missing from the app without a
    /// word.
    #[test]
    fn every_adapter_named_has_a_shell() {
        let named: BTreeSet<_> = include_str!("../../Cargo.toml")
            .lines()
            .filter_map(|line| line.split_once("-plugin = { git"))
            .map(|(adapter, _)| adapter.trim_start_matches("adapter-").to_string())
            .collect();
        let shells = concat!(env!("CARGO_MANIFEST_DIR"), "/../plugins");
        let shells: BTreeSet<_> = fs::read_dir(shells)
            .unwrap()
            .map(|it| it.unwrap().file_name().into_string().unwrap())
            .collect();
        assert_eq!(named, shells);
        assert!(!named.is_empty());
    }

    #[test]
    fn staging_leaves_what_the_app_ships_and_what_is_not_ours() {
        let root = tempfile::tempdir().unwrap();
        let (built, staged) = (root.path().join("debug"), root.path().join("bundled"));
        let plugin = Plugin {
            shell: "adapter-x-cdylib".into(),
            folder: adapter(root.path(), "com.aperio.x"),
            id: "com.aperio.x".into(),
        };
        let plugins = [plugin];
        for other in ["com.aperio.gone", "com.example.theirs"] {
            fs::create_dir_all(staged.join(other)).unwrap();
        }
        let err = check(&plugins, &staged).unwrap_err();
        assert!(err.contains("com.aperio.gone is there"), "{err}");
        assert!(err.contains("plugin.json is missing"), "{err}");
        let err = copy(&plugins[0], &built, &staged).unwrap_err();
        assert!(err.contains("is not built"), "{err}");

        fs::create_dir_all(&built).unwrap();
        let library = format!("{DLL_PREFIX}adapter_x_cdylib.{DLL_EXTENSION}");
        fs::write(built.join(library), "a library").unwrap();
        clear(&plugins, &staged).unwrap();
        copy(&plugins[0], &built, &staged).unwrap();
        check(&plugins, &staged).unwrap();
        assert!(staged.join("com.example.theirs").is_dir());
    }

    fn asked(args: &[&str]) -> Result<Asked, String> {
        let args: Vec<_> = args.iter().map(|it| it.to_string()).collect();
        Asked::read(&args, &["--release", "--target", "--dir"])
    }

    #[test]
    fn a_build_names_the_shells_and_goes_beside_the_binary() {
        let plugins = ["a-cdylib", "b-cdylib"].map(|shell| Plugin {
            shell: shell.into(),
            folder: PathBuf::new(),
            id: String::new(),
        });
        let plain = asked(&[]).unwrap();
        assert_eq!(
            build_args(&plugins, &plain).join(" "),
            "build -p a-cdylib -p b-cdylib"
        );
        assert_eq!(plain.built(Path::new("t")), Path::new("t/debug"));
        let arm = asked(&["--release", "--target", "arm"]).unwrap();
        assert_eq!(
            build_args(&plugins, &arm).join(" "),
            "build --release --target arm -p a-cdylib -p b-cdylib"
        );
        assert_eq!(arm.built(Path::new("t")), Path::new("t/arm/release"));
    }

    #[test]
    fn an_option_without_a_value_or_of_another_task_is_refused() {
        let err = |args| asked(args).err().unwrap();
        assert!(err(&["--dir"]).starts_with("--dir needs a value"));
        assert!(err(&["--out", "x"]).starts_with("unknown argument `--out`"));
    }
}
