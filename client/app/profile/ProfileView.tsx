"use client";

import { useSession, signIn, signOut } from "next-auth/react";
import { useState, useEffect, useCallback } from "react";
import {
  Box,
  Button,
  Typography,
  Avatar,
  Stack,
  Alert,
  Chip,
  ChipProps,
  CircularProgress
} from "@mui/material";
import CloudIcon from "@mui/icons-material/Cloud";
import CloudUploadIcon from "@mui/icons-material/CloudUpload";
import CloudDownloadIcon from "@mui/icons-material/CloudDownload";
import GoogleIcon from "@mui/icons-material/Google";
import dayjs from "dayjs";

import classes from "./profile.module.scss";
import Card from "../components/Card/Card";
import BankConnectionsCard from "./BankConnectionsCard";
import DeleteMyDataCard from "./DeleteMyDataCard";

import { DownloadedBackup, driveBackupDataVersion, driveService, SyncStatus } from "../services/driveService";
import { plenifyService } from "../services/index";
import { backupDataVersion, compareWithDataVersion } from "../services/dataVersion";
import type { RestoreOptions } from "../services/plenify";
import RestoreBackupDialog from "../components/RestoreBackupDialog/RestoreBackupDialog";
import Notice from "../components/Notice/Notice";

type PulledBackup = { backup: DownloadedBackup; dataVersion: number };

export default function ProfileView({ bankEnabled }: { bankEnabled: boolean }) {
  const { data: session } = useSession();
  const [syncStatus, setSyncStatus] = useState<SyncStatus>("unknown");
  const [lastSyncedDate, setLastSyncedDate] = useState<string | null>(null);
  
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [driveBackupIsNewer, setDriveBackupIsNewer] = useState(false);
  const [pulledBackup, setPulledBackup] = useState<PulledBackup | null>(null);

  const checkSyncStatus = useCallback(async () => {
    if (!session?.accessToken) return;
    try {
        const cloudFile = await driveService.findBackupFile(session.accessToken);
        const localLastUpdated = plenifyService.getSetting("lastUpdated") as number || 0;

        setDriveBackupIsNewer(!!cloudFile && compareWithDataVersion(driveBackupDataVersion(cloudFile)) === "newer");

        if (!cloudFile) {
            setSyncStatus("local_ahead"); // Assuming we have local data to push
            setLastSyncedDate("Never");
            return;
        }

        const cloudLastUpdated = parseInt(cloudFile.appProperties?.lastUpdated || "0");
        
        // Display nice date from modifiedTime
        if (cloudFile.modifiedTime) {
           setLastSyncedDate(dayjs(cloudFile.modifiedTime).format("DD MMM YYYY HH:mm"));
        }

        if (cloudLastUpdated > localLastUpdated) {
            setSyncStatus("local_behind");
        } else if (localLastUpdated > cloudLastUpdated) {
             setSyncStatus("local_ahead");
        } else {
            setSyncStatus("synced");
        }

    } catch (err) {
        console.error("Failed to check sync status:", err);
        setSyncStatus("unknown");
    }
  }, [session?.accessToken]);

  // Load initial settings and status
  useEffect(() => {
    if (session) {
        checkSyncStatus();
    }
  }, [session, checkSyncStatus]);

  if (!session) {
    return (
      <Box className={classes.signInWrapper}>
        <Card 
            title="Sign In Required"
            className={classes.signInCard}
            description="Please sign in with Google to access your profile and cloud sync settings."
        >
            <Button
              variant="contained"
              startIcon={<GoogleIcon />}
              onClick={() => signIn("google")}
              fullWidth
            >
              Sign In with Google
            </Button>
        </Card>
        {bankEnabled && <BankConnectionsCard className={classes.signInCard} />}
        <DeleteMyDataCard className={classes.signInCard} />
      </Box>
    );
  }

  const handlePushToCloud = async () => {
      if (!session?.accessToken) return;
      setLoading(true);
      setError(null);
      setSuccessMsg(null);

      try {
          // 1. Check for existing file
          const existingFile = await driveService.findBackupFile(session.accessToken);
          
          // 2. Safety Check: Optimistic Locking
          if (existingFile) {
             const remoteVersion = parseInt(existingFile.appProperties?.lastUpdated || "0");
             const localAnchor = plenifyService.getSetting("lastSyncedRemoteVersion") as number || 0;

             if (remoteVersion > localAnchor) {
                 throw new Error("Cloud has newer changes. Please pull from cloud first.");
             }
          }

          // 3. Upload (Create or Update)
          await driveService.uploadBackup(session.accessToken, existingFile);
          
          await checkSyncStatus(); // Refresh status
          setSuccessMsg("Successfully pushed data to Google Drive.");
      } catch (err: unknown) {
          console.error(err);
          const errorMessage = err instanceof Error ? err.message : "Failed to push to cloud.";
          setError(errorMessage);
      } finally {
          setLoading(false);
      }
  };

  const handlePullFromCloud = async () => {
      if (!session?.accessToken) return;
      setLoading(true);
      setError(null);
      setSuccessMsg(null);

      try {
          // 1. Check for existing file
          const existingFile = await driveService.findBackupFile(session.accessToken);
          
          if (!existingFile) {
              throw new Error("No backup file found on Google Drive.");
          }

          const backup = await driveService.downloadBackup(session.accessToken, existingFile.id);
          const dataVersion = backupDataVersion(backup.content);
          if (compareWithDataVersion(dataVersion) === "same") {
              await restorePulledBackup(backup, { olderVersionConfirmed: false });
          } else {
              setPulledBackup({ backup, dataVersion });
          }
      } catch (err: unknown) {
          console.error(err);
          const errorMessage = err instanceof Error ? err.message : "Failed to pull from cloud.";
          setError(errorMessage);
      } finally {
          setLoading(false);
      }
  };

  const restorePulledBackup = async (backup: DownloadedBackup, options: RestoreOptions) => {
      await driveService.restoreDownloadedBackup(backup, options);
      await checkSyncStatus();
      setSuccessMsg("Successfully pulled and restored data from Google Drive.");
  };

  const handleConfirmPulledBackup = async (options: RestoreOptions) => {
      if (!pulledBackup) return;
      const { backup } = pulledBackup;
      setPulledBackup(null);
      setLoading(true);
      try {
          await restorePulledBackup(backup, options);
      } catch (err: unknown) {
          console.error(err);
          setError(err instanceof Error ? err.message : "Failed to pull from cloud.");
      } finally {
          setLoading(false);
      }
  };

  const getStatusLabel = (status: SyncStatus) => {
      switch (status) {
          case "synced": return "Synced";
          case "local_ahead": return "Local Changes (Push Needed)";
          case "local_behind": return "Cloud Newer (Pull Needed)";
          default: return "Unknown";
      }
  }

  const getStatusColor = (status: SyncStatus): ChipProps['color'] => {
      switch (status) {
          case "synced": return "success";
          case "local_ahead": 
          case "local_behind": return "warning";
          default: return "default";
      }
  }

  return (
    <Box className={classes.container}>
      <Typography variant="h4" gutterBottom className={classes.title}>
        User Profile
      </Typography>

      {/* User Info Card */}
      <Card
        icon={
            <Avatar
              src={session.user?.image || undefined}
              alt={session.user?.name || "User"}
              className={classes.avatar}
            />
        }
        title={
            <Box>
              <Typography variant="h6">{session.user?.name}</Typography>
              <Typography variant="body2" color="text.secondary">
                {session.user?.email}
              </Typography>
            </Box>
        }
      >
          <Button variant="outlined" color="error" size="small" onClick={() => signOut()}>
            Sign Out
          </Button>
      </Card>

      {/* Cloud Sync Status */}
      <Card
        icon={<CloudIcon color="primary" />}
        title="Cloud Sync"
        action={
             <Chip 
                label={getStatusLabel(syncStatus)} 
                color={getStatusColor(syncStatus)} 
                variant="outlined" 
                size="small" 
             />
        }
        description={
            <Typography variant="body2" className={classes.description}>
                Backup your data to Google Drive to access it from other devices or restore it later.
                <br/>
                {lastSyncedDate && (
                    <Typography component="span" variant="caption" color="text.secondary">
                        Last Synced: <strong>{lastSyncedDate}</strong>
                    </Typography>
                )}
            </Typography>
        }
      >
          {driveBackupIsNewer && (
            <Notice tone="warning" className={classes.notice}>
              The Drive Backup comes from a newer version of Plenify. Update the app before pushing or pulling: this
              version would drop the data it does not know, so it does not push over it.
            </Notice>
          )}
          {error && <Alert severity="error" className={classes.notice}>{error}</Alert>}
          {successMsg && <Alert severity="success" className={classes.notice}>{successMsg}</Alert>}
          
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} className={classes.actionStack}>
            <Button
              variant="contained"
              startIcon={loading ? <CircularProgress size={20} color="inherit"/> : <CloudUploadIcon />}
              onClick={handlePushToCloud}
              disabled={loading} // || syncStatus === 'synced' ? maybe not, allow force push
              fullWidth
            >
              {loading ? "Syncing..." : "Push to Cloud"}
            </Button>
            <Button
              variant="outlined"
              startIcon={loading ? <CircularProgress size={20} color="inherit"/> : <CloudDownloadIcon />}
              onClick={handlePullFromCloud}
              disabled={loading} // || syncStatus === 'synced'
              fullWidth
            >
              {loading ? "Syncing..." : "Pull from Cloud"}
            </Button>
          </Stack>

      </Card>

      {pulledBackup && (
        <RestoreBackupDialog
          open
          source="your Google Drive Backup"
          backupVersion={pulledBackup.dataVersion}
          onConfirm={handleConfirmPulledBackup}
          onCancel={() => setPulledBackup(null)}
        />
      )}

      {bankEnabled && <BankConnectionsCard />}

      <DeleteMyDataCard driveAccessToken={session.accessToken} />
    </Box>
  );
}
