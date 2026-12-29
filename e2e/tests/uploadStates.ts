import { expect, Page } from "@playwright/test";
import { excludePart, fillPart, openCategoryOptions } from "./transactionStates.js";

interface State {
  name: string;
  open: (page: Page) => Promise<void>;
}

const dataRows = (days: number[]) =>
  days.map((day) => `${String(day).padStart(2, "0")}/01/2026,Invented purchase ${day},-${day}.50`);

const statement = (rows: string[]) => ["Date,Description,Amount", ...rows].join("\n");

const STATEMENT = statement([
  "01/01/2026,Invented salary,1500.00",
  ...dataRows([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]),
  "not a date,Invented undated purchase,-4.20",
  "14/01/2026,Invented unpriced purchase,unknown",
]);
const FIRST_DATE = "01/01/2026";

async function pickFile(page: Page, content: string, name = "invented-statement.csv") {
  await page.goto("/admin/upload");
  await page.waitForLoadState("networkidle");
  await page.locator('main input[type="file"]').setInputFiles({ name, mimeType: "text/csv", buffer: Buffer.from(content) });
}

async function openParser(page: Page, content: string) {
  await pickFile(page, content);
  await expect(page.getByRole("table")).toBeVisible();
}

async function chooseStartingRow(page: Page, firstDate = FIRST_DATE) {
  await page.getByRole("cell", { name: firstDate }).click();
}

async function mapColumns(page: Page) {
  for (const [column, field] of ["date", "description", "amount"].entries()) {
    await page.locator(`select[name="column-${column}"]`).selectOption(field);
  }
}

async function openMappedParser(page: Page, content: string, firstDate = FIRST_DATE) {
  await openParser(page, content);
  await chooseStartingRow(page, firstDate);
  await mapColumns(page);
}

async function openReview(page: Page, content = STATEMENT, firstDate = FIRST_DATE) {
  await pickFile(page, content);
  const startOver = page.getByRole("button", { name: "Start over" });
  await expect(startOver.or(page.getByRole("table"))).toBeVisible();
  if (await startOver.isVisible()) await startOver.click();
  await chooseStartingRow(page, firstDate);
  await mapColumns(page);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText(/^Row \d+ of/)).toBeVisible();
}

const search = (page: Page) => page.getByPlaceholder("Filter queue (merchant, amount...)");

const openImportActions = (page: Page) => page.getByRole("button", { name: "Import actions" }).click();

const chooseImportAction = async (page: Page, action: string) => {
  await openImportActions(page);
  await page.getByRole("menuitem", { name: action }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
};

export const UPLOAD_PARSER_STATES: State[] = [
  {
    name: "upload a file that has no rows",
    open: async (page) => {
      await pickFile(page, "", "invented-empty.csv");
      await expect(page.getByText("has no rows to import")).toBeVisible();
    },
  },
  { name: "parser untouched", open: (page) => openParser(page, STATEMENT) },
  {
    name: "parser with a starting row and no columns",
    open: async (page) => {
      await openParser(page, STATEMENT);
      await chooseStartingRow(page);
      await expect(page.getByText("Select a column for Date")).toBeVisible();
    },
  },
  {
    name: "parser with mapped columns",
    open: async (page) => {
      await openMappedParser(page, STATEMENT);
      await expect(page.getByText("rows read as DDMMYYYY")).toBeVisible();
      await expect(page.getByRole("button", { name: "Change" })).toBeVisible();
    },
  },
  {
    name: "parser changing the Number format",
    open: async (page) => {
      await openMappedParser(page, STATEMENT);
      await page.getByRole("button", { name: "Change" }).click();
      await expect(page.getByRole("button", { name: /decimal comma/ })).toBeVisible();
    },
  },
  {
    name: "parser with a Date format that reads nothing",
    open: async (page) => {
      await openMappedParser(page, STATEMENT);
      await expect(page.getByText("rows read as DDMMYYYY")).toBeVisible();
      await page.locator('select[name="dateFormat"]').selectOption("YYYYMMDD");
      await expect(page.getByText("No date can be read")).toBeVisible();
    },
  },
  {
    name: "parser with an ambiguous Number format",
    open: async (page) => {
      await openMappedParser(page, statement(['01/01/2026,Invented rent,"-1,234"']));
      await expect(page.getByText("Which amount is it?")).toBeVisible();
    },
  },
  {
    name: "parser with two Number formats",
    open: async (page) => {
      await openMappedParser(
        page,
        statement(['01/01/2026,Invented rent,"-1.234,56"', '02/01/2026,Invented car,"-2,345.67"']),
      );
      await expect(page.getByText("writes amounts in two ways")).toBeVisible();
      const reading = page.getByRole("button", { name: /^Like -1\.234,56/ });
      await reading.click();
      await expect(reading).toHaveAttribute("aria-pressed", "true");
    },
  },
];

export const UPLOAD_REVIEW_STATES: State[] = [
  { name: "review", open: (page) => openReview(page) },
  {
    name: "review with a focused search",
    open: async (page) => {
      await openReview(page);
      await search(page).fill("purchase");
      await expect(page.getByRole("button", { name: /Invented salary/ })).toBeHidden();
    },
  },
  {
    name: "review with a search that matches nothing",
    open: async (page) => {
      await openReview(page);
      await search(page).fill("nothing like this");
      await expect(page.getByText("No transactions match.")).toBeVisible();
    },
  },
  {
    name: "review on the second page of the queue",
    open: async (page) => {
      await openReview(page);
      await page.getByRole("button", { name: "Go to page 2" }).click();
      await expect(page.getByText("Invalid date")).toBeVisible();
    },
  },
  {
    name: "review with the sort options",
    open: async (page) => {
      await openReview(page);
      await page.getByRole("combobox").filter({ hasText: "File order" }).click();
      await expect(page.getByRole("listbox")).toBeVisible();
    },
  },
  {
    name: "review with focused notes and the Category options open",
    open: async (page) => {
      await openReview(page);
      await page.getByPlaceholder("Add notes...").fill("Invented note");
      await openCategoryOptions(page);
      await expect(page.getByRole("option", { name: "Food" })).toBeVisible();
    },
  },
  {
    name: "review of an unreadable row",
    open: async (page) => {
      await openReview(page);
      await search(page).fill("unpriced");
      await page.getByRole("button", { name: /Invented unpriced purchase/ }).click();
      await expect(page.getByText("Invalid amount")).toBeVisible();
      await search(page).fill("");
    },
  },
  {
    name: "review of a row marked Excluded",
    open: async (page) => {
      await openReview(page);
      const excluded = page.getByRole("button", { name: "Excluded" });
      await excluded.click();
      await expect(excluded).toHaveAttribute("aria-pressed", "true");
    },
  },
  {
    name: "review of a split row",
    open: async (page) => {
      await openReview(page);
      await page.getByRole("button", { name: "Split", exact: true }).click();
      await fillPart(page, 1, "1000");
      await fillPart(page, 2, "400");
      await excludePart(page, 2);
      await expect(page.getByRole("button", { name: "Save & Next" })).toBeDisabled();
    },
  },
  {
    name: "review with the import actions",
    open: async (page) => {
      await openReview(page);
      await openImportActions(page);
      await expect(page.getByRole("menu")).toBeVisible();
    },
  },
  {
    name: "review finish dialog",
    open: async (page) => {
      await openReview(page);
      await chooseImportAction(page, "Finish import");
    },
  },
  {
    name: "review with a saved and a skipped row",
    open: async (page) => {
      await openReview(page);
      await page.getByRole("button", { name: "Save & Next" }).click();
      await page.getByRole("button", { name: "Skip", exact: true }).click();
      await expect(page.getByRole("tab", { name: "Skipped 1" })).toBeVisible();
    },
  },
  {
    name: "upload with an unfinished import to resume",
    open: async (page) => {
      await page.goto("/admin/upload");
      await expect(page.getByText("Resume an unfinished import")).toBeVisible();
    },
  },
  {
    name: "parser matching an unfinished import",
    open: async (page) => {
      await pickFile(page, STATEMENT);
      await expect(page.getByText("This file matches an unfinished import")).toBeVisible();
    },
  },
  {
    name: "review discard dialog",
    open: async (page) => {
      await pickFile(page, STATEMENT);
      await page.getByRole("button", { name: "Resume" }).click();
      await expect(page.getByText(/^Row \d+ of/)).toBeVisible();
      await chooseImportAction(page, "Discard import…");
    },
  },
  {
    name: "parser with a file already uploaded",
    open: async (page) => {
      await openReview(page, statement(dataRows([21])), "21/01/2026");
      await page.getByRole("button", { name: "Save & Next" }).click();
      await page.getByRole("button", { name: "Finish", exact: true }).click();
      await page.waitForURL((url) => !url.pathname.startsWith("/admin/upload"));
      await openMappedParser(page, statement(dataRows([21])), "21/01/2026");
      await expect(page.getByText("This file was already uploaded")).toBeVisible();
    },
  },
  {
    name: "review of a row already uploaded",
    open: async (page) => {
      await openReview(page, statement(dataRows([21, 22])), "21/01/2026");
      await page.getByRole("button", { name: /Invented purchase 21/ }).click();
      await expect(page.getByText("This row was already uploaded")).toBeVisible();
    },
  },
];
