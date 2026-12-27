"use client";

import { createContext, useContext, type ReactNode } from "react";
import Link from "next/link";
import { Icon } from "@/components/icons";

import type { GuidedEntryMode } from "@/lib/release/guided-entry-mode";
export type { GuidedEntryMode } from "@/lib/release/guided-entry-mode";
// Server layout always supplies the mode. Missing provider is not permission to show free text.
const ModeContext = createContext<GuidedEntryMode>("unavailable");
export function GuidedEntryProvider({ mode, children }: { mode: GuidedEntryMode; children: ReactNode }) {
  return <ModeContext.Provider value={mode}>{children}</ModeContext.Provider>;
}
export function useGuidedEntryMode() { return useContext(ModeContext); }

export function GuidedClaimsUnavailable() {
  const mode = useGuidedEntryMode();
  return <div className="page" data-testid="guided-claims-unavailable">
    <header className="page-header"><div><h1><span className="title-icon"><Icon name="claims"/></span>Past events</h1>
      <p className="lead">Past claim assessments and claim estimates aren’t available in this guided beta.</p></div></header>
    <div className="empty-card">
      <p>Your insurer decides any claim. You can still read your policy documents.</p>
      {mode === "guided" && <Link className="button primary" href="/chat">Check a policy fact</Link>}
      <p><Link className="text-link" href="/policies">Open Documents</Link></p>
      <p>{mode === "guided" ? "The household owner can manage previous chats in Ask and export or delete the household in settings." : "Previous chat management is temporarily unavailable. The household owner can still export or delete the household in settings."}</p>
      <Link className="text-link" href="/household">Household settings</Link>
    </div>
  </div>;
}
