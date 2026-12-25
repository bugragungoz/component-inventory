//! Updating from inside the app: ask GitHub for a newer version, download its installer, check it,
//! close the app, run it.
//!
//! Only the question runs by itself (at the start, when the setting allows it); the download and the
//! installation follow a click. The installers of this project end a running app without asking (the NSIS
//! template of Tauri kills the process by its name), so an installer must not start before the app has
//! closed and `Core::finish` has written the last backup and the Drive copy. A copy of this exe, the
//! helper, waits for that (`run_helper`), runs the installer, and opens the old version again when the
//! installation failed or was cancelled.

use std::ffi::OsString;
use std::fs::File;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use inventory_core::{settings, ApiError};
use reqwest::Url;
use semver::Version;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::AppState;

const RELEASES_API: &str = "https://api.github.com/repos/bugragungoz/component-inventory/releases?per_page=20";
const RAW_FILES: &str = "https://raw.githubusercontent.com/bugragungoz/component-inventory";
/// The path of every file of a release, on github.com.
const ASSET_PATH: &str = "/bugragungoz/component-inventory/releases/download/";
/// All that GitHub is told about the app: no version, nothing about the computer.
const USER_AGENT: &str = "ComponentInventory";
const PROGRESS_EVENT: &str = "update-progress";
const PROGRESS_EVERY: Duration = Duration::from_millis(200);
/// The installers have 10 to 15 MB. A release that names far more is not ours to download.
const MAX_INSTALLER_BYTES: u64 = 200 * 1024 * 1024;
const MAX_CHANGELOG_BYTES: u64 = 1024 * 1024;
const MAX_REDIRECTS: usize = 5;
/// First argument of the helper. A deep link cannot stand in its place: it starts with its scheme.
const HELPER_FLAG: &str = "--finish-update";
/// Not the name of the app: the NSIS installer kills every process that has it.
const HELPER_EXE: &str = "component-inventory-updater.exe";
/// What the helper writes to its standard output once it waits for the app to close.
const HELPER_WAITS: &[u8] = b"waiting";
const FAILURE_FILE: &str = "failure.json";

fn network(e: impl std::fmt::Display) -> ApiError {
    ApiError::new("network", e.to_string())
}

fn disk(e: impl std::fmt::Display) -> ApiError {
    ApiError::new("disk", e.to_string())
}

/// The installation could not begin, for example because a virus scanner holds a file. A full disk is still "disk".
fn not_started(e: std::io::Error) -> ApiError {
    if e.kind() == std::io::ErrorKind::StorageFull {
        return disk(e);
    }
    ApiError::new("not_started", e.to_string())
}

/// How the running copy was installed; decides which installer fits.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(not(windows), allow(dead_code))]
enum Install {
    Nsis,
    /// With the language of the package.
    Msi(&'static str),
}

impl Install {
    fn as_arg(self) -> &'static str {
        match self {
            Install::Nsis => "nsis",
            Install::Msi(_) => "msi",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct UpdateFile {
    pub name: String,
    pub size: u64,
}

#[derive(Debug, Default, Serialize)]
pub struct UpdateCheck {
    /// "skipped" (version unknown or check off), "current", "available", "error"
    pub status: String,
    pub current: Option<String>,
    pub latest: Option<String>,
    /// The page of the release.
    pub url: Option<String>,
    pub published_at: Option<String>,
    /// Markdown: what the changelog says about every version after the running one.
    pub notes: Option<String>,
    /// The installer for this copy. `None`: only the page of the release can be offered.
    pub file: Option<UpdateFile>,
    /// Why a newer version comes without `file`: "not_installed" (no installer set this copy up) or
    /// "no_installer" (the release has none that fits this copy and can be checked).
    pub no_file: Option<&'static str>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct DownloadedUpdate {
    pub version: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
struct Progress {
    done: u64,
    total: u64,
}

/// Why the last installation did not happen, for the old version that opened again.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct UpdateFailure {
    pub version: String,
    /// "cancelled", "checksum", "disk", "not_started" or "failed"
    pub code: String,
    pub detail: String,
}

/// An installer that the last check found.
#[derive(Debug, Clone, PartialEq)]
struct Offer {
    version: String,
    install: Install,
    name: String,
    size: u64,
    /// Lower case hex.
    sha256: String,
    url: String,
}

/// An installer that this run of the app downloaded and checked.
#[derive(Debug, Clone)]
struct Ready {
    offer: Offer,
    path: PathBuf,
}

#[derive(Default)]
struct Inner {
    offer: Option<Offer>,
    /// Set while a download runs; `true` in it stops the download.
    download: Option<Arc<AtomicBool>>,
    ready: Option<Ready>,
    /// The helper that waits for this process to end. It notices by its standard input, which closes with
    /// the process, so this must live as long as the app.
    helper: Option<Child>,
    failure: Option<UpdateFailure>,
}

#[derive(Default)]
pub struct UpdateState(Mutex<Inner>);

impl UpdateState {
    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Keeps a finished download, unless it was cancelled after the last look at `cancel`.
    fn keep(&self, ready: Ready, cancel: &AtomicBool) -> Result<(), ApiError> {
        let mut inner = self.lock();
        cancelled(cancel).inspect_err(|_| remove_files(std::slice::from_ref(&ready.path)))?;
        inner.ready = Some(ready);
        Ok(())
    }
}

impl Inner {
    /// Whether a helper waits for the app to close. One that has ended (a virus scanner can stop it) is
    /// forgotten: closing the app for it would install nothing and open nothing.
    fn helper_waits(&mut self) -> bool {
        if self.helper.as_mut().is_some_and(|h| !matches!(h.try_wait(), Ok(None))) {
            self.helper = None;
        }
        self.helper.is_some()
    }

    /// The downloaded installer, checked once more. It is kept when it only cannot be opened now, so that the
    /// next try needs no second download; one that is gone or was changed is forgotten.
    fn checked(&mut self) -> Result<Ready, ApiError> {
        let gone = |detail: &str| ApiError::new("not_found", detail);
        let ready = self.ready.clone().ok_or_else(|| gone("no update was downloaded"))?;
        match File::open(&ready.path).and_then(|mut f| hash_file(&mut f)) {
            Ok(sha256) if sha256 == ready.offer.sha256 => Ok(ready),
            Ok(_) => {
                self.ready = None;
                Err(ApiError::new("checksum", "the file changed after it was downloaded"))
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                self.ready = None;
                Err(gone("the downloaded file is gone"))
            }
            Err(e) => Err(not_started(e)),
        }
    }
}

fn updates_dir(app: &AppHandle) -> Result<PathBuf, ApiError> {
    Ok(app.path().app_local_data_dir().map_err(disk)?.join("updates"))
}

// ---- the check ----

/// Compares the running version with GitHub Releases. Never runs when the version cannot be read
/// (B6); pre-releases, by their number or by GitHub's mark, count only while the running version is one.
#[tauri::command]
pub async fn check_update(app: AppHandle, state: State<'_, AppState>, manual: Option<bool>) -> Result<UpdateCheck, ApiError> {
    let core = state.core()?;
    tauri::async_runtime::spawn_blocking(move || {
        let wanted = manual.unwrap_or(false) || core.read(settings::get)?.update_check;
        let Ok(current) = Version::parse(&app.package_info().version.to_string()) else {
            return Ok(UpdateCheck { status: "skipped".into(), ..Default::default() });
        };
        if !wanted {
            return Ok(UpdateCheck { status: "skipped".into(), current: Some(current.to_string()), ..Default::default() });
        }
        let config = app.config();
        let product = config.product_name.as_deref().unwrap_or_default();
        let install = installed_as(product, config.bundle.publisher.as_deref().unwrap_or_default());
        match ask_github(&current, product, install) {
            Ok((check, offer)) => {
                app.state::<UpdateState>().lock().offer = offer;
                Ok(check)
            }
            Err(e) => Ok(UpdateCheck {
                status: "error".into(),
                current: Some(current.to_string()),
                error: Some(e.to_string()),
                ..Default::default()
            }),
        }
    })
    .await
    .map_err(|e| ApiError::new("internal", e.to_string()))?
}

fn ask_github(current: &Version, product: &str, install: Option<Install>) -> reqwest::Result<(UpdateCheck, Option<Offer>)> {
    let client = reqwest::blocking::Client::builder().user_agent(USER_AGENT).timeout(Duration::from_secs(15)).https_only(true).build()?;
    let releases: Vec<Value> =
        client.get(RELEASES_API).header("Accept", "application/vnd.github+json").send()?.error_for_status()?.json()?;
    let (mut check, release) = pick_update(current, &releases);
    let Some((version, release)) = release else { return Ok((check, None)) };

    let changelog = tag_of(release).and_then(|tag| read_changelog(&client, tag));
    check.notes = changelog.and_then(|text| changelog_after(&text, current, &version)).or_else(|| text_of(release, "body"));

    let offer = offer_file(&mut check, release, product, &version, install);
    Ok((check, offer))
}

/// Puts the installer for this copy into the answer, or the reason why there is none.
fn offer_file(check: &mut UpdateCheck, release: &Value, product: &str, version: &Version, install: Option<Install>) -> Option<Offer> {
    let Some(install) = install else {
        check.no_file = Some("not_installed");
        return None;
    };
    let offer = choose_file(release, product, version, install);
    match &offer {
        Some(o) => check.file = Some(UpdateFile { name: o.name.clone(), size: o.size }),
        None => check.no_file = Some("no_installer"),
    }
    offer
}

fn read_changelog(client: &reqwest::blocking::Client, tag: &str) -> Option<String> {
    let response = client.get(format!("{RAW_FILES}/{tag}/CHANGELOG.md")).send().ok()?.error_for_status().ok()?;
    let mut bytes = Vec::new();
    response.take(MAX_CHANGELOG_BYTES).read_to_end(&mut bytes).ok()?;
    Some(String::from_utf8_lossy(&bytes).into_owned())
}

fn tag_of(release: &Value) -> Option<&str> {
    release.get("tag_name")?.as_str()
}

fn text_of(release: &Value, key: &str) -> Option<String> {
    release.get(key).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()).map(String::from)
}

/// The answer without notes and file, and the release it is about when that one is newer.
fn pick_update<'a>(current: &Version, releases: &'a [Value]) -> (UpdateCheck, Option<(Version, &'a Value)>) {
    let allow_pre = !current.pre.is_empty();
    let is_set = |r: &Value, key: &str| r.get(key).and_then(Value::as_bool).unwrap_or(false);
    let best = releases
        .iter()
        .filter(|r| !is_set(r, "draft") && (allow_pre || !is_set(r, "prerelease")))
        .filter_map(|r| Some((Version::parse(tag_of(r)?.trim_start_matches('v')).ok()?, r)))
        .filter(|(v, _)| allow_pre || v.pre.is_empty())
        .max_by(|a, b| a.0.cmp(&b.0));
    let mut check = UpdateCheck {
        status: "current".into(),
        current: Some(current.to_string()),
        latest: best.as_ref().map(|(v, _)| v.to_string()),
        ..Default::default()
    };
    let newer = best.filter(|(v, _)| v > current);
    if let Some((_, release)) = &newer {
        check.status = "available".into();
        check.url = Some(text_of(release, "html_url").unwrap_or_default());
        check.published_at = text_of(release, "published_at");
    }
    (check, newer)
}

/// The sections of the changelog after `current`, up to `latest`, as they stand there. The headings are
/// `## 1.2.3 (date)`; `## [1.2.3] - date` is read too.
fn changelog_after(changelog: &str, current: &Version, latest: &Version) -> Option<String> {
    let mut notes = String::new();
    let mut wanted = false;
    for line in changelog.lines() {
        if let Some(heading) = line.strip_prefix("## ") {
            let first = heading.split_whitespace().next().unwrap_or_default();
            let version = Version::parse(first.trim_matches(['[', ']']).trim_start_matches('v'));
            wanted = version.is_ok_and(|v| v > *current && v <= *latest);
        }
        if wanted {
            notes.push_str(line);
            notes.push('\n');
        }
    }
    let notes = notes.trim();
    (!notes.is_empty()).then(|| notes.to_string())
}

/// The name that Tauri gives the installer, with the dots that GitHub puts in the place of spaces.
fn installer_name(product: &str, version: &Version, install: Install) -> String {
    let arch = match std::env::consts::ARCH {
        "x86_64" => "x64",
        "aarch64" => "arm64",
        other => other,
    };
    let name = match install {
        Install::Nsis => format!("{product}_{version}_{arch}-setup.exe"),
        Install::Msi(language) => format!("{product}_{version}_{arch}_{language}.msi"),
    };
    name.replace(' ', ".")
}

/// The installer for this copy among the files of a release. One without a checksum, with a size that
/// cannot be right or from another address is as good as none.
fn choose_file(release: &Value, product: &str, version: &Version, install: Install) -> Option<Offer> {
    let name = installer_name(product, version, install);
    let asset = release.get("assets")?.as_array()?.iter().find(|a| a.get("name").and_then(Value::as_str) == Some(&name))?;
    let size = asset.get("size")?.as_u64().filter(|s| (1..=MAX_INSTALLER_BYTES).contains(s))?;
    let sha256 = asset.get("digest")?.as_str()?.strip_prefix("sha256:")?.to_ascii_lowercase();
    if sha256.len() != 64 || !sha256.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let url = asset.get("browser_download_url")?.as_str()?;
    if !Url::parse(url).is_ok_and(|u| is_own_file(&u)) {
        return None;
    }
    Some(Offer { version: version.to_string(), install, name, size, sha256, url: url.to_string() })
}

fn is_plain_https(url: &Url) -> bool {
    url.scheme() == "https" && url.port().is_none() && url.username().is_empty() && url.password().is_none()
}

/// A file of a release of this project.
fn is_own_file(url: &Url) -> bool {
    is_plain_https(url) && url.host_str() == Some("github.com") && url.path().starts_with(ASSET_PATH)
}

/// Where GitHub may send a download on to.
fn is_github(url: &Url) -> bool {
    is_plain_https(url) && url.host_str().is_some_and(|h| h == "github.com" || h.ends_with(".githubusercontent.com"))
}

// ---- how this copy was installed ----

/// The two MSI packages differ in the language of their dialogs only and share the upgrade code, so
/// either one replaces the other. The registry says 0 for the language of both (the packages are built
/// language neutral); what tells them apart is the name of the file that was installed. en-US serves
/// everything else, such as a renamed file: it is the first language of the bundle.
#[cfg_attr(not(windows), allow(dead_code))]
fn msi_language(package_name: &str) -> &'static str {
    if package_name.to_ascii_lowercase().contains("tr-tr") {
        "tr-TR"
    } else {
        "en-US"
    }
}

#[cfg(windows)]
const UNINSTALL_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall";

/// Finds the installation that the running exe belongs to. `None` for a portable copy or a build folder.
#[cfg(windows)]
fn installed_as(product: &str, publisher: &str) -> Option<Install> {
    installed_in(std::env::current_exe().ok()?.parent()?, product, publisher)
}

#[cfg(not(windows))]
fn installed_as(_product: &str, _publisher: &str) -> Option<Install> {
    None
}

#[cfg(windows)]
fn installed_in(dir: &Path, product: &str, publisher: &str) -> Option<Install> {
    use windows_registry::{Key, CURRENT_USER, LOCAL_MACHINE};

    // Both installers write the folder: NSIS in quotation marks, Windows Installer with a backslash at the end.
    let here = |key: &Key| {
        key.get_string("InstallLocation").is_ok_and(|location| {
            let location = Path::new(location.trim_matches('"'));
            matches!((location.canonicalize(), dir.canonicalize()), (Ok(a), Ok(b)) if a == b)
        })
    };
    if dir.join("uninstall.exe").is_file() && CURRENT_USER.open(format!(r"{UNINSTALL_KEY}\{product}")).is_ok_and(|key| here(&key)) {
        return Some(Install::Nsis);
    }
    let products = LOCAL_MACHINE.open(UNINSTALL_KEY).ok()?;
    let code = products.keys().ok()?.find(|code| {
        products.open(code).is_ok_and(|key| {
            key.get_u32("WindowsInstaller").is_ok_and(|v| v == 1)
                && key.get_string("DisplayName").is_ok_and(|v| v == product)
                && key.get_string("Publisher").is_ok_and(|v| v == publisher)
                && here(&key)
        })
    })?;
    Some(Install::Msi(msi_language(&msi_package_name(&code).unwrap_or_default())))
}

/// The name of the .msi file that a product was installed from.
#[cfg(windows)]
fn msi_package_name(product_code: &str) -> Option<String> {
    use windows::core::{w, HSTRING, PWSTR};
    use windows::Win32::System::ApplicationInstallationAndServicing::MsiGetProductInfoW;

    let mut buffer = [0u16; 512];
    let mut length = buffer.len() as u32;
    // SAFETY: the buffer outlives the call and `length` is its size in characters.
    let code =
        unsafe { MsiGetProductInfoW(&HSTRING::from(product_code), w!("PackageName"), Some(PWSTR(buffer.as_mut_ptr())), Some(&mut length)) };
    (code == 0).then(|| String::from_utf16_lossy(&buffer[..length as usize]))
}

// ---- the download ----

/// Which addresses a download may use. The tests put a server of their own here.
#[derive(Clone, Copy)]
struct Allowed {
    file: fn(&Url) -> bool,
    redirect: fn(&Url) -> bool,
}

const GITHUB: Allowed = Allowed { file: is_own_file, redirect: is_github };

/// Clears `download` however the download ends.
struct Running<'a>(&'a UpdateState);

impl Drop for Running<'_> {
    fn drop(&mut self) {
        self.0.lock().download = None;
    }
}

/// Downloads and checks the installer that the last check found. Tells the page how far it is with
/// "update-progress" and returns when the file is ready.
#[tauri::command]
pub async fn download_update(app: AppHandle, state: State<'_, UpdateState>) -> Result<DownloadedUpdate, ApiError> {
    let dir = updates_dir(&app)?;
    let cancel = Arc::new(AtomicBool::new(false));
    let offer = {
        let mut inner = state.lock();
        if inner.download.is_some() || inner.helper_waits() {
            return Err(ApiError::new("busy", "an update is being downloaded or installed"));
        }
        let offer = inner.offer.clone().ok_or_else(|| ApiError::new("not_found", "no installer was found for this copy"))?;
        inner.ready = None;
        inner.download = Some(Arc::clone(&cancel));
        offer
    };
    let _running = Running(&state);
    let path = fetch(&offer, &dir, GITHUB, &cancel, |progress| {
        let _ = app.emit(PROGRESS_EVENT, progress);
    })
    .await?;
    let version = offer.version.clone();
    state.keep(Ready { offer, path }, &cancel)?;
    Ok(DownloadedUpdate { version })
}

/// Stops a download, which then fails with "cancelled". Does nothing when none runs. Not on the UI thread:
/// `install_update` can hold the lock for as long as a virus scanner looks at the helper.
#[tauri::command(async)]
pub fn cancel_update(state: State<'_, UpdateState>) {
    if let Some(cancel) = &state.lock().download {
        cancel.store(true, Ordering::SeqCst);
    }
}

fn cancelled(cancel: &AtomicBool) -> Result<(), ApiError> {
    if cancel.load(Ordering::SeqCst) {
        Err(ApiError::new("cancelled", "the download was stopped"))
    } else {
        Ok(())
    }
}

/// Waits for `work`, but not longer than a moment after `cancel` is set: a connection that stands still
/// must not keep the owner waiting.
async fn or_cancel<T>(cancel: &AtomicBool, work: impl std::future::Future<Output = T>) -> Result<T, ApiError> {
    let mut work = std::pin::pin!(work);
    loop {
        cancelled(cancel)?;
        if let Ok(done) = tokio::time::timeout(Duration::from_millis(100), &mut work).await {
            return Ok(done);
        }
    }
}

/// Downloads `offer` to `<dir>/<name>.part` and renames it once its size and SHA-256 are right. What the
/// folder held before is deleted first; a failed download leaves nothing behind.
async fn fetch(
    offer: &Offer,
    dir: &Path,
    allowed: Allowed,
    cancel: &AtomicBool,
    progress: impl FnMut(Progress) + Send,
) -> Result<PathBuf, ApiError> {
    let url = Url::parse(&offer.url).ok().filter(|u| (allowed.file)(u));
    let url = url.ok_or_else(|| network(format!("not a file of this project: {}", offer.url)))?;
    std::fs::create_dir_all(dir).map_err(disk)?;
    // A file that is still in use stays; it goes the next time.
    remove_files(&files_in(dir));
    let part = dir.join(format!("{}.part", offer.name));
    let whole = dir.join(&offer.name);
    let result = match fetch_part(offer, url, &part, allowed, cancel, progress).await {
        Ok(()) => std::fs::rename(&part, &whole).map_err(disk),
        Err(e) => Err(e),
    };
    if result.is_err() {
        let _ = std::fs::remove_file(&part);
    }
    result.map(|()| whole)
}

async fn fetch_part(
    offer: &Offer,
    url: Url,
    part: &Path,
    allowed: Allowed,
    cancel: &AtomicBool,
    mut progress: impl FnMut(Progress) + Send,
) -> Result<(), ApiError> {
    let redirects = reqwest::redirect::Policy::custom(move |attempt| {
        if attempt.previous().len() > MAX_REDIRECTS {
            attempt.error("too many redirects")
        } else if !(allowed.redirect)(attempt.url()) {
            attempt.error("sent on to an address outside GitHub")
        } else {
            attempt.follow()
        }
    });
    let client = reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .connect_timeout(Duration::from_secs(15))
        .read_timeout(Duration::from_secs(30))
        .redirect(redirects)
        .build()
        .map_err(network)?;
    let mut file = File::create(part).map_err(disk)?;
    let mut response = or_cancel(cancel, client.get(url).send()).await?.map_err(network)?;
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Err(ApiError::new("not_found", "the installer is no longer there"));
    }
    if !response.status().is_success() {
        return Err(network(format!("GitHub answered {}", response.status())));
    }

    let wrong_size = |done: u64| ApiError::new("checksum", format!("{done} bytes instead of {}", offer.size));
    let mut hasher = Sha256::new();
    let mut done = 0u64;
    progress(Progress { done, total: offer.size });
    let mut told = Instant::now();
    while let Some(chunk) = or_cancel(cancel, response.chunk()).await?.map_err(network)? {
        done += chunk.len() as u64;
        // Checked here and not only at the end, so that no answer can fill the disk.
        if done > offer.size {
            return Err(wrong_size(done));
        }
        file.write_all(&chunk).map_err(disk)?;
        hasher.update(&chunk);
        if told.elapsed() >= PROGRESS_EVERY {
            progress(Progress { done, total: offer.size });
            told = Instant::now();
        }
    }
    if done != offer.size {
        return Err(wrong_size(done));
    }
    if hex(&hasher.finalize()) != offer.sha256 {
        return Err(ApiError::new("checksum", "the file is not the one that GitHub lists"));
    }
    file.sync_all().map_err(disk)?;
    progress(Progress { done, total: offer.size });
    cancelled(cancel)
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn hash_file(file: &mut File) -> std::io::Result<String> {
    let mut hasher = Sha256::new();
    std::io::copy(file, &mut hasher)?;
    Ok(hex(&hasher.finalize()))
}

// ---- the installation ----

/// Closes the app and installs what `download_update` fetched. The window closes as if by hand, so the
/// page saves what is being typed and the `Exit` handler writes the last backup and the Drive copy; the
/// helper runs the installer after that. Asked again, it only closes the window again.
#[tauri::command]
pub async fn install_update(app: AppHandle, state: State<'_, UpdateState>) -> Result<(), ApiError> {
    {
        let mut inner = state.lock();
        if inner.download.is_some() {
            return Err(ApiError::new("busy", "an update is being downloaded"));
        }
        if !inner.helper_waits() {
            // The helper checks again right before it runs the file. A mistake found now can still be shown.
            let ready = inner.checked()?;
            inner.helper = Some(start_helper(&ready).map_err(not_started)?);
        }
    }
    match app.get_webview_window("main") {
        Some(window) => window.close().map_err(|e| ApiError::new("internal", e.to_string()))?,
        None => app.exit(0),
    }
    Ok(())
}

/// Starts a copy of this exe that waits for the app to close, and returns when it does wait. A copy,
/// because the installer replaces the exe of the app.
fn start_helper(ready: &Ready) -> std::io::Result<Child> {
    let app_exe = std::env::current_exe()?;
    let dir = ready.path.parent().unwrap_or(Path::new("."));
    let helper = dir.join(HELPER_EXE);
    std::fs::copy(&app_exe, &helper)?;
    let mut child = Command::new(&helper)
        .arg(HELPER_FLAG)
        .arg(ready.offer.install.as_arg())
        .arg(&ready.path)
        .arg(&ready.offer.sha256)
        .arg(&ready.offer.version)
        .arg(&app_exe)
        // The folder of the app would stay in use otherwise.
        .current_dir(dir)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()?;
    let mut word = [0; HELPER_WAITS.len()];
    let said = child.stdout.take().map(|mut out| out.read_exact(&mut word));
    if !matches!(said, Some(Ok(()))) || word != HELPER_WAITS {
        return Err(std::io::Error::other("the program that finishes the update did not start"));
    }
    Ok(child)
}

/// What the helper is told by `start_helper`, in the same order.
#[derive(Debug, PartialEq)]
struct Job {
    msi: bool,
    installer: PathBuf,
    sha256: String,
    version: String,
    app_exe: PathBuf,
}

impl Job {
    fn from_args(mut args: impl Iterator<Item = OsString>) -> Option<Self> {
        let msi = match args.next()?.to_str()? {
            "msi" => true,
            "nsis" => false,
            _ => return None,
        };
        Some(Self {
            msi,
            installer: args.next()?.into(),
            sha256: args.next()?.into_string().ok()?,
            version: args.next()?.into_string().ok()?,
            app_exe: args.next()?.into(),
        })
    }
}

/// Does the work of the helper when this process was started as one. `true`: the process has nothing
/// else to do. Must run before anything of the app starts.
pub fn run_helper() -> bool {
    let mut args = std::env::args_os().skip(1);
    if args.next().is_none_or(|first| first != HELPER_FLAG) {
        return false;
    }
    if let Some(job) = Job::from_args(args) {
        let mut out = std::io::stdout();
        let _ = out.write_all(HELPER_WAITS).and_then(|()| out.flush());
        // The app holds the other end and never writes, so this returns when its process has ended.
        let _ = std::io::copy(&mut std::io::stdin(), &mut std::io::sink());
        finish(&job);
    }
    true
}

/// Installs. The installer opens the new version itself; if there is none, the old one opens again and
/// finds the reason in the updates folder.
fn finish(job: &Job) {
    let Err(e) = run_installer(job) else { return };
    let failure = UpdateFailure { version: job.version.clone(), code: e.code, detail: e.detail };
    if let (Some(dir), Ok(text)) = (job.installer.parent(), serde_json::to_vec(&failure)) {
        let _ = std::fs::write(dir.join(FAILURE_FILE), text);
    }
    let _ = silent(&job.app_exe).spawn();
}

/// Nobody reads what the helper or its programs write.
fn silent(program: &Path) -> Command {
    let mut command = Command::new(program);
    command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    command
}

fn run_installer(job: &Job) -> Result<(), ApiError> {
    // Held open until the installer is done: nobody can write to the file or swap it after the check.
    let mut file = open_locked(&job.installer).map_err(not_started)?;
    if hash_file(&mut file).map_err(not_started)? != job.sha256 {
        return Err(ApiError::new("checksum", "the file changed after it was downloaded"));
    }
    let (program, args) = installer_command(job);
    let status = silent(&program).args(args).status().map_err(not_started)?;
    installer_result(job.msi, status.code())
}

#[cfg(windows)]
fn open_locked(path: &Path) -> std::io::Result<File> {
    use std::os::windows::fs::OpenOptionsExt;
    const FILE_SHARE_READ: u32 = 1;
    std::fs::OpenOptions::new().read(true).share_mode(FILE_SHARE_READ).open(path)
}

#[cfg(not(windows))]
fn open_locked(path: &Path) -> std::io::Result<File> {
    File::open(path)
}

/// The command lines of Tauri's own updater. NSIS: /P shows only the progress, /UPDATE keeps shortcuts and
/// installs over the old version, /R opens the app afterwards. MSI: AUTOLAUNCHAPP is the property of
/// Tauri's WiX template that opens the app; Windows asks for permission, as that one installs for everybody.
fn installer_command(job: &Job) -> (PathBuf, Vec<OsString>) {
    if !job.msi {
        return (job.installer.clone(), ["/P", "/UPDATE", "/R"].map(OsString::from).to_vec());
    }
    let windows = std::env::var_os("SystemRoot").map_or_else(|| PathBuf::from(r"C:\Windows"), PathBuf::from);
    let mut args = vec![OsString::from("/i"), job.installer.clone().into_os_string()];
    args.extend(["/passive", "/promptrestart", "AUTOLAUNCHAPP=True"].map(OsString::from));
    (windows.join("System32").join("msiexec.exe"), args)
}

/// Exit codes: NSIS 1 is "cancelled by the user"; Windows Installer 1602 is the same (also when the question
/// for permission was declined), 3010 and 1641 are done but Windows wants a restart.
fn installer_result(msi: bool, code: Option<i32>) -> Result<(), ApiError> {
    match (msi, code) {
        (_, Some(0)) | (true, Some(1641 | 3010)) => Ok(()),
        (false, Some(1)) | (true, Some(1602)) => Err(ApiError::new("cancelled", "the installation was cancelled")),
        (_, Some(code)) => Err(ApiError::new("failed", format!("the installer ended with code {code}"))),
        (_, None) => Err(ApiError::new("failed", "the installer was ended")),
    }
}

// ---- after the start ----

/// Why the last installation did not happen; `None` when there is nothing to tell. Told once.
#[tauri::command(async)]
pub fn take_update_failure(state: State<'_, UpdateState>) -> Option<UpdateFailure> {
    state.lock().failure.take()
}

/// Reads what a failed installation left for this start and removes the files of the last update. The
/// installer and the helper can still run for a moment after they opened the app, so it tries for a while.
pub fn clean_up_after_start(app: &AppHandle) {
    let Ok(dir) = updates_dir(app) else { return };
    let mut left = files_in(&dir);
    if left.is_empty() {
        return;
    }
    app.state::<UpdateState>().lock().failure = read_failure(&dir, &app.package_info().version);
    let app = app.clone();
    std::thread::spawn(move || {
        for _ in 0..20 {
            {
                // Under the lock, and never once a download has begun: the files may be new ones by then.
                let state = app.state::<UpdateState>();
                let inner = state.lock();
                if inner.download.is_some() || inner.ready.is_some() {
                    return;
                }
                remove_files(&left);
            }
            left.retain(|f| f.exists());
            if left.is_empty() {
                return;
            }
            std::thread::sleep(Duration::from_secs(3));
        }
    });
}

/// The reason can be an old one: whoever installed that version by hand since then is not told that it failed.
fn read_failure(dir: &Path, current: &Version) -> Option<UpdateFailure> {
    let failure: UpdateFailure = serde_json::from_slice(&std::fs::read(dir.join(FAILURE_FILE)).ok()?).ok()?;
    Version::parse(&failure.version).is_ok_and(|v| v > *current).then_some(failure)
}

fn files_in(dir: &Path) -> Vec<PathBuf> {
    std::fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| p.is_file()).collect()
}

fn remove_files(files: &[PathBuf]) {
    for file in files {
        let _ = std::fs::remove_file(file);
    }
}

#[cfg(test)]
mod tests;
