import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import { EventEmitter } from 'events';

type AutoUpdaterMock = EventEmitter & {
  logger: unknown;
  autoDownload: boolean;
  checkForUpdates: jest.Mock<() => Promise<unknown>>;
  downloadUpdate: jest.Mock<() => Promise<unknown>>;
  quitAndInstall: jest.Mock<() => void>;
};

const autoUpdater = new EventEmitter() as AutoUpdaterMock;
autoUpdater.checkForUpdates = jest.fn<() => Promise<unknown>>();
autoUpdater.downloadUpdate = jest.fn<() => Promise<unknown>>();
autoUpdater.quitAndInstall = jest.fn<() => void>();

const isOnlineMock = jest.fn(() => true);
const showMessageBoxMock = jest.fn<(options: unknown) => Promise<{ response: number }>>();
const showErrorBoxMock = jest.fn<(title: string, content: string) => void>();

jest.unstable_mockModule('electron', () => ({
  dialog: { showMessageBox: showMessageBoxMock, showErrorBox: showErrorBoxMock },
  net: { isOnline: isOnlineMock }
}));

jest.unstable_mockModule('electron-updater', () => ({
  default: { autoUpdater }
}));

jest.unstable_mockModule('../../../shared/study.config', () => ({
  default: { contactEmail: 'study@example.com' }
}));

// Silences logging; no test asserts on it.
jest.unstable_mockModule('../../config/Logger', () => ({
  default: () => ({
    debug: jest.fn(),
    info: jest.fn(),
    error: jest.fn(),
    warn: jest.fn()
  })
}));

const { default: AppUpdaterService } = await import('../services/AppUpdaterService');

const INSTALL_FAILED_TITLE = 'Error during the update';
const MANUAL_FAILED_TITLE = 'Update failed';
const FIRST_CHECK_DELAY_MS = 2 * 60 * 1000;
const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;

// Like electron-updater, a failure is emitted as 'error' event and the returned promise rejects
function checkFindsUpdate(): void {
  autoUpdater.checkForUpdates.mockImplementation(async () => {
    autoUpdater.emit('update-available', { version: '9.9.9' });
    return { updateInfo: { version: '9.9.9' } };
  });
}

function checkFindsNoUpdate(): void {
  autoUpdater.checkForUpdates.mockImplementation(async () => {
    autoUpdater.emit('update-not-available', { version: '0.0.1' });
    return { updateInfo: { version: '0.0.1' } };
  });
}

function checkFails(): void {
  autoUpdater.checkForUpdates.mockImplementation(async () => {
    const error = new Error('net::ERR_INTERNET_DISCONNECTED');
    autoUpdater.emit('error', error);
    throw error;
  });
}

function downloadSucceeds(): void {
  autoUpdater.downloadUpdate.mockImplementation(async () => {
    autoUpdater.emit('update-downloaded', { version: '9.9.9' });
    return [];
  });
}

function downloadFails({ emitTwice = false } = {}): void {
  autoUpdater.downloadUpdate.mockImplementation(async () => {
    const error = new Error('sha512 checksum mismatch');
    autoUpdater.emit('error', error);
    // On macOS, a failed download is emitted twice
    if (emitTwice) autoUpdater.emit('error', error);
    throw error;
  });
}

function dialogAnswers(response: number): void {
  showMessageBoxMock.mockResolvedValue({ response });
}

async function flushPromises(): Promise<void> {
  for (let i = 0; i < 10; i++) {
    await Promise.resolve();
  }
}

// installUpdate() calls quitAndInstall in setImmediate
async function flushImmediate(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve));
}

function errorBoxTitles(): string[] {
  return showErrorBoxMock.mock.calls.map(([title]) => title);
}

let service: InstanceType<typeof AppUpdaterService>;
let trayUpdates: { label: string; enabled: boolean }[];

beforeEach(() => {
  autoUpdater.removeAllListeners();
  autoUpdater.checkForUpdates.mockReset();
  autoUpdater.downloadUpdate.mockReset();
  autoUpdater.quitAndInstall.mockReset();
  isOnlineMock.mockReset();
  isOnlineMock.mockReturnValue(true);
  showMessageBoxMock.mockReset();
  showErrorBoxMock.mockReset();
  // 'Close' / 'No' unless a test says otherwise
  dialogAnswers(1);

  service = new AppUpdaterService();
  trayUpdates = [];
  service.on('update-tray', (update) => trayUpdates.push(update));
});

afterEach(() => {
  jest.useRealTimers();
});

describe('background (silent) checks', () => {
  test('a failed check is only logged', async () => {
    checkFails();

    await service.checkForUpdates({ silent: true });

    expect(showErrorBoxMock).not.toHaveBeenCalled();
    expect(showMessageBoxMock).not.toHaveBeenCalled();
    expect(trayUpdates.at(-1)).toEqual({ label: 'Check for updates', enabled: true });
  });

  test('repeatedly failing checks never show a dialog', async () => {
    checkFails();

    for (let i = 0; i < 10; i++) {
      await service.checkForUpdates({ silent: true });
    }

    expect(showErrorBoxMock).not.toHaveBeenCalled();
  });

  test('does not check when offline', async () => {
    isOnlineMock.mockReturnValue(false);

    await service.checkForUpdates({ silent: true });

    expect(autoUpdater.checkForUpdates).not.toHaveBeenCalled();
    expect(showErrorBoxMock).not.toHaveBeenCalled();
  });

  test('downloads an available update without asking', async () => {
    checkFindsUpdate();
    downloadSucceeds();

    await service.checkForUpdates({ silent: true });

    expect(autoUpdater.downloadUpdate).toHaveBeenCalledTimes(1);
    expect(showMessageBoxMock).toHaveBeenCalledTimes(1);
    expect(showMessageBoxMock.mock.calls[0][0]).toMatchObject({
      title: 'Install PersonalAnalytics Updates'
    });
  });

  test('no update found shows no dialog', async () => {
    checkFindsNoUpdate();

    await service.checkForUpdates({ silent: true });

    expect(showMessageBoxMock).not.toHaveBeenCalled();
    expect(trayUpdates.at(-1)).toEqual({ label: 'Check for updates', enabled: true });
  });

  test('shows a dialog only after 3 failed downloads in a row', async () => {
    checkFindsUpdate();
    downloadFails();

    await service.checkForUpdates({ silent: true });
    await service.checkForUpdates({ silent: true });
    expect(showErrorBoxMock).not.toHaveBeenCalled();

    await service.checkForUpdates({ silent: true });
    expect(errorBoxTitles()).toEqual([INSTALL_FAILED_TITLE]);
  });

  test('the failed download count starts over after the dialog', async () => {
    checkFindsUpdate();
    downloadFails();

    for (let i = 0; i < 5; i++) {
      await service.checkForUpdates({ silent: true });
    }

    expect(showErrorBoxMock).toHaveBeenCalledTimes(1);

    await service.checkForUpdates({ silent: true });
    expect(showErrorBoxMock).toHaveBeenCalledTimes(2);
  });

  test('the failed download count resets when no update is found', async () => {
    downloadFails();

    checkFindsUpdate();
    await service.checkForUpdates({ silent: true });
    await service.checkForUpdates({ silent: true });

    checkFindsNoUpdate();
    await service.checkForUpdates({ silent: true });

    checkFindsUpdate();
    await service.checkForUpdates({ silent: true });
    await service.checkForUpdates({ silent: true });

    expect(showErrorBoxMock).not.toHaveBeenCalled();
  });

  test('a failed download reported twice (macOS) counts once', async () => {
    checkFindsUpdate();
    downloadFails({ emitTwice: true });

    await service.checkForUpdates({ silent: true });
    await service.checkForUpdates({ silent: true });
    expect(showErrorBoxMock).not.toHaveBeenCalled();

    await service.checkForUpdates({ silent: true });
    expect(showErrorBoxMock).toHaveBeenCalledTimes(1);
  });

  test('failed checks between failed downloads do not count', async () => {
    downloadFails();

    checkFindsUpdate();
    await service.checkForUpdates({ silent: true });
    checkFails();
    await service.checkForUpdates({ silent: true });
    checkFindsUpdate();
    await service.checkForUpdates({ silent: true });
    checkFails();
    await service.checkForUpdates({ silent: true });

    expect(showErrorBoxMock).not.toHaveBeenCalled();
  });

  test('resets the menu when the updater is inactive (not packaged)', async () => {
    autoUpdater.checkForUpdates.mockResolvedValue(null);

    await service.checkForUpdates({ silent: false });

    expect(trayUpdates.at(-1)).toEqual({ label: 'Check for updates', enabled: true });
    expect(showErrorBoxMock).not.toHaveBeenCalled();
  });
});

describe('manual checks', () => {
  test('shows the message right away when offline', async () => {
    isOnlineMock.mockReturnValue(false);

    await service.checkForUpdates({ silent: false });

    expect(autoUpdater.checkForUpdates).not.toHaveBeenCalled();
    expect(errorBoxTitles()).toEqual([MANUAL_FAILED_TITLE]);
    expect(showErrorBoxMock.mock.calls[0][1]).toContain('internet connection');
    expect(showErrorBoxMock.mock.calls[0][1]).toContain('study@example.com');
  });

  test('shows the message right away when the check fails', async () => {
    checkFails();

    await service.checkForUpdates({ silent: false });

    expect(errorBoxTitles()).toEqual([MANUAL_FAILED_TITLE]);
  });

  test('asks before downloading and shows the message when the download fails', async () => {
    checkFindsUpdate();
    downloadFails();
    dialogAnswers(0);

    await service.checkForUpdates({ silent: false });
    await flushPromises();

    expect(showMessageBoxMock.mock.calls[0][0]).toMatchObject({
      title: 'Found PersonalAnalytics Update'
    });
    expect(autoUpdater.downloadUpdate).toHaveBeenCalledTimes(1);
    expect(errorBoxTitles()).toEqual([MANUAL_FAILED_TITLE]);
  });

  test('shows the message once when a failed download is reported twice (macOS)', async () => {
    checkFindsUpdate();
    downloadFails({ emitTwice: true });
    dialogAnswers(0);

    await service.checkForUpdates({ silent: false });
    await flushPromises();

    expect(errorBoxTitles()).toEqual([MANUAL_FAILED_TITLE]);
  });

  test('does not download when the user declines', async () => {
    checkFindsUpdate();
    dialogAnswers(1);

    await service.checkForUpdates({ silent: false });
    await flushPromises();

    expect(autoUpdater.downloadUpdate).not.toHaveBeenCalled();
    expect(trayUpdates.at(-1)).toEqual({ label: 'Check for updates', enabled: true });
  });

  test('tells the user when the version is up-to-date', async () => {
    checkFindsNoUpdate();

    await service.checkForUpdates({ silent: false });

    expect(showMessageBoxMock.mock.calls[0][0]).toMatchObject({ title: 'No Updates' });
    expect(showErrorBoxMock).not.toHaveBeenCalled();
  });

  test('offers to install an already downloaded update while offline', async () => {
    checkFindsUpdate();
    downloadSucceeds();
    await service.checkForUpdates({ silent: true });
    await flushPromises();
    showMessageBoxMock.mockClear();
    isOnlineMock.mockReturnValue(false);

    await service.checkForUpdates({ silent: false });

    expect(showErrorBoxMock).not.toHaveBeenCalled();
    expect(showMessageBoxMock.mock.calls[0][0]).toMatchObject({
      title: 'PersonalAnalytics Update Available'
    });
  });
});

describe('installing', () => {
  async function downloadUpdate(): Promise<void> {
    checkFindsUpdate();
    downloadSucceeds();
    await service.checkForUpdates({ silent: true });
    await flushPromises();
  }

  test('installs when the user clicks "Install and restart"', async () => {
    dialogAnswers(0);

    await downloadUpdate();
    await flushImmediate();

    expect(autoUpdater.quitAndInstall).toHaveBeenCalledTimes(1);
  });

  test('shows the dialog right away when the installation fails', async () => {
    dialogAnswers(0);
    autoUpdater.quitAndInstall.mockImplementation(() => {
      autoUpdater.emit('error', new Error('Could not get code signature for running application'));
    });

    await downloadUpdate();
    await flushImmediate();

    expect(errorBoxTitles()).toEqual([INSTALL_FAILED_TITLE]);
  });

  test('does not install when the user clicks "Close"', async () => {
    dialogAnswers(1);

    await downloadUpdate();
    await flushImmediate();

    expect(autoUpdater.quitAndInstall).not.toHaveBeenCalled();
    expect(trayUpdates.at(-1)).toEqual({ label: 'Updates available', enabled: true });
  });

  test('a later background check offers the downloaded update again without checking', async () => {
    await downloadUpdate();
    showMessageBoxMock.mockClear();

    await service.checkForUpdates({ silent: true });

    expect(autoUpdater.checkForUpdates).toHaveBeenCalledTimes(1);
    expect(showMessageBoxMock.mock.calls[0][0]).toMatchObject({
      title: 'PersonalAnalytics Update Available'
    });
  });

  test('errors while no update step runs are only logged', async () => {
    await downloadUpdate();

    autoUpdater.emit('error', new Error('unrelated'));

    expect(showErrorBoxMock).not.toHaveBeenCalled();
  });
});

describe('scheduled checks', () => {
  test('checks first after 2 minutes, then every 4 hours, with one timer', async () => {
    jest.useFakeTimers();
    checkFindsNoUpdate();

    service.startScheduledUpdateChecks();
    expect(jest.getTimerCount()).toBe(1);

    jest.advanceTimersByTime(FIRST_CHECK_DELAY_MS - 1);
    expect(autoUpdater.checkForUpdates).not.toHaveBeenCalled();

    jest.advanceTimersByTime(1);
    expect(autoUpdater.checkForUpdates).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(1);

    jest.advanceTimersByTime(CHECK_INTERVAL_MS - 1);
    expect(autoUpdater.checkForUpdates).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(1);
    expect(autoUpdater.checkForUpdates).toHaveBeenCalledTimes(2);

    jest.advanceTimersByTime(CHECK_INTERVAL_MS);
    expect(autoUpdater.checkForUpdates).toHaveBeenCalledTimes(3);
    expect(jest.getTimerCount()).toBe(1);
  });

  test('a check that never finishes does not stop the schedule', async () => {
    jest.useFakeTimers();
    autoUpdater.checkForUpdates.mockReturnValue(new Promise(() => {}));

    service.startScheduledUpdateChecks();
    jest.advanceTimersByTime(FIRST_CHECK_DELAY_MS + CHECK_INTERVAL_MS);

    expect(autoUpdater.checkForUpdates).toHaveBeenCalledTimes(2);
  });

  test('scheduled checks are silent', async () => {
    jest.useFakeTimers();
    checkFails();

    service.startScheduledUpdateChecks();
    jest.advanceTimersByTime(FIRST_CHECK_DELAY_MS);
    await flushPromises();

    expect(autoUpdater.checkForUpdates).toHaveBeenCalledTimes(1);
    expect(showErrorBoxMock).not.toHaveBeenCalled();
  });

  test('starting the schedule twice keeps one timer', () => {
    jest.useFakeTimers();

    service.startScheduledUpdateChecks();
    service.startScheduledUpdateChecks();

    expect(jest.getTimerCount()).toBe(1);
  });
});
