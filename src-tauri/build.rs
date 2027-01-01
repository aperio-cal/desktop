//! Aperio's build script: wires up the Tauri command surface, the icon resources and the
//! capability files, and gathers the libraries the app is built from, with their licences.
//!
//! It stages no plugins: it runs while cargo still builds them. `cargo xtask
//! stage-plugins` does, afterwards (`xtask/src/plugins.rs`).

use std::{env, fs};

fn main() {
    tauri_build::build();

    let shells = fs::read_dir("../plugins").expect("the shells of the adapters are there");
    let shells = shells.map(|it| it.expect("a folder is read").file_name());
    let shells = shells.map(|it| format!("adapter-{}-cdylib", it.to_string_lossy()));
    let roots: Vec<String> = shells.chain(["aperio".to_owned()]).collect();
    let roots: Vec<&str> = roots.iter().map(String::as_str).collect();
    let target = env::var("TARGET").expect("cargo says what it builds for");
    let mut list = licence_list::List::default();
    list.crates("Cargo.toml", &roots, &target);
    // The core's rules in the window.
    list.crates(
        "../core/Cargo.toml",
        &["cal-core-wasm"],
        "wasm32-unknown-unknown",
    );
    list.packages("..", &[]);
    if env::var("CARGO_CFG_TARGET_OS").is_ok_and(|it| it == "windows") {
        // Comes ready-made inside a crate that does not say so.
        list.named_in("licences/windows.json");
    }
    list.write();
}
