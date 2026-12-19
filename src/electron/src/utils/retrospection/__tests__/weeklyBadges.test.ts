import { describe, expect, test } from '@jest/globals';
import type { RetrospectionDailyAggregate } from '../monthlyTypes';
import {
  getQualifyingBadges,
  getWeeklyBadgeDefinitions,
  selectWeeklyBadge,
  SHINY_PROBABILITY,
  WEEKLY_BADGE_HISTORY_WEEKS,
  type WeeklyBadgeWeek
} from '../weeklyBadges';
import {
  formatWeekRange,
  getLastWorkingWeekday,
  getWeeklyBadgeRevealTime,
  getWeekDateKeys,
  getWeekKey,
  getWeekKeysOfMonth,
  isWeekKey,
  shiftWeekKey
} from '../../../../shared/retrospection/Week';
import type { WorkHoursDto } from '../../../../shared/dto/WorkHoursDto';
import { hasBadgeArt, renderBadgeSvg } from '../badgeArt';

const HOUR = 60 * 60_000;
const TARGET_WEEK = '2026-12-14';

/** A usual workday: 6 hours across four kinds of activities. */
const USUAL_GROUPS: Record<string, number> = {
  Development: 2.9,
  Email: 1.1,
  WorkRelatedBrowsing: 1,
  InstantMessaging: 1
};
/** Start times that vary by up to 80 minutes, so a usual week is not "Clockwork". */
const FIRST_MINUTES = [520, 560, 600, 540, 580];

function workday(
  date: string,
  index: number,
  groups: Record<string, number> = USUAL_GROUPS,
  overrides: Partial<RetrospectionDailyAggregate> = {}
): RetrospectionDailyAggregate {
  const [y, m, d] = date.split('-').map(Number);
  const groupDurationsMs = Object.fromEntries(
    Object.entries(groups).map(([group, hours]) => [group, hours * HOUR])
  );
  const activeDurationMs = Object.values(groupDurationsMs).reduce((sum, ms) => sum + ms, 0);
  const visits = (quickVisitCount: number) => ({
    durationMs: 0,
    visitCount: quickVisitCount,
    quickVisitCount,
    visitDurationMs: 0,
    quickVisitDurationMs: 0,
    precedingGroups: {}
  });
  return {
    date,
    weekday: new Date(y, m - 1, d).getDay(),
    activeDurationMs,
    longestActivePeriodMs: 50 * 60_000,
    firstActiveMinute: FIRST_MINUTES[index % FIRST_MINUTES.length],
    lastActiveMinute: 17 * 60,
    groupDurationsMs,
    hourlyGroupDurationsMs: {},
    hourlyActiveMinutes: { 9: 50, 10: 50, 11: 50, 12: 40, 13: 40, 14: 50, 15: 50, 16: 50 },
    outsideWorkHoursMs: null,
    isWorkingDay: true,
    distraction: visits(10),
    collaboration: visits(10),
    input: {
      keysTotal: 8_000,
      keysDelete: 400,
      clickTotal: 900,
      movedDistance: 300_000,
      scrollDelta: 3_000
    },
    hourlyKeystrokes: {},
    groupInput: {
      Development: {
        activeMinutes: 300,
        keysTotal: 8_000,
        clickTotal: 900,
        scrollDelta: 3_000,
        movedDistance: 300_000
      }
    },
    selfReportContexts: [],
    ...overrides
  };
}

interface WeekOptions {
  groups?: Record<string, number>;
  workdays?: number;
  tracked?: boolean;
  day?: (index: number) => Partial<RetrospectionDailyAggregate>;
  selfReports?: WeeklyBadgeWeek['selfReports'];
  usage?: Partial<WeeklyBadgeWeek['usage']>;
}

function week(weekKey: string, options: WeekOptions = {}): WeeklyBadgeWeek {
  const workdays = options.workdays ?? 5;
  return {
    weekKey,
    tracked: options.tracked ?? true,
    days: getWeekDateKeys(weekKey)
      .slice(0, workdays)
      .map((date, index) => workday(date, index, options.groups, options.day?.(index))),
    selfReports: options.selfReports ?? null,
    usage: { retrospectionOpens: 0, manualSelfReports: 0, ...options.usage }
  };
}

function emptyWeek(weekKey: string, tracked = true): WeeklyBadgeWeek {
  return week(weekKey, { workdays: 0, tracked });
}

/** The usual weeks before the target week, followed by the target week. */
function history(target: WeekOptions, previous: WeekOptions[] = []): WeeklyBadgeWeek[] {
  const before = Array.from({ length: WEEKLY_BADGE_HISTORY_WEEKS }, (_, index) => {
    const weeksAgo = WEEKLY_BADGE_HISTORY_WEEKS - index;
    return week(shiftWeekKey(TARGET_WEEK, -weeksAgo), previous[weeksAgo - 1] ?? {});
  });
  return [...before, week(TARGET_WEEK, target)];
}

function qualifying(weeks: WeeklyBadgeWeek[]): string[] {
  return getQualifyingBadges(weeks).map((badge) => badge.id);
}

const WITH_AI = { ...USUAL_GROUPS, GenerativeAI: 1.5 };

describe('selectWeeklyBadge', () => {
  test('a usual week gets the Steady Metronome', () => {
    const weeks = history({});
    expect(qualifying(weeks)).toEqual([]);
    expect(selectWeeklyBadge(weeks, 'seed')).toMatchObject({
      weekKey: TARGET_WEEK,
      id: 'steady-metronome',
      name: 'Steady Metronome'
    });
  });

  test('more time with AI than usual makes an AI Wizard', () => {
    const weeks = history({ groups: WITH_AI });
    expect(qualifying(weeks)).toEqual(['ai-wizard']);
    const badge = selectWeeklyBadge(weeks, 'seed');
    expect(badge?.id).toBe('ai-wizard');
    expect(badge?.text).toMatch(/7\.5 hrs/);
    expect(badge?.text).toMatch(/as much as usual|more than usual/);
  });

  test('a little more of an activity is not enough', () => {
    // 1 of 6 hours of browsing usually, 1.2 of 6.2 hours now: less than 1.3 times the share.
    const weeks = history({ groups: { ...USUAL_GROUPS, WorkRelatedBrowsing: 1.2 } });
    expect(qualifying(weeks)).not.toContain('web-surfer');
  });

  test('without usual weeks, fixed thresholds apply', () => {
    const weeks = [week(TARGET_WEEK, { groups: WITH_AI })];
    expect(qualifying(weeks)).toContain('ai-wizard');
    // Comparisons with the usual week need input history, so they are left out.
    expect(qualifying(weeks)).not.toContain('novelist');
  });

  test('a week without activity is Beach Mode, the week after is Back from the Beach', () => {
    expect(selectWeeklyBadge(history({ workdays: 0 }), 'seed')?.id).toBe('beach-mode');
    const back = history({}, [{ workdays: 0 }]);
    expect(selectWeeklyBadge(back, 'seed')?.id).toBe('back-from-the-beach');
  });

  test('weeks before tracking started get no badge and are not compared with', () => {
    expect(selectWeeklyBadge([emptyWeek(TARGET_WEEK, false)], 'seed')).toBeNull();
    const firstWeek = [emptyWeek(shiftWeekKey(TARGET_WEEK, -1), false), week(TARGET_WEEK)];
    expect(selectWeeklyBadge(firstWeek, 'seed')?.id).not.toBe('back-from-the-beach');
  });

  test('little activity in the week tracking started is not Beach Mode', () => {
    const installWeek = { ...week(TARGET_WEEK, { workdays: 0 }), partial: true };
    expect(selectWeeklyBadge([installWeek], 'seed')).toBeNull();
    const nextWeek = week(shiftWeekKey(TARGET_WEEK, 1));
    expect(selectWeeklyBadge([installWeek, nextWeek], 'seed')?.id).not.toBe('back-from-the-beach');
  });

  test('the same week and seed always give the same badge', () => {
    const weeks = history({ groups: { ...WITH_AI, SocialMedia: 1 } });
    const first = selectWeeklyBadge(weeks, 'participant-1');
    for (let run = 0; run < 5; run++) {
      expect(selectWeeklyBadge(weeks, 'participant-1')).toEqual(first);
    }
  });

  test('the lottery favors the badge that stands out more, but not always', () => {
    // AI is new (capped score), social media only slightly more than usual (score near the minimum).
    const base = { Development: 3, Email: 1.5, WorkRelatedBrowsing: 1.5 };
    const weeks = history(
      { groups: { ...base, GenerativeAI: 1.5, SocialMedia: 0.4 } },
      Array.from({ length: WEEKLY_BADGE_HISTORY_WEEKS }, () => ({
        groups: { ...base, SocialMedia: 0.2 }
      }))
    );
    expect(qualifying(weeks).sort()).toEqual(['ai-wizard', 'influencer']);
    const wins = { ai: 0, social: 0 };
    for (let seed = 0; seed < 400; seed++) {
      const id = selectWeeklyBadge(weeks, `seed-${seed}`)?.id;
      if (id === 'ai-wizard') wins.ai++;
      if (id === 'influencer') wins.social++;
    }
    expect(wins.ai + wins.social).toBe(400);
    expect(wins.ai).toBeGreaterThan(wins.social);
    expect(wins.social).toBeGreaterThan(0);
  });

  test('a badge that won last week is less likely to win again', () => {
    const target = { groups: { ...WITH_AI, SocialMedia: 1 } };
    const fresh = history(target);
    const afterAiWeek = history(target, [{ groups: WITH_AI }]);
    const aiWins = (weeks: WeeklyBadgeWeek[]) =>
      Array.from({ length: 400 }, (_, seed) => selectWeeklyBadge(weeks, `s${seed}`)).filter(
        (badge) => badge?.id === 'ai-wizard'
      ).length;
    expect(aiWins(afterAiWeek)).toBeLessThan(aiWins(fresh) * 0.6);
  });

  test('about 1 in 15 badges is shiny', () => {
    const weeks = history({});
    const shiny = Array.from({ length: 3000 }, (_, seed) =>
      selectWeeklyBadge(weeks, `shiny-${seed}`)
    ).filter((badge) => badge?.shiny).length;
    expect(shiny / 3000).toBeGreaterThan(SHINY_PROBABILITY * 0.6);
    expect(shiny / 3000).toBeLessThan(SHINY_PROBABILITY * 1.5);
  });

  test('the one-liner varies between participants', () => {
    const weeks = history({ groups: WITH_AI });
    const texts = new Set(
      Array.from({ length: 50 }, (_, seed) => selectWeeklyBadge(weeks, `t${seed}`)?.text)
    );
    expect(texts.size).toBeGreaterThan(1);
  });
});

describe('badge rules', () => {
  test('Night Owl and Early Bird compare with the usual start and end of the day', () => {
    expect(qualifying(history({ day: () => ({ lastActiveMinute: 21 * 60 }) }))).toContain(
      'night-owl'
    );
    expect(
      qualifying(history({ day: (index) => ({ firstActiveMinute: 420 + index * 15 }) }))
    ).toContain('early-bird');
  });

  test('Clockwork needs start times within 20 minutes on at least 3 days', () => {
    const steady = history({ day: (index) => ({ firstActiveMinute: 540 + index * 4 }) });
    expect(qualifying(steady)).toContain('clockwork');
    const twoDays = history({ workdays: 2, day: () => ({ firstActiveMinute: 540 }) });
    expect(qualifying(twoDays)).not.toContain('clockwork');
  });

  test('Deep Diver needs clearly longer stretches than usual', () => {
    const deep = history({ day: () => ({ longestActivePeriodMs: 100 * 60_000 }) });
    expect(qualifying(deep)).toContain('deep-diver');
    // Without usual weeks: at least two days with a stretch of 90 minutes or more.
    const firstWeek = [week(TARGET_WEEK, { day: () => ({ longestActivePeriodMs: 100 * 60_000 }) })];
    expect(qualifying(firstWeek)).toContain('deep-diver');
    const badge = Array.from({ length: 50 }, (_, seed) =>
      selectWeeklyBadge(firstWeek, `d${seed}`)
    ).find((entry) => entry?.id === 'deep-diver');
    expect(badge?.text).toMatch(/1 hr 40 mins/);
  });

  test('input badges compare per workday, so a short week is not "less"', () => {
    const typing = history({
      day: () => ({
        input: {
          keysTotal: 16_000,
          keysDelete: 400,
          clickTotal: 900,
          movedDistance: 300_000,
          scrollDelta: 3_000
        }
      })
    });
    expect(qualifying(typing)).toContain('novelist');
    expect(qualifying(history({ workdays: 3 }))).not.toContain('novelist');
  });

  test('Reflective Sage needs at least 5 answered self-reports', () => {
    expect(qualifying(history({ selfReports: { prompted: 10, answered: 9 } }))).toContain(
      'reflective-sage'
    );
    expect(qualifying(history({ selfReports: { prompted: 4, answered: 4 } }))).not.toContain(
      'reflective-sage'
    );
  });

  test('Data Detective counts opening the retrospection and self-reports', () => {
    expect(
      qualifying(history({ usage: { retrospectionOpens: 3, manualSelfReports: 2 } }))
    ).toContain('data-detective');
    expect(qualifying(history({ usage: { retrospectionOpens: 2 } }))).not.toContain(
      'data-detective'
    );
  });

  test('Sprinter: a short week at the usual pace', () => {
    expect(qualifying(history({ workdays: 3 }))).toContain('sprinter');
    expect(qualifying(history({ workdays: 3, groups: { Development: 2 } }))).not.toContain(
      'sprinter'
    );
  });

  test('Variety Pack and One-Track Mind', () => {
    const variety = { ...USUAL_GROUPS, Planning: 0.5, Design: 0.5 };
    expect(qualifying(history({ groups: { ...USUAL_GROUPS, Planning: 0.5 } }))).not.toContain(
      'variety-pack'
    );
    expect(qualifying(history({ groups: variety }))).toContain('variety-pack');
    const oneTrack = history({ groups: { Development: 5, Email: 1 } });
    expect(qualifying(oneTrack)).toContain('one-track-mind');
    const badge = getQualifyingBadges(oneTrack).find((entry) => entry.id === 'one-track-mind');
    expect(badge?.score).toBeGreaterThan(0);
  });

  test('every badge has a name, color and drawing', () => {
    const definitions = getWeeklyBadgeDefinitions();
    expect(new Set(definitions.map((badge) => badge.id)).size).toBe(definitions.length);
    definitions.forEach((badge) => {
      expect(badge.name).toBeTruthy();
      expect(badge.color).toMatch(/^#[0-9a-f]{6}$/);
      expect(hasBadgeArt(badge.id)).toBe(true);
      expect(renderBadgeSvg(badge.id)).toMatch(/^<svg[^>]*>.*<\/svg>$/s);
    });
  });
});

describe('weeks', () => {
  test('week keys are Mondays', () => {
    expect(getWeekKey('2026-12-14')).toBe('2026-12-14');
    expect(getWeekKey('2026-12-20')).toBe('2026-12-14');
    expect(getWeekKey('2027-01-01')).toBe('2026-12-28');
    expect(isWeekKey('2026-12-14')).toBe(true);
    expect(isWeekKey('2026-12-15')).toBe(false);
    expect(isWeekKey('2026-02-30')).toBe(false);
    expect(shiftWeekKey('2026-12-28', 1)).toBe('2027-01-04');
    expect(getWeekDateKeys('2026-12-28')).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
      '2027-01-03'
    ]);
  });

  test('weeks of a month include the weeks that only partly fall in it', () => {
    expect(getWeekKeysOfMonth('2026-12')).toEqual([
      '2026-11-30',
      '2026-12-07',
      '2026-12-14',
      '2026-12-21',
      '2026-12-28'
    ]);
  });

  test('week ranges', () => {
    expect(formatWeekRange('2026-12-14')).toBe('Dec 14–20');
    expect(formatWeekRange('2026-11-30')).toBe('Nov 30 – Dec 6');
  });

  test('the last working weekday', () => {
    const day = (isWorking: boolean) => ({ startTime: '08:00', endTime: '17:00', isWorking });
    const schedule: WorkHoursDto = {
      monday: day(true),
      tuesday: day(true),
      wednesday: day(true),
      thursday: day(true),
      friday: day(true),
      saturday: day(false),
      sunday: day(false)
    };
    expect(getLastWorkingWeekday(schedule)).toBe(5);
    // Revealed 10 minutes before the end of Friday.
    expect(getWeeklyBadgeRevealTime('2026-12-14', schedule)).toEqual(
      new Date(2026, 11, 18, 16, 50)
    );
    expect(getWeeklyBadgeRevealTime('2026-12-14', { ...schedule, sunday: day(true) })).toEqual(
      new Date(2026, 11, 20, 16, 50)
    );
    expect(getLastWorkingWeekday({ ...schedule, sunday: day(true) })).toBe(0);
    expect(getLastWorkingWeekday({ ...schedule, friday: day(false) })).toBe(4);
    expect(
      getLastWorkingWeekday(
        Object.fromEntries(
          Object.keys(schedule).map((key) => [key, day(false)])
        ) as unknown as WorkHoursDto
      )
    ).toBeNull();
  });
});
