//! The exports the app looks for in a library it loads, around the adapter from its own
//! repository.

plugin_sdk::declare_cdylib_exports! {
    plugin_crate: adapter_dropbox_plugin,
    interactive_auth: yes,
}
