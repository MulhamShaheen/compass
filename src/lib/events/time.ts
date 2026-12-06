import type { CompassEvent } from "../db/schema";
import { dateToLocalInput, localInputToDate } from "../time";

const DEFAULT_EVENT_DURATION_MS = 2 * 60 * 60 * 1000;

function readTime(input: string, timezone: string, saved?: string) {
  // An unchanged field may refer to either occurrence of a repeated local time.
  if (saved && dateToLocalInput(new Date(saved), timezone) === input) return new Date(saved);
  return localInputToDate(input, timezone);
}

export function eventTimes(
  startsAt: string,
  endsAt: string | null,
  timezone: string,
  saved?: Pick<CompassEvent, "startsAt" | "endsAt">,
) {
  const start = readTime(startsAt, timezone, saved?.startsAt);
  const suggestedEnd = new Date(+start + DEFAULT_EVENT_DURATION_MS);
  const end = endsAt === null ? suggestedEnd : readTime(endsAt, timezone, saved?.endsAt);
  return { start, end, suggestedEnd };
}
