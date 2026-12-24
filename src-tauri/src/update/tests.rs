use std::io::{BufRead, BufReader};
use std::net::{TcpListener, TcpStream};

use serde_json::json;

use super::*;

fn v(s: &str) -> Version {
    Version::parse(s).unwrap()
}

fn sha(bytes: &[u8]) -> String {
    hex(&Sha256::digest(bytes))
}

// ---- the check ----

#[test]
fn update_picks_the_newest_allowed_release() {
    let rel = vec![
        json!({"tag_name": "v0.3.1", "html_url": "a"}),
        json!({"tag_name": "v1.0.0-beta.2", "html_url": "b"}),
        json!({"tag_name": "nonsense"}),
    ];
    assert_eq!(pick_update(&v("1.0.0-beta.1"), &rel).0.status, "available");
    assert_eq!(pick_update(&v("1.0.0-beta.2"), &rel).0.status, "current");
    // A stable build is not told about betas.
    assert_eq!(pick_update(&v("0.3.1"), &rel).0.status, "current");
    let rel = vec![json!({"tag_name": "v1.0.0", "html_url": "c"})];
    let u = pick_update(&v("1.0.0-beta.9"), &rel).0;
    assert_eq!((u.status.as_str(), u.latest.as_deref(), u.url.as_deref()), ("available", Some("1.0.0"), Some("c")));
}

#[test]
fn versions_are_compared_as_numbers_and_never_go_back() {
    let rel = vec![json!({"tag_name": "v1.0.0-beta.9"}), json!({"tag_name": "v1.0.0-beta.10", "published_at": "2027-01-10T08:00:00Z"})];
    let (check, release) = pick_update(&v("1.0.0-beta.9"), &rel);
    assert_eq!((check.status.as_str(), check.latest.as_deref()), ("available", Some("1.0.0-beta.10")));
    assert_eq!(check.published_at.as_deref(), Some("2027-01-10T08:00:00Z"));
    assert_eq!(release.unwrap().0, v("1.0.0-beta.10"));

    let (check, release) = pick_update(&v("1.0.0-beta.11"), &rel);
    assert_eq!(check.status, "current");
    assert!(release.is_none());
    // A draft is nobody's update.
    assert_eq!(pick_update(&v("1.0.0"), &[json!({"tag_name": "v1.0.1", "draft": true})]).0.status, "current");
}

#[test]
fn a_release_marked_as_a_pre_release_is_not_for_a_stable_copy() {
    let rel = vec![json!({"tag_name": "v1.1.0", "prerelease": true}), json!({"tag_name": "v1.0.1", "prerelease": false})];
    assert_eq!(pick_update(&v("1.0.0"), &rel).0.latest.as_deref(), Some("1.0.1"));
    assert_eq!(pick_update(&v("1.0.0-beta.9"), &rel).0.latest.as_deref(), Some("1.1.0"));
}

#[test]
fn notes_are_the_sections_after_the_running_version() {
    let log = "# Changelog\n\nIntro.\n\n## Unreleased\n\n- soon\n\n## 1.0.0-beta.11 (not released)\n\n- eleven\n\n\
               ## 1.0.0-beta.10 (2027-01-10)\n\n### Added\n\n- ten\n\n## [1.0.0-beta.9] - 2027-01-02\n\n- nine\n\n## 1.0.0-beta.8 (2026-12-24)\n\n- eight\n";
    let notes = changelog_after(log, &v("1.0.0-beta.8"), &v("1.0.0-beta.10")).unwrap();
    assert_eq!(notes, "## 1.0.0-beta.10 (2027-01-10)\n\n### Added\n\n- ten\n\n## [1.0.0-beta.9] - 2027-01-02\n\n- nine");
    assert_eq!(changelog_after(log, &v("1.0.0-beta.10"), &v("1.0.0-beta.10")), None);
    assert_eq!(changelog_after("404: Not Found", &v("1.0.0-beta.8"), &v("1.0.0")), None);
}

#[test]
fn notes_can_be_read_from_the_changelog_of_this_project() {
    let log = include_str!("../../../CHANGELOG.md");
    let notes = changelog_after(log, &v("1.0.0-beta.6"), &v("1.0.0-beta.7")).unwrap();
    assert!(notes.starts_with("## 1.0.0-beta.7"));
    assert!(!notes.contains("## 1.0.0-beta.6") && !notes.contains("## 1.0.0-beta.8"));
}

fn release() -> Value {
    let asset = |name: &str| {
        json!({
            "name": name,
            "size": 9_506_036,
            "digest": format!("sha256:{}", sha(name.as_bytes())),
            "browser_download_url": format!("https://github.com/bugragungoz/component-inventory/releases/download/v1.0.0-beta.8/{name}"),
        })
    };
    let arch = if cfg!(target_arch = "aarch64") { "arm64" } else { "x64" };
    json!({"assets": [
        asset("component-inventory-extension-1.0.0-beta.8.zip"),
        asset(&format!("Component.Inventory_1.0.0-beta.8_{arch}-setup.exe")),
        asset(&format!("Component.Inventory_1.0.0-beta.8_{arch}_en-US.msi")),
        asset(&format!("Component.Inventory_1.0.0-beta.8_{arch}_tr-TR.msi")),
        asset("SHA256SUMS.txt"),
    ]})
}

fn choose(release: &Value, install: Install) -> Option<Offer> {
    choose_file(release, "Component Inventory", &v("1.0.0-beta.8"), install)
}

#[test]
fn the_installer_fits_the_running_copy() {
    let name = |install| choose(&release(), install).unwrap().name;
    assert!(name(Install::Nsis).ends_with("-setup.exe"));
    assert!(name(Install::Msi("en-US")).ends_with("_en-US.msi"));
    assert!(name(Install::Msi(msi_language("Component.Inventory_1.0.0-beta.7_x64_tr-TR.msi"))).ends_with("_tr-TR.msi"));
    assert!(name(Install::Msi(msi_language("setup (1).msi"))).ends_with("_en-US.msi"));
    let offer = choose(&release(), Install::Nsis).unwrap();
    assert_eq!((offer.size, offer.sha256), (9_506_036, sha(offer.name.as_bytes())));
}

#[test]
fn a_file_that_cannot_be_checked_is_not_offered() {
    let with = |key: &str, value: Value| {
        let mut r = release();
        for asset in r["assets"].as_array_mut().unwrap() {
            asset[key] = value.clone();
        }
        choose(&r, Install::Nsis)
    };
    assert_eq!(with("digest", Value::Null), None);
    assert_eq!(with("digest", json!("md5:900150983cd24fb0d6963f7d28e17f72")), None);
    assert_eq!(with("digest", json!("sha256:abc")), None);
    assert_eq!(with("size", json!(0)), None);
    assert_eq!(with("size", json!(MAX_INSTALLER_BYTES + 1)), None);
    assert_eq!(with("browser_download_url", json!("https://example.com/setup.exe")), None);
    assert_eq!(choose(&json!({}), Install::Nsis), None);
    // The files of another version are not taken for this one.
    assert_eq!(choose_file(&release(), "Component Inventory", &v("1.0.0-beta.9"), Install::Nsis), None);
}

#[test]
fn a_copy_without_a_file_is_told_which_reason_applies() {
    let offered = |release: &Value, install| {
        let mut check = UpdateCheck::default();
        let offer = offer_file(&mut check, release, "Component Inventory", &v("1.0.0-beta.8"), install);
        assert_eq!(offer.is_some(), check.file.is_some());
        (check.file.is_some(), check.no_file)
    };
    assert_eq!(offered(&release(), Some(Install::Nsis)), (true, None));
    assert_eq!(offered(&release(), None), (false, Some("not_installed")));
    // Installed, but the release has nothing for it: not a word about how the copy came here.
    assert_eq!(offered(&json!({"assets": []}), Some(Install::Nsis)), (false, Some("no_installer")));
}

#[test]
fn only_addresses_of_this_project_and_of_github_are_used() {
    let own = |s: &str| is_own_file(&Url::parse(s).unwrap());
    let base = "github.com/bugragungoz/component-inventory/releases/download";
    assert!(own(&format!("https://{base}/v1.0.0/a.exe")));
    for bad in [
        format!("http://{base}/v1.0.0/a.exe"),
        format!("https://{base}/../../../../other/repo/releases/download/v1/a.exe"),
        format!("https://{base}/%2e%2e/%2e%2e/a.exe"),
        format!("https://user@{base}/v1.0.0/a.exe"),
        "https://github.com:8443/bugragungoz/component-inventory/releases/download/v1/a.exe".into(),
        "https://github.com/someone/component-inventory/releases/download/v1/a.exe".into(),
        "https://github.com.example.com/bugragungoz/component-inventory/releases/download/v1/a.exe".into(),
    ] {
        assert!(!own(&bad), "{bad}");
    }
    let github = |s: &str| is_github(&Url::parse(s).unwrap());
    assert!(github("https://release-assets.githubusercontent.com/x?sig=1"));
    assert!(github("https://github.com/x"));
    assert!(!github("http://release-assets.githubusercontent.com/x"));
    assert!(!github("https://evilgithubusercontent.com/x"));
    assert!(!github("https://githubusercontent.com.example.com/x"));
}

/// The real question to GitHub, as an old version asks it. Downloads no installer.
#[test]
#[ignore = "needs the internet"]
fn github_answers_an_old_version() {
    for install in [Install::Nsis, Install::Msi("en-US"), Install::Msi("tr-TR")] {
        let (check, offer) = ask_github(&v("1.0.0-beta.6"), "Component Inventory", Some(install)).unwrap();
        println!("{} {:?} {:?} {:?}", check.status, check.latest, check.published_at, check.file);
        assert!(check.notes.unwrap().contains("## 1.0.0-beta.7"));
        assert!(offer.is_some());
    }
}

// ---- the download ----

/// Answers every request with `answer(path, connection)` until the test ends. Returns the address.
fn serve(answer: impl Fn(&str, &mut TcpStream) + Send + Sync + 'static) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let answer = Arc::new(answer);
    std::thread::spawn(move || {
        for mut stream in listener.incoming().flatten() {
            let answer = Arc::clone(&answer);
            std::thread::spawn(move || {
                let mut lines = BufReader::new(stream.try_clone().unwrap()).lines().map_while(Result::ok);
                let first = lines.next().unwrap_or_default();
                lines.take_while(|l| !l.is_empty()).for_each(drop);
                answer(first.split(' ').nth(1).unwrap_or_default(), &mut stream);
            });
        }
    });
    base
}

fn send(stream: &mut TcpStream, status: &str, headers: &str, body: &[u8]) {
    let _ = write!(stream, "HTTP/1.1 {status}\r\nConnection: close\r\n{headers}Content-Length: {}\r\n\r\n", body.len());
    let _ = stream.write_all(body);
}

/// Our server is at home on 127.0.0.1; the same machine under the name "localhost" is a foreign host.
const LOCAL: Allowed = Allowed { file: |u| u.host_str() == Some("127.0.0.1"), redirect: |u| u.host_str() == Some("127.0.0.1") };

fn offer(base: &str, promised: &[u8]) -> Offer {
    Offer {
        version: "1.0.0-beta.9".into(),
        install: Install::Nsis,
        name: "setup.exe".into(),
        size: promised.len() as u64,
        sha256: sha(promised),
        url: format!("{base}/setup.exe"),
    }
}

fn get(offer: &Offer, dir: &Path, cancel: &AtomicBool, progress: impl FnMut(Progress) + Send) -> Result<PathBuf, ApiError> {
    tauri::async_runtime::block_on(fetch(offer, dir, LOCAL, cancel, progress))
}

/// Downloads what the server sends and expects a refusal that leaves the folder empty.
fn refused(offer: &Offer) -> ApiError {
    let dir = tempfile::tempdir().unwrap();
    let error = get(offer, dir.path(), &AtomicBool::new(false), |_| {}).unwrap_err();
    assert_eq!(files_in(dir.path()), Vec::<PathBuf>::new());
    error
}

fn installer_bytes() -> Vec<u8> {
    (0..3_000_000u32).map(|i| (i % 251) as u8).collect()
}

#[test]
fn a_good_file_is_downloaded_and_old_ones_go() {
    let bytes = installer_bytes();
    let sent = bytes.clone();
    let base = serve(move |path, stream| match path {
        "/setup.exe" => send(stream, "302 Found", "Location: /storage\r\n", b""),
        _ => send(stream, "200 OK", "", &sent),
    });
    let dir = tempfile::tempdir().unwrap();
    let updates = dir.path().join("updates");
    std::fs::create_dir(&updates).unwrap();
    std::fs::write(updates.join("older-setup.exe"), "old").unwrap();
    std::fs::write(updates.join("older.msi.part"), "old").unwrap();

    let mut steps = Vec::new();
    let path = get(&offer(&base, &bytes), &updates, &AtomicBool::new(false), |p| steps.push(p)).unwrap();
    assert_eq!(files_in(&updates), vec![path.clone()]);
    assert_eq!(path.file_name().unwrap(), "setup.exe");
    assert_eq!(std::fs::read(path).unwrap(), bytes);
    let total = bytes.len() as u64;
    assert_eq!(steps.first(), Some(&Progress { done: 0, total }));
    assert_eq!(steps.last(), Some(&Progress { done: total, total }));
}

#[test]
fn github_is_told_the_name_of_the_app_only() {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let asked = std::thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        let lines = BufReader::new(stream.try_clone().unwrap()).lines().map_while(Result::ok);
        let head: Vec<String> = lines.take_while(|l| !l.is_empty()).collect();
        send(&mut stream, "200 OK", "", b"abc");
        head
    });
    let dir = tempfile::tempdir().unwrap();
    get(&offer(&base, b"abc"), dir.path(), &AtomicBool::new(false), |_| {}).unwrap();
    let head = asked.join().unwrap();
    let agent = head.iter().find_map(|l| l.to_ascii_lowercase().strip_prefix("user-agent:").map(|v| v.trim().to_string()));
    assert_eq!(agent.as_deref(), Some("componentinventory"));
}

#[test]
fn progress_is_told_a_few_times_a_second() {
    let bytes = vec![7u8; 100];
    let sent = bytes.clone();
    let base = serve(move |_, stream| {
        let _ = write!(stream, "HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n", sent.len());
        for byte in &sent {
            let _ = stream.write_all(&[*byte]);
            std::thread::sleep(Duration::from_millis(10));
        }
    });
    let dir = tempfile::tempdir().unwrap();
    let start = Instant::now();
    let mut steps = 0;
    get(&offer(&base, &bytes), dir.path(), &AtomicBool::new(false), |_| steps += 1).unwrap();
    // The first and the last one, and at most one for every 200 ms between them.
    let most = 2 + start.elapsed().as_millis() / PROGRESS_EVERY.as_millis();
    assert!(steps > 2 && steps as u128 <= most, "{steps} steps, at most {most}");
}

#[test]
fn a_file_that_is_not_the_promised_one_is_refused() {
    let bytes = installer_bytes();
    let mut corrupt = bytes.clone();
    corrupt[1_500_000] ^= 1;
    let (short, long) = (bytes[..2_000_000].to_vec(), [&bytes[..], b"more"].concat());
    let cut = bytes.clone();
    let base = serve(move |path, stream| match path {
        "/corrupt" => send(stream, "200 OK", "", &corrupt),
        "/short" => send(stream, "200 OK", "", &short),
        "/long" => send(stream, "200 OK", "", &long),
        // The connection ends before the announced size is reached.
        _ => {
            let _ = write!(stream, "HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n", cut.len());
            let _ = stream.write_all(&cut[..1000]);
        }
    });
    let code = |path: &str| refused(&Offer { url: format!("{base}{path}"), ..offer(&base, &bytes) }).code;
    assert_eq!(code("/corrupt"), "checksum");
    assert_eq!(code("/short"), "checksum");
    assert_eq!(code("/long"), "checksum");
    assert_eq!(code("/cut"), "network");
}

#[test]
fn a_wrong_digest_is_refused() {
    let bytes = installer_bytes();
    let sent = bytes.clone();
    let base = serve(move |_, stream| send(stream, "200 OK", "", &sent));
    assert_eq!(refused(&Offer { sha256: sha(b"something else"), ..offer(&base, &bytes) }).code, "checksum");
}

#[test]
fn a_redirect_to_a_foreign_host_is_not_followed() {
    let asked = Arc::new(AtomicBool::new(false));
    let seen = Arc::clone(&asked);
    let foreign = serve(move |_, stream| {
        seen.store(true, Ordering::SeqCst);
        send(stream, "200 OK", "", b"abc");
    });
    let location = format!("Location: {}/setup.exe\r\n", foreign.replace("127.0.0.1", "localhost"));
    let base = serve(move |_, stream| send(stream, "302 Found", &location, b""));
    assert_eq!(refused(&offer(&base, b"abc")).code, "network");
    assert!(!asked.load(Ordering::SeqCst));

    let base = serve(|_, stream| send(stream, "302 Found", "Location: /again\r\n", b""));
    assert_eq!(refused(&offer(&base, b"abc")).code, "network");
}

#[test]
fn a_missing_file_and_a_dead_server_are_told_apart() {
    let base = serve(|_, stream| send(stream, "404 Not Found", "", b"Not Found"));
    assert_eq!(refused(&offer(&base, b"abc")).code, "not_found");
    let base = serve(|_, stream| send(stream, "503 Service Unavailable", "", b""));
    assert_eq!(refused(&offer(&base, b"abc")).code, "network");
    let closed = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap();
    assert_eq!(refused(&offer(&format!("http://{closed}"), b"abc")).code, "network");
}

#[test]
fn an_address_of_somebody_else_is_never_asked() {
    let dir = tempfile::tempdir().unwrap();
    let offer = Offer { url: "https://example.com/setup.exe".into(), ..offer("", b"abc") };
    let cancel = AtomicBool::new(false);
    let work = fetch(&offer, dir.path(), GITHUB, &cancel, |_| {});
    assert_eq!(tauri::async_runtime::block_on(work).unwrap_err().code, "network");
}

#[test]
fn a_download_stops_at_once_even_when_the_connection_stands_still() {
    let bytes = installer_bytes();
    let sent = bytes.clone();
    let base = serve(move |_, stream| {
        let _ = write!(stream, "HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n", sent.len());
        let _ = stream.write_all(&sent[..1000]);
        std::thread::sleep(Duration::from_secs(20));
    });
    let dir = tempfile::tempdir().unwrap();
    let cancel = Arc::new(AtomicBool::new(false));
    let later = Arc::clone(&cancel);
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(500));
        later.store(true, Ordering::SeqCst);
    });
    let start = Instant::now();
    let error = get(&offer(&base, &bytes), dir.path(), &cancel, |_| {}).unwrap_err();
    assert_eq!(error.code, "cancelled");
    assert!(start.elapsed() < Duration::from_secs(5));
    assert_eq!(files_in(dir.path()), Vec::<PathBuf>::new());
}

#[test]
fn a_cancel_at_the_very_end_still_counts() {
    let bytes = installer_bytes();
    let sent = bytes.clone();
    let base = serve(move |_, stream| send(stream, "200 OK", "", &sent));
    let dir = tempfile::tempdir().unwrap();
    let cancel = AtomicBool::new(false);
    let at_the_end = |p: Progress| cancel.store(p.done == p.total, Ordering::SeqCst);
    let error = get(&offer(&base, &bytes), dir.path(), &cancel, at_the_end).unwrap_err();
    assert_eq!(error.code, "cancelled");
    assert_eq!(files_in(dir.path()), Vec::<PathBuf>::new());
}

#[test]
fn a_cancelled_download_is_not_kept() {
    let dir = tempfile::tempdir().unwrap();
    let state = UpdateState::default();
    let ready = Ready { offer: offer("", b"abc"), path: dir.path().join("setup.exe") };
    std::fs::write(&ready.path, "abc").unwrap();
    assert_eq!(state.keep(ready.clone(), &AtomicBool::new(true)).unwrap_err().code, "cancelled");
    assert!(state.lock().ready.is_none() && !ready.path.exists());
    state.keep(ready, &AtomicBool::new(false)).unwrap();
    assert!(state.lock().ready.is_some());
}

#[test]
fn a_folder_that_cannot_be_written_is_a_disk_error() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("updates");
    std::fs::write(&file, "a file, not a folder").unwrap();
    let error = get(&offer("http://127.0.0.1:9", b"abc"), &file, &AtomicBool::new(false), |_| {}).unwrap_err();
    assert_eq!(error.code, "disk");
}

// ---- the installation ----

fn job(msi: bool, installer: &Path) -> Job {
    Job { msi, installer: installer.into(), sha256: String::new(), version: "1.0.0-beta.9".into(), app_exe: "app.exe".into() }
}

#[test]
fn installers_get_the_arguments_of_the_tauri_updater() {
    let (program, args) = installer_command(&job(false, Path::new("a b/setup.exe")));
    assert_eq!((program, args), ("a b/setup.exe".into(), vec!["/P".into(), "/UPDATE".into(), "/R".into()]));
    let (program, args) = installer_command(&job(true, Path::new("a b/x.msi")));
    assert!(program.ends_with("msiexec.exe") && program.components().count() > 1);
    assert_eq!(args, ["/i", "a b/x.msi", "/passive", "/promptrestart", "AUTOLAUNCHAPP=True"]);
}

#[test]
fn exit_codes_say_whether_it_was_installed() {
    let code = |msi, code| installer_result(msi, code).err().map(|e| e.code);
    assert_eq!(code(false, Some(0)), None);
    assert_eq!(code(true, Some(3010)), None);
    assert_eq!(code(false, Some(1)).as_deref(), Some("cancelled"));
    assert_eq!(code(true, Some(1602)).as_deref(), Some("cancelled"));
    assert_eq!(code(false, Some(1602)).as_deref(), Some("failed"));
    assert_eq!(code(true, Some(1603)).as_deref(), Some("failed"));
    assert_eq!(code(true, None).as_deref(), Some("failed"));
}

#[test]
fn the_helper_reads_what_it_is_told() {
    let args = |list: &[&str]| Job::from_args(list.iter().map(OsString::from).collect::<Vec<_>>().into_iter());
    let read = args(&["msi", "a b/x.msi", "", "1.0.0-beta.9", "app.exe"]);
    assert_eq!(read, Some(job(true, Path::new("a b/x.msi"))));
    assert_eq!(args(&["zip", "x.zip", "", "1.0.0", "app.exe"]), None);
    assert_eq!(args(&["msi", "x.msi", ""]), None);
}

#[test]
fn a_swapped_installer_is_not_run() {
    let dir = tempfile::tempdir().unwrap();
    let installer = dir.path().join("setup.exe");
    std::fs::write(&installer, "swapped").unwrap();
    // Would be "not_started" if it had been tried: it is no program.
    let error = run_installer(&Job { sha256: sha(b"checked"), ..job(false, &installer) }).unwrap_err();
    assert_eq!(error.code, "checksum");
    assert_eq!(run_installer(&Job { sha256: sha(b"swapped"), ..job(false, &installer) }).unwrap_err().code, "not_started");
}

#[test]
fn an_installer_that_cannot_be_opened_is_not_blamed_on_the_disk() {
    let dir = tempfile::tempdir().unwrap();
    assert_eq!(run_installer(&job(false, &dir.path().join("setup.exe"))).unwrap_err().code, "not_started");
    let full = std::io::Error::from(std::io::ErrorKind::StorageFull);
    assert_eq!(not_started(full).code, "disk");
}

#[test]
fn a_downloaded_file_is_kept_for_the_next_try_while_it_is_the_checked_one() {
    let dir = tempfile::tempdir().unwrap();
    let ready = Ready { offer: offer("", b"abc"), path: dir.path().join("setup.exe") };
    let mut inner = Inner { ready: Some(ready.clone()), ..Default::default() };
    std::fs::write(&ready.path, "abc").unwrap();
    assert!(inner.checked().is_ok());

    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        let scanner = std::fs::OpenOptions::new().read(true).share_mode(0).open(&ready.path).unwrap();
        assert_eq!(inner.checked().unwrap_err().code, "not_started");
        drop(scanner);
        assert!(inner.checked().is_ok());
    }

    std::fs::write(&ready.path, "swapped").unwrap();
    assert_eq!(inner.checked().unwrap_err().code, "checksum");
    assert!(inner.ready.is_none());

    inner.ready = Some(ready.clone());
    std::fs::remove_file(&ready.path).unwrap();
    assert_eq!(inner.checked().unwrap_err().code, "not_found");
    assert!(inner.ready.is_none());
}

/// The copy of the test program does not know the flag of the helper and ends at once, like a helper that
/// a virus scanner stops. The app must not close for it.
#[test]
fn a_helper_that_does_not_wait_is_an_error() {
    let dir = tempfile::tempdir().unwrap();
    let ready = Ready { offer: offer("", b"abc"), path: dir.path().join("setup.exe") };
    assert_eq!(start_helper(&ready).map_err(not_started).unwrap_err().code, "not_started");
}

#[test]
fn a_helper_that_ended_is_forgotten() {
    let mut child = Command::new(std::env::current_exe().unwrap()).arg("--list").stdout(Stdio::null()).spawn().unwrap();
    child.wait().unwrap();
    let mut inner = Inner { helper: Some(child), ..Default::default() };
    assert!(!inner.helper_waits());
}

#[test]
fn a_failure_is_not_told_once_that_version_runs() {
    let dir = tempfile::tempdir().unwrap();
    let failure = UpdateFailure { version: "1.0.0-beta.9".into(), code: "failed".into(), detail: String::new() };
    std::fs::write(dir.path().join(FAILURE_FILE), serde_json::to_vec(&failure).unwrap()).unwrap();
    assert_eq!(read_failure(dir.path(), &v("1.0.0-beta.8")), Some(failure));
    assert_eq!(read_failure(dir.path(), &v("1.0.0-beta.9")), None);
}

#[cfg(windows)]
#[test]
fn a_checked_file_cannot_be_changed_while_it_is_open() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("setup.exe");
    std::fs::write(&path, "checked").unwrap();
    let open = open_locked(&path).unwrap();
    assert!(std::fs::write(&path, "swapped").is_err());
    assert!(std::fs::remove_file(&path).is_err());
    assert!(std::fs::rename(&path, dir.path().join("other.exe")).is_err());
    drop(open);
    std::fs::remove_file(&path).unwrap();
}

#[cfg(windows)]
#[test]
fn a_build_folder_is_not_an_installation() {
    let dir = tempfile::tempdir().unwrap();
    assert_eq!(installed_as("Component Inventory", "Bugra Gungoz"), None);
    // An uninstall.exe alone proves nothing: the registry has to name the folder.
    std::fs::write(dir.path().join("uninstall.exe"), "").unwrap();
    assert_eq!(installed_in(dir.path(), "Component Inventory", "Bugra Gungoz"), None);
}

/// Prints how the copy in COMPONENT_INVENTORY_DIR was installed. Reads the registry only.
#[cfg(windows)]
#[test]
#[ignore = "needs an installed copy"]
fn an_installed_copy_is_recognized() {
    let dir = std::env::var("COMPONENT_INVENTORY_DIR").unwrap();
    let install = installed_in(Path::new(&dir), "Component Inventory", "Bugra Gungoz");
    println!("{install:?}");
    assert!(install.is_some());
}
