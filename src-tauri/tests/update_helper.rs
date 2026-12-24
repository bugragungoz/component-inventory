//! The helper that finishes an update, as the app starts it: this exe under another name, with its
//! standard input open for as long as the app lives. Programs of Windows play the installer and the app;
//! no installer runs and the app itself never starts.
#![cfg(windows)]

use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::Duration;

use sha2::{Digest, Sha256};

fn system(name: &str) -> PathBuf {
    PathBuf::from(std::env::var_os("SystemRoot").unwrap()).join("System32").join(name)
}

/// Starts the helper in `dir` with a copy of `installer` as the update.
fn start(dir: &Path, installer: &Path) -> Child {
    let helper = dir.join("component-inventory-updater.exe");
    std::fs::copy(env!("CARGO_BIN_EXE_component-inventory"), &helper).unwrap();
    let setup = dir.join("the setup.exe");
    std::fs::copy(installer, &setup).unwrap();
    let digest: String = Sha256::digest(std::fs::read(&setup).unwrap()).iter().map(|b| format!("{b:02x}")).collect();
    let mut child = Command::new(helper)
        .args(["--finish-update", "nsis"])
        .arg(&setup)
        .args([&digest, "1.0.0-beta.99"])
        .arg(system("hostname.exe"))
        .current_dir(dir)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .unwrap();
    // The app closes only after it has read this.
    let mut word = [0; 7];
    child.stdout.take().unwrap().read_exact(&mut word).unwrap();
    assert_eq!(&word, b"waiting");
    child
}

#[test]
fn it_waits_for_the_app_and_leaves_the_reason_of_a_failure() {
    let dir = tempfile::tempdir().unwrap();
    // where.exe does not know the arguments and ends with a code of its own.
    let mut helper = start(dir.path(), &system("where.exe"));
    std::thread::sleep(Duration::from_millis(1500));
    assert!(helper.try_wait().unwrap().is_none(), "it did not wait for the app");
    let failure = dir.path().join("failure.json");
    assert!(!failure.exists());

    drop(helper.stdin.take());
    assert!(helper.wait().unwrap().success());
    let failure: serde_json::Value = serde_json::from_slice(&std::fs::read(failure).unwrap()).unwrap();
    assert_eq!((&failure["version"], &failure["code"]), (&"1.0.0-beta.99".into(), &"failed".into()));
}

#[test]
fn it_leaves_nothing_after_a_success() {
    let dir = tempfile::tempdir().unwrap();
    // cmd.exe has nothing to read and nothing to do, and ends with 0.
    let mut helper = start(dir.path(), &system("cmd.exe"));
    drop(helper.stdin.take());
    assert!(helper.wait().unwrap().success());
    assert!(!dir.path().join("failure.json").exists());
}
