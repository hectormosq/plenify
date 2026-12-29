import { expect, Page } from "@playwright/test";

const DRIVE_MODIFIED = "2026-03-02T10:00:00Z";
export const CURRENT_DATA_VERSION = 10;
const NEWER_DATA_VERSION = 999;

interface DriveBackup {
  lastUpdated: number;
  dataVersion?: number;
}

async function signInToInventedDrive(page: Page, backup: DriveBackup | null) {
  await page.route("**/api/auth/session", (route) =>
    route.fulfill({
      json: {
        user: { name: "Ada Example", email: "ada@example.com" },
        accessToken: "invented-token",
        expires: "2099-01-01T00:00:00Z",
      },
    }),
  );
  await page.route("https://www.googleapis.com/**", (route) => {
    if (route.request().url().includes("alt=media")) {
      return route.fulfill({ body: JSON.stringify([{ transactions: {}, categories: {}, transactionCategories: {} }, { dataVersion: CURRENT_DATA_VERSION }]) });
    }
    const file = backup && {
      id: "invented-backup",
      modifiedTime: DRIVE_MODIFIED,
      appProperties: {
        lastUpdated: String(backup.lastUpdated),
        ...(backup.dataVersion ? { dataVersion: String(backup.dataVersion) } : {}),
      },
    };
    return route.fulfill({ json: { files: file ? [file] : [] } });
  });
}

export const openSignedInProfile = async (page: Page, backup: DriveBackup | null, status: string) => {
  await page.unrouteAll();
  await signInToInventedDrive(page, backup);
  await page.goto("/profile");
  await expect(page.getByText(status)).toBeVisible();
};

export const newerDriveBackup: DriveBackup = { lastUpdated: 9_999_999_999_999, dataVersion: NEWER_DATA_VERSION };
