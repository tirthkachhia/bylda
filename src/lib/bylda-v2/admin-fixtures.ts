/** Canonical administration specimens. These are not observed account/provider states. */
export type AdminSpecimen = {
  members: {
    id: string;
    name: string;
    role: "Manager" | "Representative" | "Admin";
    status: string;
    lastActive: string;
  }[];
  sources: { id: string; name: string; status: string; sync: string }[];
};
export function createAdminSpecimen(): AdminSpecimen {
  return {
    members: [
      ["taylor", "Taylor Brooks", "Manager", "Active", "Today"],
      ["jordan", "Jordan Richards", "Representative", "Active", "Today"],
      ["alex", "Alex Morales", "Representative", "Active", "Yesterday"],
      ["sarah", "Sarah Lin", "Representative", "Active", "Nov 27"],
      ["morgan", "Morgan Shah", "Representative", "Active", "Nov 27"],
      ["priya", "Priya Kapoor", "Representative", "Active", "Nov 26"],
      ["devin", "Devin Turner", "Representative", "Active", "Nov 25"],
      ["casey", "Casey Wood", "Representative", "Active", "Nov 25"],
      ["riley", "Riley Brooks", "Representative", "Active", "Nov 21"],
      ["sam", "sam.ortiz@northline.example", "Representative", "Invitation expired", "—"],
    ].map(([id, name, role, status, lastActive]) => ({
      id,
      name,
      role: role as AdminSpecimen["members"][number]["role"],
      status,
      lastActive,
    })),
    sources: [
      { id: "dialer", name: "Dialer / phone system", status: "Connected", sync: "Today 06:00" },
      { id: "video", name: "Video meetings", status: "Not connected", sync: "—" },
      { id: "crm", name: "CRM outcomes", status: "Reconnect needed", sync: "Nov 22" },
      { id: "email", name: "Email delivery", status: "Connected", sync: "Today 08:00" },
    ],
  };
}
/** Proposed design matrix only; this never grants application permissions. */
export const proposedPermissions = [
  ["See own conversations", "Yes", "Yes", "Yes"],
  ["See team conversations", "Yes", "No", "Policy"],
  ["See shared examples", "Yes", "Yes", "Yes"],
  ["See peer measurements", "Yes", "No", "Policy"],
  ["Share exchanges", "Yes", "Own only", "No"],
  ["Configure monitoring", "Yes", "No", "No"],
  ["Manage integrations and billing", "No", "No", "Yes"],
  ["Delete conversation data", "No", "Request", "Yes"],
];
export const auditSpecimen = [
  ["Nov 30 09:41", "Taylor Brooks", "Exported report", "Team report · November"],
  ["Nov 29 16:02", "Taylor Brooks", "Corrected speaker label", "Acme · 09:06"],
  ["Nov 29 11:15", "System", "Integration disconnected", "Dialer"],
  ["Nov 28 14:30", "Taylor Brooks", "Assigned objective", "Jordan Richards"],
  ["Nov 27 10:05", "Admin", "Changed role", "Casey Wood → Representative"],
];
