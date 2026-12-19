import { getMainLogger } from '../../config/Logger'
import * as schedule from 'node-schedule'
import { Notification, powerMonitor } from 'electron'
import {
  countWorkdays,
  formatMonthKey,
  MIN_MONTH_WORKDAYS,
  parseMonthKey,
  shiftMonthKey
} from '../../../shared/retrospection/Month'
import { getMonthlyDailyAggregates } from './MonthlyRetrospectionService'
import { getLastWorkingWeekday, getWeekKey } from '../../../shared/retrospection/Week'
import { getWorkdayDateKey } from '../../../shared/retrospection/Month'
import { areWeeklyBadgesEnabled, getSelfReportLoader, getWeeklyBadges } from './WeeklyBadgeService'
import type { ExperienceSamplingService } from './ExperienceSamplingService'
import { USER_AWAY_AFTER_SECONDS } from './utils/helpers'
import { WindowService } from './WindowService'
import { Settings } from '../entities/Settings'
import studyConfig from '../../../shared/study.config'
import { WorkHoursDto, WorkHoursDayDto } from '../../../shared/dto/WorkHoursDto'

const LOG = getMainLogger('SchedulingService')

/** The weekly badge is revealed this many minutes before the end of the week's last workday. */
const WEEKLY_BADGE_MINUTES_BEFORE_END = 10

export class SchedulingService {
  private retrospectionJobs: schedule.Job[] = []
  private readonly windowService: WindowService
  private workSchedule: WorkHoursDto
  // Kept referenced so the click handler survives garbage collection while the notification shows.
  private monthlyNotification: Notification | null = null
  private weeklyBadgeNotification: Notification | null = null
  private readonly experienceSamplingService: ExperienceSamplingService

  constructor(
    windowService: WindowService,
    workSchedule: WorkHoursDto,
    experienceSamplingService: ExperienceSamplingService
  ) {
    this.windowService = windowService
    this.experienceSamplingService = experienceSamplingService
    this.workSchedule = workSchedule
    LOG.info('Initializing SchedulingService with work schedule')
    this.updateRetrospectionJobs(workSchedule)
    // TODO: temporary, for testing the weekly badge notification from the dev mode tray menu.
    this.windowService.setWeeklyBadgeNotificationTrigger(() => this.announceWeeklyBadge(true))

    // cleanup job daily at 4am
    schedule.scheduleJob('0 4 * * *', async (): Promise<void> => {
      LOG.info('Running 4am cleanup: closing retrospection window')
      this.windowService.closeRetrospectionWindow()
    })
  }

  public updateRetrospectionJobs(workSchedule: WorkHoursDto): void {
    this.workSchedule = workSchedule
    // cancel existing retrospection jobs
    if (this.retrospectionJobs.length > 0) {
      this.retrospectionJobs.forEach(j => j.cancel())
    }
    this.retrospectionJobs = []

    if (!(studyConfig.enableRetrospection ?? true)) {
      LOG.info('Retrospection is disabled by researcher, skipping scheduling')
      return
    }

    // define new retrospection jobs
    const daysOfWeek: (keyof WorkHoursDto)[] = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
    daysOfWeek.forEach((day, index) => {
      const daySchedule: WorkHoursDayDto = workSchedule[day]
      if (daySchedule.isWorking) {
        const [endHour, endMinute] = daySchedule.endTime.split(':').map(Number)
        // schedule retrospection job for the end of the workday
        const job = schedule.scheduleJob(
          `${endMinute} ${endHour} * * ${index}`,
          async (fireDate: Date): Promise<void> => {
            LOG.info(`Retrospection Job was supposed to fire at ${fireDate}, fired at ${new Date()}`)
            await this.handleRetrospectionJob()
          }
        )
        if (job) {
          this.retrospectionJobs.push(job)
        }

        // a third into the workday (e.g. 11:00 for 08:00–17:00): after the start-of-day rush and
        // before lunch, announce last month's retrospection (at most once a month)
        const [startHour, startMinute] = daySchedule.startTime.split(':').map(Number)
        const workStart = startHour * 60 + startMinute
        const workEnd = endHour * 60 + endMinute
        if (workEnd > workStart) {
          const announceAt = Math.round(workStart + (workEnd - workStart) / 3)
          const announceJob = schedule.scheduleJob(
            `${announceAt % 60} ${Math.floor(announceAt / 60)} * * ${index}`,
            async (): Promise<void> => {
              try {
                await this.announceMonthlyRetrospection()
              } catch (error) {
                LOG.error('Error announcing the monthly retrospection', error)
              }
            }
          )
          if (announceJob) {
            this.retrospectionJobs.push(announceJob)
          }
        }
      }
    })

    // a few minutes before the end of the last workday of the week, reveal the week's badge
    const lastWorkingWeekday = getLastWorkingWeekday(workSchedule)
    if (lastWorkingWeekday !== null && areWeeklyBadgesEnabled()) {
      const [endHour, endMinute] = workSchedule[daysOfWeek[lastWorkingWeekday]].endTime
        .split(':')
        .map(Number)
      const announceAt = Math.max(0, endHour * 60 + endMinute - WEEKLY_BADGE_MINUTES_BEFORE_END)
      const badgeJob = schedule.scheduleJob(
        `${announceAt % 60} ${Math.floor(announceAt / 60)} * * ${lastWorkingWeekday}`,
        async (): Promise<void> => {
          try {
            await this.announceWeeklyBadge()
          } catch (error) {
            LOG.error('Error announcing the weekly badge', error)
          }
        }
      )
      if (badgeJob) {
        this.retrospectionJobs.push(badgeJob)
      }
    }

    LOG.info(`Updated weekly retrospection jobs: ${this.retrospectionJobs.map(j => j.nextInvocation()).join(', ')}`)
  }

  private async handleRetrospectionJob(): Promise<void> {
    LOG.debug('handleRetrospectionJob called')

    // check if retrospection is disabled by researcher
    if (!(studyConfig.enableRetrospection ?? true)) {
      LOG.info('Retrospection is disabled by researcher, skipping')
      return
    }

    // check if retrospection is disabled by user
    const settings: Settings | null = await Settings.findOne({ where: { onlyOneEntityShouldExist: 1 } })
    if (!settings) {
      LOG.error('Settings not found')
      return
    }
    if (settings.userDisabledRetrospection === 1) {
      LOG.info('Retrospection is disabled by user, skipping')
      return
    }

    await this.windowService.focusOrCreateRetrospectionWindow({}, 'scheduled')
  }

  /**
   * A third into the first workday of a month that the user is at the computer, a notification
   * announces last month's retrospection; clicking it opens the monthly view. Skipped (for good)
   * when last month had too little activity for monthly insights, and retried on the next workday
   * when the computer is off or the user is away.
   */
  private async announceMonthlyRetrospection(): Promise<void> {
    if (!(studyConfig.enableRetrospection ?? true) || !Notification.isSupported()) return

    const previousMonth = shiftMonthKey(formatMonthKey(new Date()), -1)
    const settings: Settings | null = await Settings.findOne({ where: { onlyOneEntityShouldExist: 1 } })
    if (!settings || settings.lastMonthlyRetrospectionAnnounced === previousMonth) return

    // Shown to an empty desk, it would go unnoticed and the month would still count as announced.
    if (powerMonitor.getSystemIdleState(USER_AWAY_AFTER_SECONDS) !== 'active') {
      LOG.info('User is away, announcing the monthly retrospection on the next workday')
      return
    }

    // Same work schedule as the monthly view, so it reuses the aggregates cached here.
    const workSchedule =
      studyConfig.trackers.enabledWorkHours && settings.enabledWorkHours ? this.workSchedule : null
    const days = await getMonthlyDailyAggregates(previousMonth, workSchedule)
    settings.lastMonthlyRetrospectionAnnounced = previousMonth
    await settings.save()
    if (countWorkdays(days) < MIN_MONTH_WORKDAYS) {
      LOG.info(`Too little activity in ${previousMonth} for a monthly retrospection, not announcing it`)
      return
    }

    const { year, month } = parseMonthKey(previousMonth)
    const monthName = new Date(year, month, 1).toLocaleString('en-US', { month: 'long' })
    this.monthlyNotification = new Notification({
      title: `Your ${monthName} retrospection is ready`,
      body: 'See where your time went, when you worked and what stood out last month.'
    })
    this.monthlyNotification.on('click', () => {
      this.windowService.focusOrCreateRetrospectionWindow({ month: previousMonth }, 'notification').catch((error) =>
        LOG.error('Error opening the monthly retrospection', error)
      )
    })
    this.monthlyNotification.show()
    LOG.info(`Announced the monthly retrospection for ${previousMonth}`)
  }

  /**
   * Reveals this week's badge with a notification (at most once a week); clicking it opens the
   * retrospection on the badge. Skipped when the user is away: the badge still shows in the
   * retrospection once the week is over. `force` (for testing) shows it now, even when the week's
   * badge was announced already or the user is away; it reveals (and stores) this week's badge.
   */
  private async announceWeeklyBadge(force = false): Promise<void> {
    if (!areWeeklyBadgesEnabled() || !Notification.isSupported()) return

    const weekKey = getWeekKey(getWorkdayDateKey(new Date()))
    const settings: Settings | null = await Settings.findOne({ where: { onlyOneEntityShouldExist: 1 } })
    if (!settings || settings.userDisabledWeeklyBadges === 1) return
    if (!force && settings.lastWeeklyBadgeAnnounced === weekKey) return
    if (!force && powerMonitor.getSystemIdleState(USER_AWAY_AFTER_SECONDS) !== 'active') {
      LOG.info('User is away, not announcing the weekly badge')
      return
    }

    const workSchedule =
      studyConfig.trackers.enabledWorkHours && settings.enabledWorkHours ? this.workSchedule : null
    const [badge] = await getWeeklyBadges([weekKey], {
      workSchedule,
      loadSelfReports: getSelfReportLoader(this.experienceSamplingService),
      includeUnrevealed: true,
      revealedBy: 'notification'
    })
    settings.lastWeeklyBadgeAnnounced = weekKey
    await settings.save()
    if (!badge) return

    this.weeklyBadgeNotification = new Notification({
      title: `Your badge of the week: ${badge.name} ${badge.emoji}`,
      body: badge.text
    })
    this.weeklyBadgeNotification.on('click', () => {
      this.windowService
        .focusOrCreateRetrospectionWindow({ week: weekKey }, 'notification')
        .catch((error) => LOG.error('Error opening the weekly badge', error))
    })
    this.weeklyBadgeNotification.show()
    LOG.info(`Announced the weekly badge for ${weekKey}: ${badge.id}`)
  }
}
