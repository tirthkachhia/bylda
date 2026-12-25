export function assignmentLink(origin: string, view: "assignments" | "focus", id: string) {
  const url = new URL("/app/v2", origin);
  url.search = new URLSearchParams({ area: "development", view, id }).toString();
  return url.href;
}
export function emailDraft(email: string | null, link: string) {
  if (!email || !/^[a-zA-Z0-9._+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(email)) return null;
  // Only an access-controlled link. Do not put notes, quotes or a roster in email.
  return (
    "mailto:" +
    encodeURIComponent(email).replace("%40", "@") +
    "?subject=Your%20Bylda%20coaching%20focus&body=" +
    encodeURIComponent("Please sign in to Bylda to review your coaching focus.\n\n" + link)
  );
}
