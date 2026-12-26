"use client";
import { StartHousehold } from "@/components/start-household";

/** Round 5 (item 2): where "Permanently delete household" lands: says what happened and offers what can be done next. */
export default function HouseholdDeletedPage() {
  return <StartHousehold testid="household-deleted" eyebrow="Household deleted" title="Your household has been deleted."
    lead="Its family members, documents, claims and chats have been removed, and DearPolicy no longer uses any of them. You can still sign in with the same email."
    footnote="A new household starts empty. You add your family and upload your documents again." />;
}
