/**
 * Groups self-reports per configured Likert question. Questions are derived from the stored answers
 * (text + scale), so whatever researchers configured in study.config.ts is picked up automatically.
 */
import type ExperienceSamplingDto from '../../../../shared/dto/ExperienceSamplingDto';
import type { MonthlySelfReportQuestion } from '../../../../src/utils/retrospection/monthlyTypes';
import { getWorkdayDateKey } from '../../../../shared/retrospection/Month';

export function parseLikertResponseOptions(responseOptions: string | null): string[] {
  if (!responseOptions) return [];
  try {
    const parsed = JSON.parse(responseOptions);
    if (Array.isArray(parsed)) return parsed.map(String);
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.labels)) {
      return parsed.labels.map(String);
    }
  } catch {
    return [];
  }
  return [];
}

/** Prompt times of answered Likert self-reports, grouped by workday (for the 60-minute context). */
export function getAnsweredLikertPromptTimesByDate(
  selfReports: ExperienceSamplingDto[]
): Map<string, Date[]> {
  const byDate = new Map<string, Date[]>();
  selfReports.forEach((report) => {
    if (
      report.answerType !== 'LikertScale' ||
      report.skipped ||
      report.response === null ||
      !Number.isFinite(Number(report.response))
    ) {
      return;
    }
    const promptedAt = new Date(report.promptedAt);
    const dateKey = getWorkdayDateKey(promptedAt);
    const times = byDate.get(dateKey) ?? [];
    if (!times.some((time) => time.getTime() === promptedAt.getTime())) times.push(promptedAt);
    byDate.set(dateKey, times);
  });
  return byDate;
}

export function buildMonthlySelfReportQuestions(
  selfReports: ExperienceSamplingDto[]
): MonthlySelfReportQuestion[] {
  const questions = new Map<
    string,
    MonthlySelfReportQuestion & { sums: Record<string, { sum: number; count: number }> }
  >();

  selfReports.forEach((report) => {
    if (report.answerType !== 'LikertScale' || !report.scale) return;

    const id = `${report.scale}|${report.question}`;
    let question = questions.get(id);
    if (!question) {
      question = {
        id,
        question: report.question,
        scale: report.scale,
        responseOptions: parseLikertResponseOptions(report.responseOptions),
        answeredCount: 0,
        skippedCount: 0,
        dailyMeans: {},
        answers: [],
        sums: {}
      };
      questions.set(id, question);
    }

    const value = Number(report.response);
    if (report.skipped || report.response === null || !Number.isFinite(value)) {
      question.skippedCount++;
      return;
    }

    question.answeredCount++;
    const promptedAt = new Date(report.promptedAt);
    const dateKey = getWorkdayDateKey(promptedAt);
    question.answers.push({ promptedAt: promptedAt.getTime(), date: dateKey, value });
    const daySum = (question.sums[dateKey] ??= { sum: 0, count: 0 });
    daySum.sum += value;
    daySum.count++;
  });

  return Array.from(questions.values()).map(({ sums, ...question }) => ({
    ...question,
    dailyMeans: Object.fromEntries(
      Object.entries(sums).map(([dateKey, { sum, count }]) => [
        dateKey,
        { mean: sum / count, count }
      ])
    )
  }));
}
