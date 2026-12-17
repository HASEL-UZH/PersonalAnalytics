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
import { USER_AWAY_AFTER_SECONDS } from './utils/helpers'
import { WindowService } from './WindowService'
import { Settings } from '../entities/Settings'
import studyConfig from '../../../shared/study.config'
import { WorkHoursDto, WorkHoursDayDto } from '../../../shared/dto/WorkHoursDto'

const LOG = getMainLogger('SchedulingService')

export class SchedulingService {
  private retrospectionJobs: schedule.Job[] = []
  private readonly windowService: WindowService
  private workSchedule: WorkHoursDto
  // Kept referenced so the click handler survives garbage collection while the notification shows.
  private monthlyNotification: Notification | null = null

  constructor(windowService: WindowService, workSchedule: WorkHoursDto) {
    this.windowService = windowService
    this.workSchedule = workSchedule
    LOG.info('Initializing SchedulingService with work schedule')
    this.updateRetrospectionJobs(workSchedule)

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

    await this.windowService.focusOrCreateRetrospectionWindow()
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
      this.windowService.focusOrCreateRetrospectionWindow(previousMonth).catch((error) =>
        LOG.error('Error opening the monthly retrospection', error)
      )
    })
    this.monthlyNotification.show()
    LOG.info(`Announced the monthly retrospection for ${previousMonth}`)
  }
}
