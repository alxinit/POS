use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupRecord {
    pub file_name: String,
    pub size_bytes: u64,
    pub modified_at_unix_ms: u64,
}
