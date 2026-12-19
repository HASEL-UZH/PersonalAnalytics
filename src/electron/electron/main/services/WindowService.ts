import { app, BrowserWindow, clipboard, dialog, Menu, nativeImage, nativeTheme, screen, shell, Tray } from 'electron'
import getMainLogger from '../../config/Logger'
import AppUpdaterService from './AppUpdaterService'
import { is } from './utils/helpers'
import path from 'path'
import MenuItemConstructorOptions = Electron.MenuItemConstructorOptions
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import studyConfig from '../../../shared/study.config'
import { DataExportFormat } from '../../../shared/DataExportFormat.enum'
import { UsageDataService } from './UsageDataService'
import { UsageDataEventType } from '../../enums/UsageDataEventType.enum'
import { Settings } from '../entities/Settings'

const LOG = getMainLogger('WindowService')

/** What the retrospection opens on: a month's monthly view and/or a week's badge. */
export interface RetrospectionWindowView {
  month?: string
  week?: string
}

export class WindowService {
  private readonly appUpdaterService: AppUpdaterService
  private tray: Tray | null = null
  private trayMenu: Menu | null = null
  private experienceSamplingWindow: BrowserWindow | null = null
  private dailySurveyWindow: BrowserWindow | null = null
  private onboardingWindow: BrowserWindow | null = null
  private dataExportWindow: BrowserWindow | null = null
  private settingsWindow: BrowserWindow | null = null
  private retrospectionWindow: BrowserWindow | null = null
  // TODO: temporary, for testing the weekly badge notification (dev mode only); remove later.
  private showWeeklyBadgeNotification: (() => Promise<void>) | null = null

  private hasOpenedDataExportUrl: boolean = false;
  private hasRevealedDataEportFolder: boolean = false;

  constructor(appUpdaterService: AppUpdaterService) {
    LOG.debug('WindowService constructor called')

    this.appUpdaterService = appUpdaterService
    this.appUpdaterService.on(
      'update-tray',
      ({ label, enabled }: { label: string; enabled: boolean }) => {
        this.updateTray(label, enabled)
      }
    )
    if (is.macOS) {
      this.configureMacOSApplicationWindows()
    } else if (!is.dev) {
      Menu.setApplicationMenu(null)
    }
  }

  private configureMacOSApplicationWindows(): void {
    // Normal windows temporarily turn the tray app into a foreground macOS app.
    app.on('browser-window-created', (_event, window) => {
      if (window.isAlwaysOnTop()) return

      window.on('show', () => {
        app.setActivationPolicy('regular')
        app.show()
        app.focus({ steal: true })
        void app.dock.show()
          .then(() => {
            app.focus({ steal: true })
            if (!window.isDestroyed()) window.focus()
          })
          .catch((error) => LOG.error('Could not activate application window', error))
      })

      window.on('closed', () => this.hideDockIfNoApplicationWindows())
    })
  }

  private async updateMacOSApplicationMenu(): Promise<void> {
    const settings: Settings | null = await Settings.findOne({ where: { onlyOneEntityShouldExist: 1 } })
    const showSelfReportMenu = this.shouldShowSelfReportMenu(settings)
    const applicationMenuTemplate: MenuItemConstructorOptions[] = [
      {
        label: 'PersonalAnalytics',
        submenu: [
          { role: 'about', label: 'About PersonalAnalytics' },
          { type: 'separator' },
          ...(studyConfig.enableRetrospection ?? true
            ? [{ label: 'Retrospection', click: () => this.focusOrCreateRetrospectionWindow() }]
            : []),
          ...(showSelfReportMenu
            ? [{ label: 'Add Self-Reflection', click: () => this.createExperienceSamplingWindow(true) }]
            : []),
          { label: 'Settings', click: () => this.createSettingsWindow() },
          { type: 'separator' },
          { role: 'services' },
          { type: 'separator' },
          { role: 'hide', label: 'Hide PersonalAnalytics' },
          { role: 'hideOthers' },
          { role: 'unhide' },
          { type: 'separator' },
          { role: 'quit', label: 'Quit PersonalAnalytics' }
        ]
      },
      ...(is.dev ? [{ role: 'viewMenu' as const }] : []),
      { role: 'windowMenu' }
    ]
    Menu.setApplicationMenu(Menu.buildFromTemplate(applicationMenuTemplate))
  }

  private shouldShowSelfReportMenu(settings: Settings | null): boolean {
    const es = studyConfig.trackers.experienceSamplingTracker
    const allowDisable = es.allowUserToDisable ?? true
    return es.enabled === true &&
      (!allowDisable || (settings?.userDisabledExperienceSampling ?? 0) === 0)
  }

  private hideDockIfNoApplicationWindows(): void {
    const hasApplicationWindow = BrowserWindow.getAllWindows().some(
      (window) => !window.isDestroyed() && !window.isAlwaysOnTop()
    )
    if (!hasApplicationWindow) app.dock.hide()
  }

  public async init(): Promise<void> {
    await this.createTray()
  }

  public async createExperienceSamplingWindow(isManuallyTriggered: boolean = false) {
    if (studyConfig.trackers.experienceSamplingTracker.questions.length === 0) {
      LOG.warn('No experience sampling questions configured; not opening popup')
      return
    }

    if (this.experienceSamplingWindow) {
      this.experienceSamplingWindow.close()
      this.experienceSamplingWindow = null
    }

    const usageDataEvent = isManuallyTriggered
      ? UsageDataEventType.ExperienceSamplingManuallyOpened
      : UsageDataEventType.ExperienceSamplingAutomaticallyOpened
    UsageDataService.createNewUsageDataEvent(usageDataEvent)

    const __filename = fileURLToPath(import.meta.url)
    const __dirname = dirname(__filename)
    const preload = join(__dirname, '../preload/index.mjs')

    const { width } = screen.getPrimaryDisplay().workAreaSize
    const windowPadding = 20
    const windowWidth = 500
    const windowHeight = 185

    this.experienceSamplingWindow = new BrowserWindow({
      width: windowWidth,
      height: windowHeight,
      x: width - windowWidth - windowPadding,
      y: 20 + windowPadding * 2,
      show: false,
      opacity: 0,
      frame: false,
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#1f2937' : '#ffffff',
      alwaysOnTop: true,
      visualEffectState: 'inactive',
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      resizable: false,
      acceptFirstMouse: true,
      title: 'PersonalAnalytics: Self-Reflection',
      webPreferences: {
        preload
      }
    })

    const trigger = isManuallyTriggered ? 'manual' : 'auto';
    if (process.env.VITE_DEV_SERVER_URL) {
      await this.experienceSamplingWindow.loadURL(
        process.env.VITE_DEV_SERVER_URL + `?trigger=${trigger}#experience-sampling`
      )
    } else {
      await this.experienceSamplingWindow.loadFile(path.join(process.env.DIST, 'index.html'), {
        hash: 'experience-sampling',
        query: { trigger }
      })
    }

    this.experienceSamplingWindow.setVisibleOnAllWorkspaces(true)
    let opacity = 0
    const interval = setInterval(() => {
      if (opacity >= 1) clearInterval(interval)
      this.experienceSamplingWindow?.setOpacity(opacity)
      opacity += 0.1
    }, 10)
    this.experienceSamplingWindow.showInactive()

    this.experienceSamplingWindow.on('close', () => {
      this.experienceSamplingWindow = null
    })
  }

  public resizeExperienceSamplingWindow(height: number) {
    if (this.experienceSamplingWindow) {
      const minHeight = 120
      const { height: screenHeight } = screen.getPrimaryDisplay().workAreaSize
      const maxHeight = Math.min(Math.round(screenHeight * 0.85), 900)
      const clamped = Math.max(minHeight, Math.min(maxHeight, height))
      this.experienceSamplingWindow.setContentSize(500, clamped)
    }
  }

  public closeExperienceSamplingWindow(skippedExperienceSampling: boolean) {
    const usageDataEvent = skippedExperienceSampling
      ? UsageDataEventType.ExperienceSamplingSkipped
      : UsageDataEventType.ExperienceSamplingAnswered
    UsageDataService.createNewUsageDataEvent(usageDataEvent)

    if (this.experienceSamplingWindow) {
      this.experienceSamplingWindow.close()
      this.experienceSamplingWindow = null
    }
  }

  public async createDailySurveyWindow(samplingType: string, scheduledDate?: Date) {
    if (this.dailySurveyWindow) {
      this.dailySurveyWindow.close()
      this.dailySurveyWindow = null
    }

    UsageDataService.createNewUsageDataEvent(UsageDataEventType.DailySurveyOpened)

    const __filename = fileURLToPath(import.meta.url)
    const __dirname = dirname(__filename)
    const preload = join(__dirname, '../preload/index.mjs')

    const { width, height } = screen.getPrimaryDisplay().workAreaSize
    const windowWidth = 750
    const maxHeight = Math.min(Math.round(height * 0.85), 900)
    const windowHeight = Math.min(700, maxHeight)

    this.dailySurveyWindow = new BrowserWindow({
      width: windowWidth,
      height: windowHeight,
      x: Math.round((width - windowWidth) / 2),
      y: Math.round((height - windowHeight) / 2),
      show: false,
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#1f2937' : '#ffffff',
      alwaysOnTop: true,
      minimizable: true,
      maximizable: false,
      fullscreenable: false,
      resizable: false,
      acceptFirstMouse: true,
      title: 'PersonalAnalytics: Daily Survey',
      webPreferences: {
        preload
      }
    })

    const scheduledDateParam = scheduledDate ? `&scheduledDate=${scheduledDate.toISOString()}` : '';
    if (process.env.VITE_DEV_SERVER_URL) {
      await this.dailySurveyWindow.loadURL(
        process.env.VITE_DEV_SERVER_URL + `?samplingType=${samplingType}${scheduledDateParam}#daily-survey`
      )
    } else {
      await this.dailySurveyWindow.loadFile(path.join(process.env.DIST, 'index.html'), {
        hash: 'daily-survey',
        query: { samplingType, ...(scheduledDate ? { scheduledDate: scheduledDate.toISOString() } : {}) }
      })
    }

    this.dailySurveyWindow.show()

    this.dailySurveyWindow.on('close', () => {
      this.dailySurveyWindow = null
    })
  }

  public resizeDailySurveyWindow(height: number) {
    if (this.dailySurveyWindow) {
      const minHeight = 300
      const { height: screenHeight } = screen.getPrimaryDisplay().workAreaSize
      const maxHeight = Math.min(Math.round(screenHeight * 0.85), 900)
      const clamped = Math.max(minHeight, Math.min(maxHeight, height))
      this.dailySurveyWindow.setContentSize(750, clamped)
    }
  }

  public closeDailySurveyWindow(skipped: boolean, recordUsageDataEvent: boolean = true) {
    if (recordUsageDataEvent) {
      const usageDataEvent = skipped
        ? UsageDataEventType.DailySurveySkipped
        : UsageDataEventType.DailySurveyCompleted
      UsageDataService.createNewUsageDataEvent(usageDataEvent)
    }

    if (this.dailySurveyWindow) {
      this.dailySurveyWindow.close()
      this.dailySurveyWindow = null
    }
  }

  public async closeSettingsWindow() {
    if (this.settingsWindow) {
      this.settingsWindow?.close()
      this.settingsWindow = null
    }
  }

  public async createSettingsWindow() {
    this.closeSettingsWindow()

    const __filename = fileURLToPath(import.meta.url)
    const __dirname = dirname(__filename)
    const preload = join(__dirname, '../preload/index.mjs')
    this.settingsWindow = new BrowserWindow({
      width: 1000,
      height: 850,
      show: false,
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#1f2937' : '#ffffff',
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      resizable: false,
      title: 'PersonalAnalytics: Settings',
      webPreferences: {
        preload
      }
    })

    if (process.env.VITE_DEV_SERVER_URL) {
      await this.settingsWindow.loadURL(process.env.VITE_DEV_SERVER_URL + `#settings?isMacOS=${is.macOS}`)
    } else {
      await this.settingsWindow.loadFile(path.join(process.env.DIST, 'index.html'), {
        hash: `settings?isMacOS=${is.macOS}`
      })
    }

    this.settingsWindow.webContents.setWindowOpenHandler((details) => {
      shell.openExternal(details.url)
      return { action: 'deny' }
    })

    this.settingsWindow.show()

    this.settingsWindow.on('close', () => {
      this.settingsWindow = null
    })
  }

  public closeOnboardingWindow() {
    if (this.onboardingWindow) {
      this.onboardingWindow?.close()
      this.onboardingWindow = null
    }
  }

  public async createOnboardingWindow(goToStep?: string) {
    this.closeOnboardingWindow()

    const __filename = fileURLToPath(import.meta.url)
    const __dirname = dirname(__filename)
    const preload = join(__dirname, '../preload/index.mjs')
    this.onboardingWindow = new BrowserWindow({
      width: 800,
      height: 850,
      show: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      resizable: false,
      title: 'PersonalAnalytics: Onboarding',
      webPreferences: {
        preload
      }
    })

    if (process.env.VITE_DEV_SERVER_URL) {
      await this.onboardingWindow.loadURL(
        process.env.VITE_DEV_SERVER_URL +
        `#onboarding?isMacOS=${is.macOS}&goToStep=${goToStep ?? 'welcome'}`
      )
    } else {
      await this.onboardingWindow.loadFile(path.join(process.env.DIST, 'index.html'), {
        hash: `onboarding?isMacOS=${is.macOS}&goToStep=${goToStep ?? 'welcome'}`
      })
    }

    this.onboardingWindow.webContents.setWindowOpenHandler((details) => {
      shell.openExternal(details.url)
      return { action: 'deny' }
    })

    this.onboardingWindow.show()

    this.onboardingWindow.on('close', () => {
      this.onboardingWindow = null
    })
  }

  public closeDataExportWindow() {
    if (this.dataExportWindow) {
      this.dataExportWindow.close()
    }
  }

  /**
   * Opens the retrospection, or brings it to the front. With a `view`, it shows the monthly view of
   * a month (`YYYY-MM`) or reveals a week's badge (`week`: its Monday, `YYYY-MM-DD`); an open window
   * keeps its position and size and only reloads. Each opening is logged as usage data, with who
   * opened it: `scheduled` (the end of the workday) or the user, directly or from a notification.
   */
  public async focusOrCreateRetrospectionWindow(
    view: RetrospectionWindowView = {},
    openedBy: 'user' | 'notification' | 'scheduled' = 'user'
  ): Promise<void> {
    const target = view.week ? `week=${view.week}` : view.month ? `month=${view.month}` : null
    UsageDataService.createNewUsageDataEvent(
      UsageDataEventType.RetrospectionOpened,
      target ? `${openedBy}:${target}` : openedBy
    ).catch((error) => LOG.error('Error logging the retrospection opening', error))

    const window = this.retrospectionWindow
    if (!window) {
      await this.createRetrospectionWindow(view)
      return
    }
    if (window.isMinimized()) {
      window.restore()
    }
    window.show()
    window.focus()
    if (target) {
      await this.loadRetrospectionPage(window, view)
    }
  }

  /** TODO: temporary, for testing: the dev mode tray item shows the weekly badge notification now. */
  public setWeeklyBadgeNotificationTrigger(trigger: () => Promise<void>): void {
    this.showWeeklyBadgeNotification = trigger
  }

  public closeRetrospectionWindow() {
    if (this.retrospectionWindow) {
      this.retrospectionWindow.close()
      this.retrospectionWindow = null
    }
  }

  /** Loads the retrospection page, on the monthly view of a month or revealing a week's badge. */
  private async loadRetrospectionPage(
    window: BrowserWindow,
    view: RetrospectionWindowView = {}
  ): Promise<void> {
    const query = view.week
      ? `?week=${view.week}${view.month ? `&month=${view.month}` : ''}`
      : view.month
        ? `?month=${view.month}`
        : ''
    const hash = `retrospection${query}`
    if (process.env.VITE_DEV_SERVER_URL) {
      await window.loadURL(`${process.env.VITE_DEV_SERVER_URL}#${hash}`)
    } else {
      await window.loadFile(path.join(process.env.DIST, 'index.html'), { hash })
    }
  }

  private async createRetrospectionWindow(view: RetrospectionWindowView = {}) {
    this.closeRetrospectionWindow()

    const __filename = fileURLToPath(import.meta.url)
    const __dirname = dirname(__filename)
    const preload = join(__dirname, '../preload/index.mjs')

    this.retrospectionWindow = new BrowserWindow({
      width: 1120,
      height: 850,
      minWidth: 800,
      minHeight: 720,
      show: false,
      minimizable: true,
      maximizable: true,
      fullscreenable: false,
      resizable: true,
      title: 'PersonalAnalytics: Retrospection',
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#1f2937' : '#ffffff',
      webPreferences: {
        preload
      }
    })

    const window = this.retrospectionWindow
    window.on('close', () => {
      if (this.retrospectionWindow === window) this.retrospectionWindow = null
    })
    // Show right away: the page requests its data while it loads, and building it (e.g. three
    // months for the monthly view) keeps the main process busy. Waiting for the load would keep
    // the window hidden until then instead of showing the page's loading state.
    window.show()

    await this.loadRetrospectionPage(window, view)
  }

  private destroyDataExportWindow() {
    if (this.dataExportWindow) {
      this.dataExportWindow.destroy()
      this.dataExportWindow = null
    }
  }

  public async createDataExportWindow() {
    this.destroyDataExportWindow()

    const __filename = fileURLToPath(import.meta.url)
    const __dirname = dirname(__filename)
    const preload = join(__dirname, '../preload/index.mjs')
    this.dataExportWindow = new BrowserWindow({
      width: 1280,
      height: 850,
      show: false,
      minimizable: true,
      maximizable: true,
      minWidth: 1280,
      minHeight: 850,
      fullscreenable: false,
      resizable: true,
      title: 'PersonalAnalytics: Data Export',
      webPreferences: {
        preload
      }
    })

    if (process.env.VITE_DEV_SERVER_URL) {
      await this.dataExportWindow.loadURL(process.env.VITE_DEV_SERVER_URL + `#data-export`)
    } else {
      await this.dataExportWindow.loadFile(path.join(process.env.DIST, 'index.html'), {
        hash: `data-export?isMacOS`
      })
    }

    this.dataExportWindow.webContents.setWindowOpenHandler((details) => {
      shell.openExternal(details.url)
      return { action: 'deny' }
    })

    this.dataExportWindow.show()

    this.dataExportWindow.on('close', async (event) => {
      event.preventDefault() // prevents the window from closing 

      const seemsToHaveCompletedExport = this.hasOpenedDataExportUrl && this.hasRevealedDataEportFolder
      if (!seemsToHaveCompletedExport && studyConfig.dataExportFormat != DataExportFormat.ExportToDDL) {
        const result = await dialog.showMessageBox({
          type: 'warning',
          buttons: ['Continue with data export', 'Close Anyway'],
          defaultId: 0,
          cancelId: 0,
          title: 'Complete Data Export',
          message: 'It seems that you have not completed the data export process.',
          detail: 'Please make sure you completed all the steps in this window, including manually uploading the exported data file. Do you want to close the window anyway?'
        })

        if (result.response === 0) {
          LOG.info('User chose to continue with data export, return...')
          return
        }
      }

      LOG.info('User chose to close data export window, closing...')
      this.destroyDataExportWindow()

      // reset flags for next time
      this.hasOpenedDataExportUrl = false
      this.hasRevealedDataEportFolder = false
    })
  }

  public showItemInFolder(path: string): void {
    this.hasRevealedDataEportFolder = true
    shell.showItemInFolder(path)
  }

  public popUpTrayContextMenu(): void {
    if (this.tray) {
      this.tray.popUpContextMenu(this.trayMenu ?? undefined)
    }
  }

  public async openExternal(): Promise<void> {
    this.hasOpenedDataExportUrl = true
    shell.openExternal(studyConfig.uploadUrl)
  }

  public async updateTray(
    updaterLabel: string = 'Check for updates',
    updaterMenuEnabled: boolean = false
  ): Promise<void> {
    if (!this.tray) return
    LOG.debug('Updating tray')
    const menuTemplate: MenuItemConstructorOptions[] = await this.getTrayMenuTemplate()
    const updaterMenuItem = menuTemplate.find((item) => item.id === 'check-for-updates')
    if (updaterMenuItem) {
      updaterMenuItem.label = updaterLabel
      updaterMenuItem.enabled = updaterMenuEnabled
    }

    this.trayMenu = Menu.buildFromTemplate(menuTemplate)
    if (is.macOS) {
      await this.updateMacOSApplicationMenu()
    }
    // macOS with retrospection enabled: leave the context menu unset — setContextMenu would
    // swallow click events, so a click opens the retrospection and right-click shows the menu.
    if (!(is.macOS && (studyConfig.enableRetrospection ?? true))) {
      this.tray.setContextMenu(this.trayMenu)
    }
    this.tray.setToolTip(`${is.dev ? '[DEV MODE] ' : ''}Personal Analytics is running...\n\nYou are participating in: ${studyConfig.name}`)

    await this.updateJumpList()
  }

  public async updateJumpList(): Promise<void> {
    if (!is.windows) {
      return
    }

    const settings: Settings | null = await Settings.findOne({ where: { onlyOneEntityShouldExist: 1 } })
    const es = studyConfig.trackers.experienceSamplingTracker
    const allowDisable = es.allowUserToDisable ?? true
    const showSelfReflection =
      es.enabled === true &&
      (!allowDisable || (settings?.userDisabledExperienceSampling ?? 0) === 0)

    // In dev, process.execPath is the bare electron.exe binary, which needs the app path
    // as its first argument or it just shows Electron's own "no app loaded" screen.
    const jumpListArgs = (flag: string): string => is.dev ? `"${app.getAppPath()}" ${flag}` : flag

    const items: Electron.JumpListItem[] = []

    if (studyConfig.enableRetrospection ?? true) {
      items.push({
        type: 'task',
        title: 'Retrospection',
        description: 'Open the retrospection window',
        program: process.execPath,
        args: jumpListArgs('--jumplist-retrospection'),
        iconPath: process.execPath,
        iconIndex: 0
      })
    }

    if (showSelfReflection) {
      items.push({
        type: 'task',
        title: 'Add Self-Reflection',
        description: 'Open the self-reflection pop-up',
        program: process.execPath,
        args: jumpListArgs('--jumplist-self-reflection'),
        iconPath: process.execPath,
        iconIndex: 0
      })
    }

    items.push({
      type: 'task',
      title: 'Settings',
      description: 'Open settings',
      program: process.execPath,
      args: jumpListArgs('--jumplist-settings'),
      iconPath: process.execPath,
      iconIndex: 0
    })

    app.setJumpList([{ type: 'tasks', items }])
  }

  private async createTray(): Promise<void> {
    LOG.debug('Creating tray')
    if (this.tray) {
      return
    }
    const iconToUse = is.macOS ? 'IconTemplate.png' : 'IconColored@2x.png'
    const appIcon = path.join(process.env.VITE_PUBLIC, iconToUse)
    const trayImage = nativeImage.createFromPath(appIcon)
    trayImage.setTemplateImage(true)
    this.tray = new Tray(trayImage)
    const retrospectionEnabled = studyConfig.enableRetrospection ?? true
    this.tray.on('click', () => {
      if (!retrospectionEnabled) {
        this.popUpTrayContextMenu()
      } else if (is.macOS) {
        // only fires on macOS since no context menu is set there (see updateTray)
        this.focusOrCreateRetrospectionWindow().catch((err) => LOG.error('Error opening retrospection from tray click', err))
      }
    })
    this.tray.on('double-click', () => {
      if (retrospectionEnabled) {
        this.focusOrCreateRetrospectionWindow().catch((err) => LOG.error('Error opening retrospection from tray double-click', err))
      }
    })
    this.tray.on('right-click', () => {
      this.popUpTrayContextMenu()
    })
    await this.updateTray()
  }

  private async getTrayMenuTemplate(): Promise<MenuItemConstructorOptions[]> {
    const settings: Settings | null = await Settings.findOne({ where: { onlyOneEntityShouldExist: 1 } })
    if (!settings) return []

    const showSelfReportMenu = this.shouldShowSelfReportMenu(settings);
    
    const trayMenuItems: MenuItemConstructorOptions[] = [
      ...(is.dev
        ? [{ label: '⚠ DEV MODE', enabled: false }, { type: 'separator' as const }]
        : []),
      { label: `Version ${app.getVersion()}`, enabled: false },
      {
        id: 'check-for-updates',
        label: 'Check for updates',
        enabled: false,
        click: () => this.appUpdaterService.checkForUpdates({ silent: false })
      },
      { type: 'separator' },
      {
        label: `Subject ID: ${settings.subjectId}`,
        enabled: false,
      },
      {
        label: 'Copy Subject Id',
        click: () => clipboard.writeText(settings.subjectId)
      },
      {
        label: `Days participated: ${settings.daysParticipated}`,
        enabled: false,
        visible: studyConfig.displayDaysParticipated
      },
      { type: 'separator' },
      {
        label: 'Add Self-Reflection',
        click: () => this.createExperienceSamplingWindow(true),
        visible: showSelfReportMenu
      },
      ...(studyConfig.trackers.dailySurveyTracker?.enabled
        ? studyConfig.trackers.dailySurveyTracker.surveys.map((survey) => ({
            label: `Answer ${survey.samplingType === 'morning' ? 'Start-of-Workday' : 'End-of-Workday'} Pop-Up`,
            click: () => this.createDailySurveyWindow(survey.samplingType),
          }))
        : []),
      {
        label: 'Retrospection',
        click: () => this.focusOrCreateRetrospectionWindow(),
        visible: studyConfig.enableRetrospection ?? true
      },
      {
        label: 'Settings',
        click: () => this.createSettingsWindow()
      },
      {
        label: '[DEV MODE] Onboarding',
        click: () => this.createOnboardingWindow(),
        visible: is.dev
      },
      {
        // TODO: temporary, for testing the weekly badge notification; remove later.
        label: '[DEV MODE] Show Weekly Badge Notification',
        click: (): void => {
          this.showWeeklyBadgeNotification?.().catch((error) =>
            LOG.error('Error showing the weekly badge notification', error)
          )
        },
        visible: is.dev && (studyConfig.enableWeeklyBadges ?? true)
      },
      {
        label: '[DEV MODE] Open App Folder',
        click: (): void => {
          shell.showItemInFolder(path.join(app.getPath('userData'), 'database.sqlite'))
        },
        visible: is.dev
      },
      {
        label: 'Study Data Export',
        click: (): void => {
          LOG.info(`Opening data export`)
          this.createDataExportWindow()
        },
        visible: studyConfig.dataExportEnabled
      },
      { type: 'separator' },
      {
        label: 'Get Help',
        click: (): void => {
          const mailToAddress = studyConfig.contactEmail
          shell.openExternal(`mailto:${mailToAddress}`)
        }
      },
      {
        label: 'Report a Problem',
        click: (): void => {
          const mailToAddress = studyConfig.contactEmail
          shell.openExternal(`mailto:${mailToAddress}`)
        }
      },
      { type: 'separator' },
      {
        label: 'Quit',
        click: () => {
          app.quit()
        }
      }
    ]

    return trayMenuItems
  }
}
