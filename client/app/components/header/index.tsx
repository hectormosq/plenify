import Link from "next/link";
import classes from "./header.module.scss";
import { useState } from "react";
import MenuIcon from "@mui/icons-material/Menu";
import SettingsIcon from "@mui/icons-material/Settings";
import DownloadIcon from "@mui/icons-material/Download";
import UploadIcon from "@mui/icons-material/Upload";
import LoginIcon from "@mui/icons-material/Login";
import LogoutIcon from "@mui/icons-material/Logout";
import AccountCircleIcon from "@mui/icons-material/AccountCircle";
import PersonIcon from "@mui/icons-material/Person";
import {
  Divider,
  Drawer,
  IconButton,
  Menu,
  MenuItem,
  ListItemIcon,
  ListItemText,
  Button,
  Avatar,
  Tooltip
} from "@mui/material";
import { plenifyService } from "../../services";
import { restoreBackup } from "../../services/legacyAccounts";
import { backupDataVersion } from "../../services/dataVersion";
import type { RestoreOptions } from "../../services/plenify";
import RestoreBackupDialog from "../RestoreBackupDialog/RestoreBackupDialog";
import { signIn, signOut, useSession } from "next-auth/react";
import BankSyncIndicator from "../../bank/components/BankSyncIndicator";
import ColorSchemeMenuItems from "../ColorScheme/ColorSchemeMenuItems";
import ColorSchemeToggle from "../ColorScheme/ColorSchemeToggle";

type PickedBackup = { name: string; content: string; dataVersion: number };

export default function Header() {
  const { data: session } = useSession();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null);
  const [userMenuAnchorEl, setUserMenuAnchorEl] = useState<null | HTMLElement>(null);
  const [pickedBackup, setPickedBackup] = useState<PickedBackup | null>(null);

  const settingsOpen = Boolean(anchorEl);
  const userMenuOpen = Boolean(userMenuAnchorEl);

  const handleDrawerToggle = () => {
    setMobileOpen((prevState) => !prevState);
  };

  const handleSettingsMenuClick = (event: React.MouseEvent<HTMLElement>) => {
    setAnchorEl(event.currentTarget);
  };

  const handleSettingsMenuClose = () => {
    setAnchorEl(null);
  };

  const handleUserMenuClick = (event: React.MouseEvent<HTMLElement>) => {
    setUserMenuAnchorEl(event.currentTarget);
  };

  const handleUserMenuClose = () => {
    setUserMenuAnchorEl(null);
  };

  const handleDownloadDb = () => {
    plenifyService.downloadDb();
    handleSettingsMenuClose();
  };

  const handleImportClick = () => {
    handleSettingsMenuClose();
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json';
    input.onchange = async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      try {
        const content = await file.text();
        setPickedBackup({ name: file.name, content, dataVersion: backupDataVersion(content) });
      } catch (error) {
        console.error("Import failed:", error);
        alert(error instanceof Error ? error.message : "Failed to read the backup file");
      }
    };
    input.click();
  };

  const handleImportConfirm = async (options: RestoreOptions) => {
    if (!pickedBackup) return;
    setPickedBackup(null);
    try {
      await restoreBackup(plenifyService, pickedBackup.content, options);

      alert("Database restored successfully!");

      window.location.reload();
    } catch (error) {
      console.error("Import failed:", error);
      alert(error instanceof Error ? error.message : "Failed to import database");
    }
  };

  const handleImportClose = () => {
    setPickedBackup(null);
  };

  return (
    <header className={classes.header}>
      <IconButton
        color="inherit"
        onClick={handleDrawerToggle}
        aria-label="Open navigation"
        className={classes.drawerButton}
      >
        <MenuIcon />
      </IconButton>
      <div className={classes.mobileOnly}>
        <BankSyncIndicator />
      </div>

      <div className={classes.desktopBar}>
        <Link className={classes.mainTitle} href="/dashboard">
          Plenify
        </Link>
        <nav className={classes.nav}>
          <ul>
            <li>
              <Link href="/dashboard">Main</Link>
            </li>
            <li>
              <Link href="/transaction-list">List</Link>
            </li>
            <li>
              <Link href="/overview">Overview</Link>
            </li>
            <li>
              <Link href="/admin/add">Add</Link>
            </li>
            <li>
              <Link href="/admin/categories">Categories</Link>
            </li>
            <li>
              <Link href="/admin/accounts">Accounts</Link>
            </li>
            <li>
              <Link href="/admin/upload">Upload</Link>
            </li>
          </ul>
        </nav>
        <div className={classes.actions}>
          <BankSyncIndicator />
          <IconButton
            onClick={handleSettingsMenuClick}
            size="small"
            className={classes.action}
            aria-label="Settings"
            aria-controls={settingsOpen ? "settings-menu" : undefined}
            aria-haspopup="true"
            aria-expanded={settingsOpen ? "true" : undefined}
          >
            <SettingsIcon />
          </IconButton>
          <Menu
            anchorEl={anchorEl}
            id="settings-menu"
            open={settingsOpen}
            onClose={handleSettingsMenuClose}
            onClick={handleSettingsMenuClose}
            transformOrigin={{ horizontal: "right", vertical: "top" }}
            anchorOrigin={{ horizontal: "right", vertical: "bottom" }}
          >
            <MenuItem onClick={handleDownloadDb}>
              <ListItemIcon>
                <DownloadIcon fontSize="small" />
              </ListItemIcon>
              <ListItemText>Backup / Download DB</ListItemText>
            </MenuItem>
            <MenuItem onClick={handleImportClick}>
              <ListItemIcon>
                <UploadIcon fontSize="small" />
              </ListItemIcon>
              <ListItemText>Import / Restore DB</ListItemText>
            </MenuItem>
            <ColorSchemeMenuItems />
          </Menu>

          {session ? (
            <>
              <Tooltip title={session.user?.name || "User"}>
                <IconButton
                  onClick={handleUserMenuClick}
                  size="small"
                  className={classes.action}
                  aria-controls={userMenuOpen ? "user-menu" : undefined}
                  aria-haspopup="true"
                  aria-expanded={userMenuOpen ? "true" : undefined}
                >
                  <Avatar
                    className={classes.avatar}
                    alt={session.user?.name || "User"}
                    src={session.user?.image || undefined}
                  >
                    {!session.user?.image && <AccountCircleIcon />}
                  </Avatar>
                </IconButton>
              </Tooltip>
              <Menu
                anchorEl={userMenuAnchorEl}
                id="user-menu"
                open={userMenuOpen}
                onClose={handleUserMenuClose}
                onClick={handleUserMenuClose}
                transformOrigin={{ horizontal: "right", vertical: "top" }}
                anchorOrigin={{ horizontal: "right", vertical: "bottom" }}
              >
                <MenuItem component={Link} href="/profile" onClick={handleUserMenuClose}>
                   <ListItemIcon>
                      <PersonIcon fontSize="small" />
                   </ListItemIcon>
                   <ListItemText>Profile</ListItemText>
                </MenuItem>
                <Divider />
                <MenuItem onClick={() => signOut()}>
                  <ListItemIcon>
                    <LogoutIcon fontSize="small" />
                  </ListItemIcon>
                  <ListItemText>Sign Out</ListItemText>
                </MenuItem>
              </Menu>
            </>
          ) : (
            <>
              <Tooltip title="Profile">
                <IconButton
                  component={Link}
                  href="/profile"
                  size="small"
                  className={classes.action}
                  aria-label="Profile"
                >
                  <AccountCircleIcon />
                </IconButton>
              </Tooltip>
              <Button
                color="inherit"
                startIcon={<LoginIcon />}
                onClick={() => signIn("google")}
                className={classes.signIn}
              >
                Sign In
              </Button>
            </>
          )}
        </div>
      </div>

      {pickedBackup && (
        <RestoreBackupDialog
          open
          source={pickedBackup.name}
          backupVersion={pickedBackup.dataVersion}
          onConfirm={handleImportConfirm}
          onCancel={handleImportClose}
        />
      )}
      <nav>
        <Drawer
          open={mobileOpen}
          onClose={handleDrawerToggle}
          ModalProps={{ keepMounted: true }}
          className={classes.mobileOnly}
        >
          <div className={classes.drawerContainer}>
            <div className={classes.drawerLinks} onClick={handleDrawerToggle}>
              <Link
                className={`${classes.mainTitle} ${classes.linkItem}`}
                href="/dashboard"
              >
                Plenify
              </Link>
              <Divider />
              <Link className={classes.linkItem} href="/dashboard">
                Main
              </Link>

              <Link className={classes.linkItem} href="/transaction-list">
                List
              </Link>

              <Link className={classes.linkItem} href="/overview">
                Overview
              </Link>

              <Link className={classes.linkItem} href="/admin/add">
                Add
              </Link>

              <Link className={classes.linkItem} href="/admin/categories">
                Categories
              </Link>

              <Link className={classes.linkItem} href="/admin/accounts">
                Accounts
              </Link>

              <Link className={classes.linkItem} href="/admin/upload">
                Upload
              </Link>
              <Link
                className={classes.linkItem}
                href="#"
                onClick={(e) => {
                  e.preventDefault();
                  handleDownloadDb();
                }}
              >
                Backup DB
              </Link>
              <Link
                className={classes.linkItem}
                href="#"
                onClick={(e) => {
                  e.preventDefault();
                  handleImportClick();
                }}
              >
                Import DB
              </Link>
              <Divider className={classes.drawerDivider} />
              {session ? (
                <>
                   <Link className={classes.linkItem} href="/profile">
                    Profile
                  </Link>
                  <Link
                    className={classes.linkItem}
                    href="#"
                    onClick={(e) => {
                      e.preventDefault();
                      signOut();
                    }}
                  >
                    Sign Out
                  </Link>
                </>
              ) : (
                <>
                  <Link className={classes.linkItem} href="/profile">
                    Profile
                  </Link>
                  <Link
                    className={classes.linkItem}
                    href="#"
                    onClick={(e) => {
                      e.preventDefault();
                      signIn("google");
                    }}
                  >
                    Sign In
                  </Link>
                </>
              )}
            </div>
            <Divider className={classes.drawerDivider} />
            <ColorSchemeToggle />
          </div>
        </Drawer>
      </nav>
    </header>
  );
}
