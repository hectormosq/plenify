import { expect, Page } from "@playwright/test";
import { openSignedInProfile } from "./profileSession.js";

interface State {
  name: string;
  open: (page: Page) => Promise<void>;
}

export async function openDeleteMyData(page: Page) {
  await page.getByRole("button", { name: "Delete my data" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
}

export const typeTheConfirmationPhrase = (page: Page) =>
  page.getByRole("dialog").getByRole("textbox").fill("delete my data");

export const confirmTheDeletion = async (page: Page) => {
  await typeTheConfirmationPhrase(page);
  await page.getByRole("dialog").getByRole("button", { name: "Delete my data" }).click();
  await expect(page.getByRole("heading", { name: "Your data was deleted" })).toBeVisible();
};

export const DATA_DELETION_STATES: State[] = [
  {
    name: "delete confirmation signed in",
    open: async (page) => {
      await openSignedInProfile(page, null, "Local Changes (Push Needed)");
      await openDeleteMyData(page);
    },
  },
  {
    name: "delete confirmation of a Guest ready to confirm",
    open: async (page) => {
      await page.unrouteAll();
      await page.route("**/api/auth/session", (route) => route.fulfill({ json: {} }));
      await page.goto("/profile");
      await page.waitForLoadState("networkidle");
      await openDeleteMyData(page);
      await typeTheConfirmationPhrase(page);
    },
  },
  {
    name: "data deleted",
    open: async (page) => {
      await confirmTheDeletion(page);
    },
  },
];
