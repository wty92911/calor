//! Local meal photo storage under `<photos_dir>/<user_id>/<uuid>.<ext>`.

use std::fs::{self, OpenOptions};
use std::io::{ErrorKind, Write};
use std::path::PathBuf;

use uuid::Uuid;

use crate::codec::new_id;
use crate::{Store, StoreError};

/// Maximum accepted photo size in bytes (5 MiB).
pub const MAX_PHOTO_BYTES: usize = 5 * 1024 * 1024;

/// Accepted (lowercase) photo file extensions.
pub const ALLOWED_PHOTO_EXTENSIONS: [&str; 4] = ["jpg", "jpeg", "png", "webp"];

/// Canonical extension and MIME type for an allowlisted extension.
fn known_ext(ext: &str) -> Option<(&'static str, &'static str)> {
    match ext {
        "jpg" => Some(("jpg", "image/jpeg")),
        "jpeg" => Some(("jpeg", "image/jpeg")),
        "png" => Some(("png", "image/png")),
        "webp" => Some(("webp", "image/webp")),
        _ => None,
    }
}

/// Check the file signature so a renamed non-image cannot be stored as a photo.
fn signature_matches(ext: &str, bytes: &[u8]) -> bool {
    match ext {
        "jpg" | "jpeg" => bytes.starts_with(&[0xFF, 0xD8, 0xFF]),
        "png" => bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]),
        "webp" => bytes.len() >= 12 && bytes.starts_with(b"RIFF") && &bytes[8..12] == b"WEBP",
        _ => false,
    }
}

/// True for a canonical lowercase hyphenated UUID — the only shape of ids and file stems we create.
fn is_canonical_uuid(raw: &str) -> bool {
    Uuid::parse_str(raw).is_ok_and(|u| u.hyphenated().to_string() == raw)
}

/// Validate a stored photo filename (`<uuid>.<ext>`) and return its MIME type.
/// Rejects separators, `..`, uppercase variants, and anything not produced by `save_photo`.
pub(crate) fn photo_content_type(filename: &str) -> Result<&'static str, StoreError> {
    filename
        .rsplit_once('.')
        .filter(|(stem, _)| is_canonical_uuid(stem))
        .and_then(|(_, ext)| known_ext(ext))
        .map(|(_, mime)| mime)
        .ok_or_else(|| StoreError::invalid("图片文件名无效"))
}

/// Optional photo reference on a record: blank becomes `None`, otherwise it must be a valid filename.
pub(crate) fn clean_photo_ref(raw: Option<&str>) -> Result<Option<String>, StoreError> {
    match raw.map(str::trim).filter(|s| !s.is_empty()) {
        None => Ok(None),
        Some(name) => photo_content_type(name).map(|_| Some(name.to_string())),
    }
}

fn map_missing(err: std::io::Error) -> StoreError {
    if err.kind() == ErrorKind::NotFound {
        StoreError::NotFound("图片")
    } else {
        StoreError::Io(err)
    }
}

impl Store {
    fn user_photo_dir(&self, user_id: &str) -> Result<PathBuf, StoreError> {
        if !is_canonical_uuid(user_id) {
            return Err(StoreError::invalid("用户标识无效"));
        }
        Ok(self.photos_dir.join(user_id))
    }

    /// Resolve an existing regular (non-symlink) photo file owned by `user_id`.
    fn existing_photo(&self, user_id: &str, filename: &str) -> Result<PathBuf, StoreError> {
        let path = self.user_photo_dir(user_id)?.join(filename);
        let meta = fs::symlink_metadata(&path).map_err(map_missing)?;
        if !meta.is_file() {
            return Err(StoreError::NotFound("图片"));
        }
        Ok(path)
    }

    /// Store an image for `user_id` under a fresh UUID filename and return that filename.
    pub fn save_photo(&self, user_id: &str, bytes: &[u8], ext: &str) -> Result<String, StoreError> {
        let lowered = ext.trim().trim_start_matches('.').to_ascii_lowercase();
        let Some((ext, _)) = known_ext(&lowered) else {
            return Err(StoreError::invalid("仅支持 jpg / jpeg / png / webp 图片"));
        };
        if bytes.is_empty() {
            return Err(StoreError::invalid("图片内容为空"));
        }
        if bytes.len() > MAX_PHOTO_BYTES {
            return Err(StoreError::invalid("图片不能超过 5 MiB"));
        }
        if !signature_matches(ext, bytes) {
            return Err(StoreError::invalid("图片内容与扩展名不符"));
        }
        let dir = self.user_photo_dir(user_id)?;
        fs::create_dir_all(&dir)?;
        let filename = format!("{}.{ext}", new_id());
        let path = dir.join(&filename);
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)?;
        if let Err(err) = file.write_all(bytes).and_then(|()| file.sync_all()) {
            drop(file);
            let _ = fs::remove_file(&path);
            return Err(StoreError::Io(err));
        }
        Ok(filename)
    }

    /// Read one of `user_id`'s photos, returning `(bytes, mime_type)`.
    pub fn read_photo(
        &self,
        user_id: &str,
        filename: &str,
    ) -> Result<(Vec<u8>, String), StoreError> {
        let mime = photo_content_type(filename)?;
        let path = self.existing_photo(user_id, filename)?;
        let bytes = fs::read(&path).map_err(map_missing)?;
        Ok((bytes, mime.to_string()))
    }

    pub fn delete_photo(&self, user_id: &str, filename: &str) -> Result<(), StoreError> {
        photo_content_type(filename)?;
        let path = self.existing_photo(user_id, filename)?;
        fs::remove_file(&path).map_err(map_missing)
    }
}
