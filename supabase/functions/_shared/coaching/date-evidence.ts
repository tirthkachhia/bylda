const month =
  "january|february|march|april|may|june|july|august|september|october|november|december";
const days = [
  "first",
  "second",
  "third",
  "fourth",
  "fifth",
  "sixth",
  "seventh",
  "eighth",
  "ninth",
  "tenth",
  "eleventh",
  "twelfth",
  "thirteenth",
  "fourteenth",
  "fifteenth",
  "sixteenth",
  "seventeenth",
  "eighteenth",
  "nineteenth",
  "twentieth",
  "twenty first",
  "twenty second",
  "twenty third",
  "twenty fourth",
  "twenty fifth",
  "twenty sixth",
  "twenty seventh",
  "twenty eighth",
  "twenty ninth",
  "thirtieth",
  "thirty first",
];
const ordinals = new Map(days.map((day, index) => [day, index + 1]));
const ordinalWords = [...days]
  .reverse()
  .map((day) => day.replace(" ", "[ -]"))
  .join("|");
const spokenDate = new RegExp(
  "\\b(" +
    month +
    ") (" +
    ordinalWords +
    "|(?:3[01]|[12]\\d|0?[1-9])(?:st|nd|rd|th)?)\\b" +
    "(?=$|[,.!?;:)]|\\s+(?:at|by|in|on|for|or|and|to|through)\\b|\\s+\\d{4}\\b)",
  "gi",
);

export const calendarDayPattern = "(?:" + month + ") (?:3[01]|[12]\\d|[1-9])";

// Canonicalize a named month and spoken ordinal without turning unrelated
// ordinals or modal phrases such as "may first review" into dates.
export function normalizeSpokenDates(text: string) {
  return text.replace(spokenDate, (_, name: string, day: string) => {
    const key = day.toLowerCase().replace("-", " ");
    const value = ordinals.get(key) ?? Number.parseInt(day, 10);
    return name + " " + value;
  });
}
