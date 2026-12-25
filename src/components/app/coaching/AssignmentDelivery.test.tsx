import { it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { assignmentLink, emailDraft } from "./assignment-link";
import { AssignmentDelivery, DeliveryNotice } from "./AssignmentDelivery";

const rep = { id: "one", user_id: "u", email: "rep+qa@example.org", name: "Sample rep" };
it.each(["focus", "assignments"] as const)(
  "shares the saved %s without propagating manager filters, notes or names",
  (view) => {
    const link = assignmentLink("https://app.example.org/old?rep=old", view, "id&x");
    expect(link).toBe(
      "https://app.example.org/app/v2?area=development&view=" + view + "&id=id%26x",
    );
    const draft = new URL(emailDraft(rep.email, link)!);
    expect(decodeURIComponent(draft.pathname)).toBe(rep.email);
    expect(draft.searchParams.get("body")).toContain(link);
    expect(draft.searchParams.get("body")).not.toContain(rep.name);
  },
);
it.each([
  null,
  "",
  "bad",
  "x@test.com,b@test.com",
  "x@test.com?bcc=test",
  "hi@x.com\nBcc: test@example.org",
])("does not allow address injection", (addr) => expect(emailDraft(addr, "link")).toBeNull());
it("explains in-app delivery and withholds email for a rep with no linked account", () => {
  const people = [{ ...rep, user_id: null }];
  expect(renderToStaticMarkup(<DeliveryNotice people={people} />)).toContain("No automatic email");
  const html = renderToStaticMarkup(
    <AssignmentDelivery view="focus" id="id" title="Practice" due="Monday" people={people} />,
  );
  expect(html).not.toContain("mailto:");
  expect(html).toContain("Print / Save PDF");
});
