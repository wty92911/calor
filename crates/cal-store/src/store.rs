use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use rusqlite::backup::{Backup, StepResult};
use rusqlite::{Connection, OpenFlags};

use crate::StoreError;
use crate::schema;

const DB_FILE: &str = "calor.db";
const PHOTOS_DIR: &str = "photos";
const BACKUP_MAX_ATTEMPTS: u32 = 1_000;
const BACKUP_RETRY_DELAY: Duration = Duration::from_millis(5);

/// Thread-safe handle to the Calor SQLite database and local photo directory.
pub struct Store {
    conn: Mutex<Connection>,
    db_path: Option<PathBuf>,
    pub(crate) photos_dir: PathBuf,
}

impl std::fmt::Debug for Store {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Store")
            .field("db_path", &self.db_path)
            .field("photos_dir", &self.photos_dir)
            .finish_non_exhaustive()
    }
}

impl Store {
    /// Open (or create) `<data_dir>/calor.db` in WAL mode with `<data_dir>/photos`, then migrate.
    pub fn open(data_dir: &Path) -> Result<Self, StoreError> {
        let photos_dir = data_dir.join(PHOTOS_DIR);
        std::fs::create_dir_all(&photos_dir)?;
        let db_path = data_dir.join(DB_FILE);
        let conn = Connection::open(&db_path)?;
        Self::init(conn, Some(db_path), photos_dir)
    }

    /// Open a private in-memory database (tests / ephemeral use) with photos stored under `photos_dir`.
    pub fn open_in_memory(photos_dir: &Path) -> Result<Self, StoreError> {
        std::fs::create_dir_all(photos_dir)?;
        let conn = Connection::open_in_memory()?;
        Self::init(conn, None, photos_dir.to_path_buf())
    }

    fn init(
        mut conn: Connection,
        db_path: Option<PathBuf>,
        photos_dir: PathBuf,
    ) -> Result<Self, StoreError> {
        // `journal_mode` returns a row, so it must be queried rather than executed.
        let _mode: String = conn.query_row("PRAGMA journal_mode = WAL", [], |row| row.get(0))?;
        conn.execute_batch("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;")?;
        schema::migrate(&mut conn)?;
        Ok(Self {
            conn: Mutex::new(conn),
            db_path,
            photos_dir,
        })
    }

    /// Lock the shared connection. A poisoned lock is recovered because SQLite itself
    /// rolls back any transaction left open by a panicking holder.
    pub(crate) fn conn(&self) -> MutexGuard<'_, Connection> {
        self.conn.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Directory holding per-user photo folders.
    #[must_use]
    pub fn photos_dir(&self) -> &Path {
        &self.photos_dir
    }

    /// Highest applied schema migration version.
    pub fn schema_version(&self) -> Result<i64, StoreError> {
        schema::current_version(&self.conn())
    }

    /// Write a consistent online snapshot of the database to `dest_path` via the SQLite Backup API.
    ///
    /// File-backed stores read through a dedicated read-only connection, so the shared
    /// connection stays available to request handlers while the copy runs.
    pub fn backup_to(&self, dest_path: &Path) -> Result<(), StoreError> {
        if let Some(db_path) = &self.db_path {
            if same_file(db_path, dest_path) {
                return Err(StoreError::invalid("备份目标不能是正在使用的数据库文件"));
            }
            let src = Connection::open_with_flags(
                db_path,
                OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
            )?;
            src.busy_timeout(Duration::from_secs(5))?;
            copy_db(&src, dest_path)
        } else {
            copy_db(&self.conn(), dest_path)
        }
    }
}

/// Copy every page in a single step so the snapshot is taken under one read transaction;
/// in WAL mode this never blocks writers and never restarts when they commit.
fn copy_db(src: &Connection, dest_path: &Path) -> Result<(), StoreError> {
    let mut dest = Connection::open(dest_path)?;
    let backup = Backup::new(src, &mut dest)?;
    for _ in 0..BACKUP_MAX_ATTEMPTS {
        match backup.step(-1)? {
            StepResult::Done => return Ok(()),
            _ => std::thread::sleep(BACKUP_RETRY_DELAY),
        }
    }
    Err(StoreError::Conflict(
        "数据库繁忙，备份未完成，请稍后重试".to_string(),
    ))
}

fn same_file(a: &Path, b: &Path) -> bool {
    match (a.canonicalize(), b.canonicalize()) {
        (Ok(a), Ok(b)) => a == b,
        _ => false,
    }
}
