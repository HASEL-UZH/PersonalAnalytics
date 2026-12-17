import electron from 'electron';

export declare interface Is {
  dev: boolean;
  macOS: boolean;
  windows: boolean;
}

export const is: Is = {
  dev: !electron.app.isPackaged,
  macOS: process.platform === 'darwin',
  windows: process.platform === 'win32'
};

/**
 * After this long without keyboard or mouse input, the user counts as away from the computer, so
 * prompts and notifications wait instead of appearing at an empty desk.
 */
export const USER_AWAY_AFTER_SECONDS = 10 * 60;

export function generateAlphaNumericString(length: number = 0): string {
  if (length <= 0) {
    throw new Error('Length must be greater than 0');
  }

  const characters = 'ABCDEFGHJKLMNPQRSTUVWXYZ123456789'; // removed 0, O, I and l from options to avoid participant IDs that are ambiguous
  let result = '';
  for (let i = 0; i < length; i++) {
    result += characters.charAt(Math.floor(Math.random() * characters.length));
  }
  return result;
}

export function getOverlapDurationMs(
  firstStart: Date,
  firstEnd: Date,
  secondStart: Date,
  secondEnd: Date
): number {
  return Math.max(
    0,
    Math.min(firstEnd.getTime(), secondEnd.getTime()) -
      Math.max(firstStart.getTime(), secondStart.getTime())
  );
}
