import { Value } from "tinybase";
import { plenifyService } from "./index";
import { restoreBackup } from "./legacyAccounts";
import { writingData } from "./dataWriters";
import type { RestoreOptions } from "./plenify";
import { BackupVersionError, compareWithDataVersion, DATA_VERSION, dataVersionOfValues } from "./dataVersion";

const FILE_NAME = "plenify_backup.json.enc";

export type DriveBackupFile = {
  id: string;
  modifiedTime: string;
  appProperties?: { lastUpdated?: string; dataVersion?: string };
};

export type DownloadedBackup = { content: string; lastUpdated: number };

export function driveBackupDataVersion(file: DriveBackupFile) {
  const recorded = file.appProperties?.dataVersion;
  return dataVersionOfValues(recorded === undefined ? {} : { dataVersion: Number(recorded) });
}

export type SyncStatus = "synced" | "local_ahead" | "local_behind" | "unknown";

export class DriveService {
  private static instance: DriveService;

  private constructor() {}

  static getInstance(): DriveService {
    if (!DriveService.instance) {
      DriveService.instance = new DriveService();
    }
    return DriveService.instance;
  }

  // --- GOOGLE DRIVE API CALLS ---

  /**
   * Search for the backup file on Google Drive.
   * Returns metadata if found, null otherwise.
   */
  async findBackupFile(accessToken: string): Promise<DriveBackupFile | null> {
    const [file] = await this.listBackupFiles(accessToken);
    return file ?? null;
  }

  private async listBackupFiles(accessToken: string): Promise<DriveBackupFile[]> {
    const q = encodeURIComponent(`name = '${FILE_NAME}' and trashed = false`);
    const response = await fetch(
      `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id, modifiedTime, appProperties)&spaces=drive`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );

    if (!response.ok) throw new Error("Failed to search Drive files");
    const data = await response.json();
    return data.files ?? [];
  }

  async deleteBackup(accessToken: string): Promise<void> {
    for (const { id } of await this.listBackupFiles(accessToken)) {
      const response = await fetch(`https://www.googleapis.com/drive/v3/files/${id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!response.ok && response.status !== 404) throw new Error(`Deleting the Drive Backup failed (${response.status})`);
    }
  }

  /**
   * Upload (Create or Update) the backup file to Google Drive.
   */
  uploadBackup(accessToken: string, existingFile?: DriveBackupFile | null): Promise<string> {
    return writingData(() => this.upload(accessToken, existingFile));
  }

  private async upload(accessToken: string, existingFile?: DriveBackupFile | null): Promise<string> {
    const fileId = existingFile?.id;
    if (existingFile) {
      const driveVersion = driveBackupDataVersion(existingFile);
      if (compareWithDataVersion(driveVersion) === "newer") {
        throw new BackupVersionError(
          "newer",
          driveVersion,
          `The Drive Backup comes from a newer version of Plenify (data version ${driveVersion}, this app uses ${DATA_VERSION}). Update the app before pushing to it, or this version would drop the data it does not know.`
        );
      }
    }
    // 1. Get current data
    const rawData = plenifyService.exportDb(); 
    const lastUpdated = plenifyService.getSetting("lastUpdated") || Date.now();

    const metadata = {
      name: FILE_NAME,
      mimeType: "application/json",
      appProperties: {
        lastUpdated: lastUpdated.toString(),
        dataVersion: DATA_VERSION.toString(),
      }
    };

    const form = new FormData();
    form.append(
      "metadata",
      new Blob([JSON.stringify(metadata)], { type: "application/json" })
    );
    form.append(
      "file",
      new Blob([rawData], { type: "application/json" })
    );

    let url = "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart";
    let method = "POST";

    if (fileId) {
      url = `https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=multipart`;
      method = "PATCH";
    }

    const response = await fetch(url, {
      method: method,
      headers: { Authorization: `Bearer ${accessToken}` },
      body: form,
    });

    if (!response.ok) {
        const err = await response.text();
        throw new Error(`Upload failed: ${err}`);
    }

    const data = await response.json();
    
    // Success: Update anchor timestamp
    plenifyService.setSetting("lastSyncedRemoteVersion", lastUpdated as Value);
    
    return data.id;
  }

  async downloadBackup(accessToken: string, fileId: string): Promise<DownloadedBackup> {
    // 1. Get file metadata first to get lastUpdated
    const fileMetadata = await this.findBackupFile(accessToken);
    const remoteLastUpdated = fileMetadata?.appProperties?.lastUpdated 
        ? parseInt(fileMetadata.appProperties.lastUpdated) 
        : 0;

    const response = await fetch(
      `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );

    if (!response.ok) throw new Error("Failed to download file");
    
    return { content: await response.text(), lastUpdated: remoteLastUpdated };
  }

  async restoreDownloadedBackup(backup: DownloadedBackup, options: RestoreOptions = {}): Promise<void> {
    await restoreBackup(plenifyService, backup.content, options);
    plenifyService.setSetting("lastSyncedRemoteVersion", backup.lastUpdated);
  }

  // --- SYNC LOGIC ---
  // TODO: Add comparison logic (Phase 4.3)
}

export const driveService = DriveService.getInstance();
