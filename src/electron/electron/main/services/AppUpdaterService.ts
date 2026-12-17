import getMainLogger from '../../config/Logger';
import { dialog, net } from 'electron';
import { EventEmitter } from 'events';
import updater from 'electron-updater';
import studyConfig from '../../../shared/study.config';

const { autoUpdater } = updater;

const LOG = getMainLogger('AutoUpdater');

// Delay the first check, as the network is often not ready yet right after login
const FIRST_CHECK_DELAY_MS = 2 * 60 * 1000;
const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;
// Failed background downloads in a row before the user is told about it
const MAX_FAILED_DOWNLOAD_ATTEMPTS = 3;

type UpdatePhase = 'idle' | 'checking' | 'downloading' | 'installing';

export default class AppUpdaterService extends EventEmitter {
  private checkForUpdatesTimeout: NodeJS.Timeout | undefined;
  private isSilentCheckForUpdates: boolean = false;
  private updateDownloaded: boolean = false;
  private failedDownloadAttempts: number = 0;
  private phase: UpdatePhase = 'idle';

  constructor() {
    super();
    autoUpdater.logger = LOG;
    autoUpdater.autoDownload = false;
    LOG.debug('AppUpdaterService constructor called');

    autoUpdater.on('checking-for-update', () => {
      LOG.info('Checking for update...');
    });

    autoUpdater.on('update-available', async (info) => {
      LOG.info(`Update available. Version: ${info.version}`);

      if (this.isSilentCheckForUpdates) {
        this.downloadUpdate();
        return;
      }
      const dialogResponse = await dialog.showMessageBox({
        type: 'info',
        title: 'Found PersonalAnalytics Update',
        message: 'New update available, do you want to download the update now?',
        defaultId: 0,
        cancelId: 1,
        buttons: ['Yes', 'No']
      });
      if (dialogResponse.response === 0) {
        this.downloadUpdate();
      } else {
        this.phase = 'idle';
        this.changeUpdaterMenu({ label: 'Check for updates', enabled: true });
      }
    });

    autoUpdater.on('error', (error) => {
      LOG.error(`Error in autoUpdater (phase: ${this.phase}): ${error}`);
      const failedPhase = this.phase;
      // No update step is running: either the same failure is reported a second time (on macOS,
      // a failed download emits 'error' twice) or an unrelated error, e.g. while quitting. Only log it.
      if (failedPhase === 'idle') return;
      this.phase = 'idle';
      this.changeUpdaterMenu({ label: 'Check for updates', enabled: true });

      if (failedPhase === 'installing') {
        this.showUpdateFailedDialog();
        return;
      }

      // The user started this check and waits for the result
      if (!this.isSilentCheckForUpdates) {
        this.showManualUpdateFailedDialog();
        return;
      }

      // Background downloads are only reported if they fail repeatedly. Failed background
      // checks (mostly no internet connection) are only logged, the next scheduled check retries.
      if (failedPhase === 'downloading') {
        this.failedDownloadAttempts++;
        if (this.failedDownloadAttempts >= MAX_FAILED_DOWNLOAD_ATTEMPTS) {
          this.failedDownloadAttempts = 0;
          this.showUpdateFailedDialog();
        }
      }
    });

    autoUpdater.on('update-not-available', () => {
      LOG.info('Update not available.');
      this.phase = 'idle';
      this.failedDownloadAttempts = 0;
      this.changeUpdaterMenu({ label: 'Check for updates', enabled: true });
      if (this.isSilentCheckForUpdates) return;
      dialog.showMessageBox({
        title: 'No Updates',
        message: 'Current PersonalAnalytics version is up-to-date.'
      });
    });

    autoUpdater.on('update-downloaded', async () => {
      LOG.info('Update downloaded');
      this.phase = 'idle';
      this.failedDownloadAttempts = 0;
      this.updateDownloaded = true;
      this.changeUpdaterMenu({ label: 'Updates available', enabled: true });
      const dialogResponse = await dialog.showMessageBox({
        title: 'Install PersonalAnalytics Updates',
        message: 'Updates are ready to be installed.',
        defaultId: 0,
        cancelId: 1,
        buttons: ['Install and restart', 'Close']
      });
      if (dialogResponse.response === 0) {
        this.installUpdate();
      } else {
        this.changeUpdaterMenu({ label: 'Updates available', enabled: true });
      }
    });
  }

  /**
   * Checks for updates in the background: first shortly after the start, then every few hours.
   * Uses a single timeout that schedules the next check, so only one timer exists at a time.
   */
  public startScheduledUpdateChecks(): void {
    LOG.info('startScheduledUpdateChecks called, scheduling update checks...');
    this.scheduleNextCheck(FIRST_CHECK_DELAY_MS);
  }

  public async checkForUpdates({ silent }: { silent: boolean }): Promise<void> {
    this.isSilentCheckForUpdates = silent;
    try {
      // Installing an already downloaded update needs no internet connection
      if (!this.updateDownloaded && !net.isOnline()) {
        LOG.info('No internet connection, skipping check for updates.');
        if (!silent) {
          this.showManualUpdateFailedDialog();
        }
        return;
      }

      this.changeUpdaterMenu({ label: 'Checking for updates...', enabled: false });
      if (this.updateDownloaded) {
        const dialogResponse = await dialog.showMessageBox({
          title: 'PersonalAnalytics Update Available',
          message: 'New updates are available and ready to be installed.',
          defaultId: 0,
          cancelId: 1,
          buttons: ['Install and restart', 'Close']
        });
        if (dialogResponse.response === 0) {
          this.installUpdate();
        } else {
          this.changeUpdaterMenu({ label: 'Updates available', enabled: true });
        }
      } else {
        this.phase = 'checking';
        const result = await autoUpdater.checkForUpdates();
        // null means the updater is inactive (e.g. not packaged) and no event will follow
        if (result === null) {
          LOG.info('Updater is not active, skipping check for updates.');
          this.phase = 'idle';
          this.changeUpdaterMenu({ label: 'Check for updates', enabled: true });
        }
      }
    } catch (e) {
      // Errors of autoUpdater are also emitted as 'error' events and handled there
      LOG.error(e);
    }
  }

  private scheduleNextCheck(delayMs: number): void {
    if (this.checkForUpdatesTimeout) {
      clearTimeout(this.checkForUpdatesTimeout);
    }
    this.checkForUpdatesTimeout = setTimeout(() => {
      // Schedule the next check first, so a hanging check never stops the schedule
      this.scheduleNextCheck(CHECK_INTERVAL_MS);
      this.checkForUpdates({ silent: true });
    }, delayMs);
  }

  private downloadUpdate(): void {
    this.phase = 'downloading';
    // Errors are also emitted as 'error' events and handled there
    autoUpdater.downloadUpdate().catch((e) => LOG.error(e));
  }

  private installUpdate(): void {
    this.phase = 'installing';
    setImmediate(() => autoUpdater.quitAndInstall());
  }

  private showUpdateFailedDialog(): void {
    dialog.showErrorBox(
      'Error during the update',
      `PersonalAnalytics couldn't be updated. Please try again later or contact us at ${studyConfig.contactEmail}`
    );
  }

  private showManualUpdateFailedDialog(): void {
    dialog.showErrorBox(
      'Update failed',
      `PersonalAnalytics couldn't be updated. Please check your internet connection and try again. If the problem persists, contact us at ${studyConfig.contactEmail}`
    );
  }

  private changeUpdaterMenu({ label, enabled }: { label: string; enabled: boolean }): void {
    this.emit('update-tray', { label, enabled });
  }
}
