import { invoke } from "@tauri-apps/api/core";

export interface BackupRecord {
  fileName: string;
  sizeBytes: number;
  modifiedAtUnixMs: number;
}

export function listBackups(sessionToken: string): Promise<BackupRecord[]> {
  return invoke("list_backups", { sessionToken });
}

export function createBackup(sessionToken: string): Promise<BackupRecord> {
  return invoke("create_backup", { sessionToken });
}

export function restoreBackup(sessionToken: string, fileName: string): Promise<void> {
  return invoke("restore_backup", { sessionToken, fileName });
}
