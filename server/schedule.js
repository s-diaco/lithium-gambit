// Same SM-2-OSR numbers as the notes plugin: base ease 250, Hard multiplies the
// interval by 0.5 and drops ease by 20 (floor 130), Easy adds 20 ease and a 1.3
// bonus, maximum interval 500. Load balance rounds the interval first, then
// nudges it off a crowded day.

const BASE_EASE = 250;
const LAPSE = 0.5;
const EASY_BONUS = 1.3;
const MAX_INTERVAL = 500;
const NEW_DATE = "2000-01-01";

export function todayISO(now = new Date(), timeZone = process.env.REVIEW_TZ || "Asia/Tehran") {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function addDays(iso, days) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

export function daysBetween(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
}

export function readSchedule(markdown) {
  const comments = [...markdown.matchAll(/<!--SR:((?:!\d{4}-\d{2}-\d{2},\d+(?:\.\d+)?,\d+)+)-->/g)];
  if (!comments.length) return null;
  const part = comments.at(-1)[1].split("!").filter(Boolean)[0];
  const [due, interval, ease] = part.split(",");
  if (due === NEW_DATE) return null;
  return { due, interval: Math.round(Number(interval)), ease: Number(ease) };
}

export function writeSchedule(markdown, schedule) {
  const line = `<!--SR:!${schedule.due},${schedule.interval},${schedule.ease}-->`;
  const marks = [...markdown.matchAll(/<!--SR:.*?-->/gs)];
  if (!marks.length) return `${markdown.replace(/\s*$/, "")}\n${line}\n`;
  const last = marks.at(-1);
  return markdown.slice(0, last.index) + line + markdown.slice(last.index + last[0].length);
}

export function isOpen(schedule, today) {
  return !schedule || schedule.due <= today;
}

function leastUsed(histogram, original, fuzz) {
  if (!histogram.has(original)) return original;
  let interval = original;
  for (let step = 1; step <= fuzz; step += 1) {
    for (const candidate of [original - step, original + step]) {
      if (!histogram.has(candidate)) return candidate;
      if (histogram.get(candidate) < histogram.get(interval)) interval = candidate;
    }
  }
  return interval;
}

export function nextSchedule(current, response, today, histogram = new Map()) {
  let interval = current ? current.interval : 1;
  let ease = current ? current.ease : BASE_EASE;
  const delay = current ? Math.max(0, daysBetween(current.due, today)) : 0;
  if (response === "easy") {
    ease += 20;
    interval = (interval + delay) * (ease / 100) * EASY_BONUS;
  } else if (response === "good") {
    interval = (interval + delay / 2) * (ease / 100);
  } else if (response === "hard") {
    ease = Math.max(130, ease - 20);
    interval = Math.max(1, (interval + delay / 4) * LAPSE);
  } else {
    return null;
  }
  interval = Math.round(interval);
  if (interval > 7) {
    let fuzz = 7;
    if (interval <= 21) fuzz = 1;
    else if (interval <= 180) fuzz = Math.min(3, Math.floor(interval * 0.05));
    else fuzz = Math.min(7, Math.floor(interval * 0.025));
    interval = leastUsed(histogram, interval, fuzz);
  }
  interval = Math.min(interval, MAX_INTERVAL);
  interval = Math.round(Math.round(interval * 10) / 10);
  return { due: addDays(today, interval), interval, ease };
}

export function dueHistogram(puzzles, skipId, today) {
  const histogram = new Map();
  for (const puzzle of puzzles) {
    if (puzzle.id === skipId || !puzzle.schedule) continue;
    const days = daysBetween(today, puzzle.schedule.due);
    histogram.set(days, (histogram.get(days) || 0) + 1);
  }
  return histogram;
}
