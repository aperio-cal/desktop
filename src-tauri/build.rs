//! Aperio's build script.
//!
//! One responsibility: the [`tauri_build::build`] hook that wires up the Tauri
//! command surface, icon resources and the capability files.
//!
//! It stages no plugins: it runs while cargo still builds them. `cargo xtask
//! stage-plugins` does, afterwards (`xtask/src/plugins.rs`).

fn main() {
    tauri_build::build();
}
