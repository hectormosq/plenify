/**
 * @jest-environment node
 */
import { driveService } from "./driveService";
import { plenifyService } from "./index";
import { restoreBackup } from "./legacyAccounts";
import { BackupVersionError, DATA_VERSION } from "./dataVersion";

jest.mock("./index", () => ({
  plenifyService: {
    exportDb: jest.fn(() => "[{},{}]"),
    getSetting: jest.fn(() => 1700000000000),
    setSetting: jest.fn(),
  },
}));

jest.mock("./legacyAccounts", () => ({ restoreBackup: jest.fn() }));

const fetchMock = jest.fn();
global.fetch = fetchMock;

const driveFile = (appProperties: Record<string, string>) => ({
  id: "file-1",
  modifiedTime: "2026-12-01T10:00:00Z",
  appProperties,
});

const respond = (body: unknown) => ({ ok: true, json: async () => body, text: async () => String(body) });

const uploadedMetadata = async (): Promise<{ appProperties: Record<string, string> }> => {
  const [, { body }] = fetchMock.mock.calls[0];
  return JSON.parse(await ((body as FormData).get("metadata") as Blob).text());
};

beforeEach(() => {
  fetchMock.mockReset();
  jest.mocked(restoreBackup).mockReset();
  jest.mocked(plenifyService.setSetting).mockReset();
});

describe("Uploading the Drive Backup", () => {
  it("records the data version it is written with", async () => {
    fetchMock.mockResolvedValue(respond({ id: "file-1" }));

    await driveService.uploadBackup("token", driveFile({ lastUpdated: "1", dataVersion: String(DATA_VERSION) }));

    expect((await uploadedMetadata()).appProperties.dataVersion).toBe(String(DATA_VERSION));
  });

  it.each([
    ["has no data version", {}],
    ["is of an older data version", { dataVersion: String(DATA_VERSION - 1) }],
  ])("replaces a Drive Backup that %s", async (_case, properties) => {
    fetchMock.mockResolvedValue(respond({ id: "file-1" }));

    await driveService.uploadBackup("token", driveFile({ lastUpdated: "1", ...properties }));

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("refuses to replace a Drive Backup of a newer data version", async () => {
    await expect(
      driveService.uploadBackup("token", driveFile({ lastUpdated: "1", dataVersion: String(DATA_VERSION + 1) }))
    ).rejects.toThrow(/newer version of Plenify.*before pushing/);

    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("Pulling the Drive Backup", () => {
  it("downloads it without applying it", async () => {
    fetchMock
      .mockResolvedValueOnce(respond({ files: [driveFile({ lastUpdated: "42" })] }))
      .mockResolvedValueOnce(respond("[{},{}]"));

    const backup = await driveService.downloadBackup("token", "file-1");

    expect(backup).toEqual({ content: "[{},{}]", lastUpdated: 42 });
    expect(restoreBackup).not.toHaveBeenCalled();
    expect(plenifyService.setSetting).not.toHaveBeenCalled();
  });

  it("applies a downloaded Backup with the user's confirmation and anchors to it", async () => {
    await driveService.restoreDownloadedBackup({ content: "[{},{}]", lastUpdated: 42 }, { olderVersionConfirmed: true });

    expect(restoreBackup).toHaveBeenCalledWith(plenifyService, "[{},{}]", { olderVersionConfirmed: true });
    expect(plenifyService.setSetting).toHaveBeenCalledWith("lastSyncedRemoteVersion", 42);
  });

  it("does not anchor to a Backup that could not be applied", async () => {
    jest.mocked(restoreBackup).mockRejectedValue(new BackupVersionError("newer", DATA_VERSION + 1));

    await expect(driveService.restoreDownloadedBackup({ content: "[{},{}]", lastUpdated: 42 })).rejects.toThrow(
      BackupVersionError
    );
    expect(plenifyService.setSetting).not.toHaveBeenCalled();
  });
});
