"use client";

import { Icon } from "@/components/icons";
import { PolicySheet } from "@/components/policy-sheet";
import { shownChatTitle } from "@/lib/chat/title";
import { useCanManageHousehold, useHouseholdRole } from "@/components/household-role";
import Link from "next/link";
import { FormEvent,Suspense,useCallback,useEffect,useRef,useState } from "react";
import { useSearchParams } from "next/navigation";
import type { ChatAnswer,ClaimItem,PolicyStatedLimit } from "@/types";
import { POLICY_STATED_LIMIT_LABEL,POLICY_STATED_LIMIT_NOTICE,PRELIMINARY_ASSESSMENT_NOTICE,projectPolicyStatedLimit,policyStatedLimitPresentation } from "@/lib/chat/monetary-boundary";
import { formatMoney } from "@/lib/format/currency";
import { documentCardTitle } from "@/lib/policies/document-name";
import { documentReadLabel, waitsForPassword } from "@/lib/documents/upload-problems";
import { NO_CONNECTION_MESSAGE,send } from "@/components/customer-fetch";
import { customerAnswerText,customerError,customerMessage } from "@/components/customer-text";
import { answerText,codeWords } from "@/components/answer-text";
import { uniqueSteps } from "@/components/next-steps";
import { hasAssessment,withQuestionsOnce } from "@/components/assistant-message";
import { readableDates,sgDate } from "@/components/format-date";
import { AnswerWait,isAnswerStage,type AnswerStageId } from "@/components/answer-wait";
import { SourceList } from "@/components/source-list";
import { AnswerCards,showsCards } from "@/components/answer-cards";
import { InsurerContacts } from "@/components/insurer-contacts";
import { asksWhatToDo, questionWhy } from "@/lib/simple-chat/plain";
import { GENERIC_DISCLAIMER } from "@/lib/chat/generic-disclaimer";
import { StoppedNotice,isStopped } from "@/components/answer-stopped";
import { waitingClock } from "@/components/waiting-clock";
import { LearnLinks } from "@/components/learn-links";
import { sendFailure, catchUpState, alreadySentLast } from "@/components/chat-send-failure";
import { applyReplaced,type ReplacedAnswer } from "@/lib/chat/replaced-live";
import { COVER_NOTE } from "@/lib/chat/cover-note";
import { UpgradeLink, UpgradePrompt, usePlanStatus } from "@/components/plan-status";
import { GuidedAskGate } from "@/components/guided-ask";

/** Display the original citations and quotes in the same order as the
 * benefit's rows. One disclosure per benefit, no merged sources or amounts. */
function limitSourceLabel(limit:PolicyStatedLimit){
  return limit.citation.policyName+(limit.citation.pageStart!=null?" · p. "+limit.citation.pageStart+(limit.citation.pageEnd!=null&&limit.citation.pageEnd!==limit.citation.pageStart?"–"+limit.citation.pageEnd:""):"");
}
function LimitSources({entries}:{entries:PolicyStatedLimit[]}){
  return <details className="policy-limit-source">
    <summary><span>{entries.length===1?"Source: "+limitSourceLabel(entries[0]):"See sources"}</span></summary>
    <div className="policy-limit-evidence-list">{entries.map((limit,i)=><div className="policy-limit-evidence" data-testid="policy-limit-evidence" key={i}>
      <strong>{limit.ownerName?limit.ownerName+" · ":""}{limit.amountText}</strong>
      <small>{limitSourceLabel(limit)}</small>
      <blockquote>{limit.quote}</blockquote>
    </div>)}</div>
  </details>;
}
/** Group identical benefit titles, never money. Each row keeps its own person and
 * printed figure, and its full evidence remains accessible under that benefit. */
function PolicyLimits({limits}:{limits:PolicyStatedLimit[]}){
  const groups=new Map<string,PolicyStatedLimit[]>();
  for(const raw of limits){
    const limit=projectPolicyStatedLimit(raw);
    if(!limit)continue;
    const entries=groups.get(limit.benefitTitle);
    if(entries)entries.push(limit);else groups.set(limit.benefitTitle,[limit]);
  }
  if(!groups.size)return null;
  return <section className="policy-stated-limits" data-testid="policy-stated-limits" aria-label={POLICY_STATED_LIMIT_LABEL}>
    <header className="policy-limits-header">
      <h2>{POLICY_STATED_LIMIT_LABEL}</h2>
      <p>{POLICY_STATED_LIMIT_NOTICE}</p>
    </header>
    <div className="policy-limit-groups">{Array.from(groups,([title,entries])=><section className="policy-limit-group" key={title}>
      <h3>{title}</h3>
      {entries.map((limit, i) => {
        const display=policyStatedLimitPresentation(limit);
        if(!display)return null;
        const source = limitSourceLabel(limit);
        const showSource = entries.some(other => other.ownerName === limit.ownerName
          && other.amountText === limit.amountText && limitSourceLabel(other) !== source);
        return <div className="policy-stated-limit" key={i} data-testid="policy-limit-row">
          <div className="policy-limit-figure">
            {limit.ownerName ? <span className="policy-limit-person">{limit.ownerName}</span> : null}
            <strong>{display.primary}</strong>
          </div>
          {display.qualifier?<small className="policy-limit-row-source" data-testid="policy-limit-qualifier">{display.qualifier}</small>:null}
          {showSource ? <small className="policy-limit-row-source">{source}</small> : null}
        </div>;
      })}
      <LimitSources entries={entries}/>
    </section>)}</div>
  </section>;
}

/** Only a completed preliminary overview has a clear status to put before the
 * narrative. Pending questions, withdrawn answers and plain replies keep their
 * original reading order. The full narrative stays available in the assessment. */
function preliminaryOverview(answer:ChatAnswer|undefined){
  return !!answer&&answer.assessmentKind==="preliminary"&&!answer.invalidated&&!answer.questions.length
    &&!answer.factFinding?.some(plan=>plan.nextQuestions.length)
    &&(answer.claimItems.some(item=>item.status!=="not_applicable")||!!answer.factFinding?.length);
}
function ClaimUploadLink({answer}:{answer:ChatAnswer|undefined}){
  if(!answer?.claimSessionId||!answer.factFinding?.some(plan=>plan.missingDocuments.length))return null;
  return <a className="claim-pack-link evidence-upload-link" href={`/claims/${answer.claimSessionId}`}><Icon name="upload"/><strong>Upload claim documents</strong><span aria-hidden="true">›</span></a>;
}
function PreliminaryNotice({answer}:{answer?:ChatAnswer}){
  return <div className="preliminary-assessment" data-testid="preliminary-assessment">
    <div role="note"><strong>No claim estimate yet</strong><p>Evidence still needs review.</p><p>{PRELIMINARY_ASSESSMENT_NOTICE}</p></div>
    <ClaimUploadLink answer={answer}/>
  </div>;
}

/* V1.1: an answer shows a direct answer, its sources (collapsed), any real
 * uncertainty, and one next question or action. Internal working -- what the
 * system classified the event as, per-contract page/passage counts, ruled-out
 * benefits, reviewer routing, raw errors -- is not shown to households. */
const ANSWER_FAILED="DearPolicy could not finish this answer. Your message is saved.";
/** The server refuses a question longer than this (app/api/chat/route.ts). */
const MAX_QUESTION_LENGTH=2000;
/** Shown when the server gave no words of its own for a household with nobody in it. */
const NO_FAMILY_TEXT="Add a family member first, then ask again.";
/** The chat was changed elsewhere (another tab or window) since this page
 * loaded it: the server refuses to append to a stale copy. */
const CHAT_GONE_TEXT="This chat no longer exists.";
const ALREADY_SENT_TEXT="This message is already in the chat above, so it was not sent again.";
const CONFLICT_TEXT="This chat was updated in another tab or window, or by an answer that finished late, so this message was not sent. Send it again, or reload the chat to see the latest messages.";
const shown=answerText,words=codeWords;
/** From this many saved chats, Previous chats offers a find box. */
const HISTORY_FIND_FROM=6;
/** An answer's next steps, each once and in order, once nothing is waiting on a question (then they sit with the question). */
/** The next steps, then how to reach the insurer as the household's documents print it. While a question is open, the
 * steps and contacts are drawn above it instead (below). */
const nextStepsAfter=(answer?:ChatAnswer)=>{if(answer?.questions.length)return null;const steps=uniqueSteps(answer?.nextSteps);return steps.length||answer?.insurerContacts?.length?<>{steps.length?<div className="next-steps" data-testid="next-step"><strong>{steps.length>1?"Next steps":"Next step"}</strong>{steps.length>1?<ol>{steps.map((step,i)=><li key={i} data-testid="next-step-item">{shown(step)}</li>)}</ol>:<p data-testid="next-step-item">{shown(steps[0])}</p>}</div>:null}<InsurerContacts contacts={answer?.insurerContacts}/></>:null;};
/** When an answer waits on a fact, its question card comes after the cards, the next steps and the insurer's contacts
 * (dj-live-3: steps are never collapsed behind a question). A long answer then hid the one thing that would make it right
 * thousands of pixels down (live check, 14 Dec), so the answer opens with one line that says so and jumps to it. The
 * question itself stays where it is, once. Never on an answer marked out of date. */
function FactQuestionPointer({ target }: { target: string }) {
  const go = (event: React.MouseEvent<HTMLAnchorElement>) => {
    const card = document.getElementById(target); if (!card) return;
    event.preventDefault();
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    card.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
    // A date or written fact is typed in its field, which comes after a "Not sure" button: focus the field, not the button.
    (card.querySelector<HTMLElement>("input:not(:disabled), textarea:not(:disabled)") ?? card.querySelector<HTMLElement>("button:not(:disabled)"))?.focus({ preventScroll: true });
  };
  return <p className="fact-question-pointer" data-testid="fact-question-pointer">One more fact can change this answer. <a className="text-link" href={`#${target}`} onClick={go}>Answer the question below <span aria-hidden="true">↓</span></a></p>;
}
const factQuestionId=(messageId:string,questionId:string)=>`q-${messageId}-${questionId}`.replace(/[^A-Za-z0-9_-]/g,"-");
/** Keeps the open conversation in the address bar, so a reload (or a
 * closed tab reopened from history) returns to it -- and to its pending
 * answer -- instead of starting a new chat. */
function rememberConversation(id:string|null){
  try{const url=new URL(window.location.href);url.searchParams.delete("claim");if(id)url.searchParams.set("conversation",id);else url.searchParams.delete("conversation");window.history.replaceState(window.history.state,"",url.toString());}catch{/* never block the chat */}
}

type Member={id:string;display_name:string;relationship:string;policy_count:number};
const CHAT_MAX_WAIT_MS=6*60_000;
// How often a running answer is checked. A finished answer waits for the next check before it is shown: half this on
// average, all of it at worst (scripts/simple-answer/latency.ts, 15 Nov: the server's own work outside the model is about
// 0.1 s, so a 1 s gap was the largest wait after the model). Each check is one small read; the drains it starts keep their
// own per-instance limits (lib/jobs/request-drain.ts).
const CHAT_POLL_MS=500;
/** A check on the answer that gets no reply is given up after this long, and asked again. */
const CHAT_POLL_TIMEOUT_MS=20_000;
/** A phone loses signal for a moment all the time: the page keeps checking for the answer this long before it says so. */
const CHAT_LOST_MS=60_000;
/** Sending can be slower than other buttons when the site has been idle, so it waits longer before it says so. */
const CHAT_SEND_TIMEOUT_MS=60_000;
const CHAT_LOST_RETRY_MS=2_000;
// Looking again for an answer the page stopped waiting for: a little less often each time, for about a quarter of an hour.
const MOST_LOOKS=20;
const lookAgainIn=(tries:number)=>Math.min(60_000,5_000*1.5**tries);
/** Waits, or stops at once when the person presses Stop. */
function pause(signal:AbortSignal,ms:number){
  return new Promise<void>((resolve,reject)=>{
    const onAbort=()=>{clearTimeout(timer);signal.removeEventListener("abort",onAbort);reject(new DOMException("Cancelled","AbortError"));};
    const timer=setTimeout(()=>{signal.removeEventListener("abort",onAbort);resolve();},ms);
    signal.addEventListener("abort",onAbort,{once:true});
  });
}
/** A first question whose answer never came back may have started its own chat, which nothing on this page knows of: sent
 * again it would be asked twice, and counted twice. In a chat already open the server sees the repeat itself (Critic). */
const MAY_HAVE_ARRIVED="It may still arrive. Refresh this page in a minute and look in your previous chats before you ask again.";
const OTHER_HOUSEHOLD="Another household is open now. Refresh the page to see its chats.";
const HISTORY_FAILED="DearPolicy couldn't load your previous chats.";
// The server refused the question and gave no words a household can use: nothing was saved.
const NOT_TAKEN="DearPolicy couldn\u2019t take this question just now. Wait a minute, then try again.";
// The page had stopped waiting, and the answer turned out to have failed.
const NOT_ANSWERED="DearPolicy couldn\u2019t finish this answer, and the question wasn\u2019t saved.";
// The question was held back because the page could not learn whose household it shows: it is not saved anywhere but in the box.
const NOT_SENT="DearPolicy couldn't load your chats, so your question wasn't sent.";
/** A finished answer, with the earlier answers of the chat it replaced (lib/chat/replaced-live.ts). */
type Finished={answer:ChatAnswer;replaced:ReplacedAnswer[]};
type Message={id?:string;role:"user"|"assistant";content:string;answer?:ChatAnswer;error?:string;conflict?:boolean;noFamily?:boolean;planLimit?:boolean;stopped?:boolean;restored?:boolean};
type SavedChat={id:string;family_member_id:string|null;title:string;updated_at:string;revision:string};
const factFindingStatusCopy:Record<NonNullable<ChatAnswer["factFinding"]>[number]["status"],string>={
  information_needed:"Information needed",evidence_needed:"Evidence needed",reviewer_assessment_needed:"A DearPolicy reviewer will check this",
  policy_condition_unresolved:"Policy condition unresolved",ready_for_evidence_gated_estimate:"Ready for an evidence-based estimate",
};
const preliminaryStatusCopy:Record<NonNullable<ClaimItem["preliminaryStatus"]>,string>={information_needed:"Information needed",evidence_needed:"Evidence needed",reviewer_assessment_needed:"Reviewer assessment needed",policy_condition_unresolved:"Policy condition unresolved",not_applicable:"Not applicable"};
const statusCopy:Record<ClaimItem["status"],string>={likely_applicable:"Likely applicable",potentially_applicable:"Potentially applicable",not_applicable:"Not applicable",needs_document:"Needs checking"};
/** Inline answer control for a promoted fact-finding question that has no
 * tappable options (a date or free text). Submits the question restated with
 * the answer so the conversation model records the right fact without the
 * person retyping the question. */
function InlineAnswer({kind,disabled,onSubmit}:{kind:"text"|"date";disabled:boolean;onSubmit:(value:string)=>void}){
  const [value,setValue]=useState("");
  return <form className="quick-replies inline-answer" onSubmit={event=>{event.preventDefault();const v=value.trim();if(v){onSubmit(v);setValue("");}}}>
    <input type={kind==="date"?"date":"text"} value={value} disabled={disabled} onChange={event=>setValue(event.target.value)} placeholder={kind==="date"?undefined:"Type your answer"} aria-label="Your answer" />
    <button type="submit" disabled={disabled||!value.trim()}>Answer</button>
  </form>;
}

class ConflictError extends Error{}
/** The household has nobody in it yet: the server's own words, with a link to add family members. */
class NoFamilyError extends Error{}
/** This month's questions on the household's plan are used up (app/api/chat/route.ts, code "question_limit"). */
class PlanLimitError extends Error{}
/** The page stopped waiting; the job may still finish on the server, so the answer can still arrive in this chat. */
class StoppedWaiting extends Error{}

/** What the household's library is like right now, so an empty chat says what a first question will be answered from:
 * nothing uploaded yet, documents still being read, or documents that could not be read. */
type Library={total:number;ready:number;partly:number;reading:number;failed:{id:string;name:string;plain:boolean;locked:boolean}[]};
// The scan results a document can be answered from: the same two /api/policies treats as clean (app/api/policies/route.ts).
const READABLE_SCANS=new Set(["scan_clean","not_scanned_prototype"]);
const READING_STATUSES=new Set(["queued","uploaded","extracting","indexing"]);
type LibraryPolicy={id:string;original_filename?:string|null;product_name?:string|null;insurer?:string|null;document_role?:string|null;policy_number?:string|null;processing_status?:string;processing_message?:string|null;processing_error?:string|null;quarantine_status?:string};
function libraryOf(policies:LibraryPolicy[]):Library{
  return {total:policies.length,
    ready:policies.filter(p=>p.processing_status==="ready"&&READABLE_SCANS.has(p.quarantine_status??"")).length,
    // Of those, the ones the Documents page labels anything but plain "Ready": a page not read, amounts not used, a cover reading not finished.
    partly:policies.filter(p=>p.processing_status==="ready"&&READABLE_SCANS.has(p.quarantine_status??"")&&!documentReadLabel({processing_status:"ready",processing_message:p.processing_message??null}).fullyRead).length,
    reading:policies.filter(p=>READING_STATUSES.has(p.processing_status??"")&&(p.quarantine_status??"scan_clean")!=="scan_rejected").length,
    failed:policies.filter(p=>p.processing_status==="failed").map(p=>({id:p.id,name:documentCardTitle({product_name:p.product_name??null,original_filename:p.original_filename??null,insurer:p.insurer,document_role:p.document_role,policy_number:p.policy_number}),plain:!p.product_name?.trim()&&!p.insurer?.trim(),
      // A locked PDF only waits for its password: said as that, never "couldn't be read" (new-household score, 15 Dec).
      locked:waitsForPassword({processing_status:"failed",processing_error:p.processing_error??null})}))};
}

/** Documents were uploaded, but none was read and none is being read: there is nothing a question could be answered from. */
function nothingToAnswer(library:Pick<Library,"total"|"ready"|"reading">):boolean{
  return library.total>0&&library.ready===0&&library.reading===0;
}

/** The empty chat: optional drafts for common questions, alongside free text, plus what the
 * answer can draw on today. */
function ChatWelcome({library,onPick,hasDraft}:{library:Library|null;onPick:(question:string)=>void;hasDraft:boolean}){
  // Only the owner uploads: a member is told who does, and nobody gets the button until the role is known.
  const role=useHouseholdRole();
  const locked=library?.failed.filter(f=>f.locked)??[], unreadable=library?.failed.filter(f=>!f.locked)??[];
  const ready=library?.ready??0, partly=library?.partly??0; // documents DearPolicy has finished reading, from the server's document list
  return <div className="chat-empty" data-testid="chat-welcome">
    {/* Drawn sheets (docs/brand.md wallet of cover): decoration only, no household figure, hidden from screen readers. */}
    {ready===0&&<div className="chat-fan" aria-hidden="true">
      <PolicySheet card="hospital" icon="documents" title="Policy"/>
      <PolicySheet card="ci" icon="documents" title="Schedule"/>
      <PolicySheet card="accident" icon="documents" title="Wording"/>
    </div>}
    {library&&library.total===0?<>
      {role==="member"?<p data-testid="chat-member-nothing-yet"><strong>Nothing has been uploaded yet.</strong> DearPolicy answers only from the household&rsquo;s documents. The household owner adds them, and you can ask here once DearPolicy has read them.</p>
      :role==="owner"?<p><strong>Upload a policy first.</strong> DearPolicy answers only from the documents you upload, so there is nothing to answer from yet.</p>
      :<p data-testid="chat-nothing-yet"><strong>Nothing has been uploaded yet.</strong> DearPolicy answers only from the household&rsquo;s documents, so there is nothing to answer from yet.</p>}
      {role==="owner"&&<Link className="button primary" href="/policies"><Icon name="upload"/>Upload a document</Link>}
    </>:<>
      {/* Nothing read and nothing being read: no invitation to ask, which could only be answered from nothing (new-household score, 15 Dec). */}
      {library&&nothingToAnswer(library)?<p data-testid="chat-nothing-readable"><strong>Nothing can be answered yet.</strong>{/* Each failed upload has its own line below with its step; the general step is said only for uploads those lines leave out (held, quarantined): TE2 round 31 #4. */}{library.failed.length<library.total?<> {role==="member"?"The household owner can see what to do for each one on Documents.":"Documents shows what to do for each one."}</>:null}</p>
      :ready>0?<div className="chat-start-questions"><h2>What would you like to know?</h2><div className="chat-starters">{[{icon:"documents" as const,label:"Cover on file",question:"What cover is shown in the documents?"},{icon:"payments" as const,label:"Premiums",question:"What premiums are shown in the documents?"},{icon:"ask" as const,label:"Help with a claim",question:"What details do you need to explain a possible claim?"}].map(q=><button className="chat-starter" key={q.label} type="button" disabled={hasDraft} onClick={()=>onPick(q.question)}><Icon name={q.icon}/><span>{q.label}</span><span aria-hidden="true">›</span></button>)}</div><p>For a claim, say who and what happened.</p></div>:<p>For a claim, say who and what happened.</p>}
      {/* No count of the documents read: it told the household nothing the lines below don't (TE2 rounds 62 and 63; DC 16 Dec:
          only lines of high value). A partly read one still says what it means for answers. */}
      {ready>0&&partly>0?<p className="chat-library-note" data-testid="chat-ready-note">{partly===1?"One document is":`${partly} documents are`} partly read. Answers may miss details from the unread parts. <Link className="text-link" href="/policies">See Documents</Link></p>:null}
      {library&&library.reading>0?<p className="chat-library-note" role="status">{library.reading===1?"One document is":`${library.reading} documents are`} still being read. You can ask now; answers use {library.reading===1?"it":"them"} once {library.reading===1?"it is":"they are"} ready.</p>:null}
      {library&&unreadable.length?<p className="chat-library-note">{unreadable.length===1?<>{unreadable[0].plain?"One document":<>&ldquo;{unreadable[0].name}&rdquo;</>} couldn&rsquo;t be read, so answers can&rsquo;t use it.</>:<>{unreadable.length} documents couldn&rsquo;t be read, so answers can&rsquo;t use them.</>} <Link className="text-link" href={unreadable.length===1?`/policies#doc-${unreadable[0].id}`:"/policies"}>See Documents →</Link></p>:null}
      {library&&locked.length?<p className="chat-library-note" data-testid="chat-locked-note">{locked.length===1?<>{locked[0].plain?"One PDF needs":<>&ldquo;{locked[0].name}&rdquo; needs</>} its password before answers can use it.</>:<>{locked.length} PDFs need their passwords before answers can use them.</>} {role==="member"?<>The household owner can enter {locked.length===1?"it":"them"} on <Link className="text-link" href={locked.length===1?`/policies#doc-${locked[0].id}`:"/policies"}>Documents</Link>.</>:<Link className="text-link" href={locked.length===1?`/policies#doc-${locked[0].id}`:"/policies"}>Enter {locked.length===1?"it":"them"} in Documents →</Link>}</p>:null}
    </>}
  </div>;
}

const OPENING_SAVED_CHAT="Opening saved chat…";
function ChatContent(){
  const params=useSearchParams();
  // The month's question count for Ask's upgrade line (owner on Free only), read again after each question.
  const planStatus=usePlanStatus();
  const [family,setFamily]=useState<Member[]>([]);
  const [memberId,setMemberId]=useState(params.get("member")??"");
  // The home page's ask box opens a new chat with its question in the box, ready to send (not sent for them).
  const [question,setQuestion]=useState(()=>(params.get("ask")??"").slice(0,MAX_QUESTION_LENGTH));
  const [messages,setMessages]=useState<Message[]>([]);
  const [conversationId,setConversationId]=useState<string|null>(null);
  const [revision,setRevision]=useState(0);
  const [history,setHistory]=useState<SavedChat[]>([]);
  const [historyFind,setHistoryFind]=useState("");
  const [historyCursor,setHistoryCursor]=useState<string|null>(null);
  const [messageCursor,setMessageCursor]=useState<string|null>(null);
  const [busy,setBusy]=useState(false);
  // "" until the server reports a stage of its own: the wait never names a step that is not really happening.
  const [progress,setProgress]=useState("");
  const [stageId,setStageId]=useState<AnswerStageId|null>(null);
  /** What is in the message box right now, read when a send fails (a closure would see the old value). */
  const boxText=useRef("");
  const [queued,setQueued]=useState(false);
  const [progressDetail,setProgressDetail]=useState<{completed:number;total:number}|null>(null);
  const [elapsed,setElapsed]=useState(0);
  const [error,setError]=useState("");
  const [historyError,setHistoryError]=useState("");
  const [confirmDeleteChatId,setConfirmDeleteChatId]=useState<string|null>(null);
  const [confirmClearHistory,setConfirmClearHistory]=useState(false);
  // Saved chats belong to the household: only its owner deletes them (components/household-role). Everyone can ask.
  const canManage=useCanManageHousehold();
  const requestVersion=useRef(0);
  const controller=useRef<AbortController|null>(null);
  const jobId=useRef<string|null>(null);
  const end=useRef<HTMLDivElement|null>(null);
  const latest=useRef<HTMLDivElement|null>(null);
  /** Set when the page changes a message by itself: the person may be reading further up. */
  const keepPlace=useRef(false);
  const composer=useRef<HTMLTextAreaElement|null>(null);
  // Text typed into the box before the page finished loading is kept: React would otherwise hold "" while the box shows
  // the text, and Send would stay greyed out (browser-e2e, 13 Nov).
  useEffect(()=>{const typed=composer.current?.value??"";if(typed)setQuestion(typed.slice(0,MAX_QUESTION_LENGTH));},[]);
  // When the find box leaves (fewer than six chats), its words go too, so a box that comes back starts empty.
  useEffect(()=>{if(history.length<HISTORY_FIND_FROM)setHistoryFind("");},[history.length]);
  /** Document id -> file name, so each source row says which file it is. */
  const [library,setLibrary]=useState<Library|null>(null);
  const loadLibrary=useCallback(async()=>{
    const data=await fetch("/api/policies",{cache:"no-store"}).then(r=>r.ok?r.json():null).catch(()=>null);
    if(!data?.policies)return null;
    const policies=data.policies as LibraryPolicy[];
    const next=libraryOf(policies);setLibrary(next);return next;
  },[]);
  // While documents are being read, the welcome checks again now and then (for up to ten minutes), so it never says
  // "still being read" about a document that is ready.
  useEffect(()=>{
    let live=true,checks=0,timer:ReturnType<typeof setTimeout>|undefined;
    const tick=async()=>{const next=await loadLibrary();if(live&&next&&next.reading>0&&++checks<100)timer=setTimeout(()=>void tick(),6000);};
    void tick();
    return()=>{live=false;if(timer)clearTimeout(timer);};
  },[loadLibrary]);
  // Reading a real policy takes real time on a local GPU, so the indicator has
  // to keep moving and show what stage it is at rather than looking frozen.
  useEffect(()=>{
    if(!busy){setElapsed(0);return;}
    setElapsed(0);
    const started=Date.now();
    const timer=setInterval(()=>setElapsed(Math.round((Date.now()-started)/1000)),1000);
    return ()=>clearInterval(timer);
  },[busy]);
  /** The household whose chats this page shows, from the first list it loaded, its chats or its family. */
  const shownHousehold=useRef<string|null>(null);
  /** Another household may have been opened in another tab: its chats never join this page's. */
  function sameHousehold(data:{householdId?:unknown}){
    if(typeof data.householdId!=="string")return;
    if(shownHousehold.current&&shownHousehold.current!==data.householdId)throw new Error(OTHER_HOUSEHOLD);
    shownHousehold.current=data.householdId;
  }
  async function refreshHistory(cursor?:string|null){
    const response=await send("/api/chat/history?scope=all"+(cursor?"&cursor="+cursor:""),{cache:"no-store"});
    const data=await response.json();
    if(!response.ok||!Array.isArray(data?.conversations))throw new Error(data?.error??HISTORY_FAILED);
    sameHousehold(data);
    setHistory(previous=>cursor?[...previous,...data.conversations]:data.conversations);
    setHistoryCursor(data.nextCursor??null);setHistoryError("");
  }
  function stopLocal(){
    requestVersion.current++;controller.current?.abort();controller.current=null;
    const running=jobId.current;jobId.current=null;
    if(running)void fetch("/api/chat/jobs/"+running,{method:"DELETE"}).catch(()=>undefined);
    setBusy(false);
  }
  function reset(){
    stopLocal();setMessages([]);setConversationId(null);setRevision(0);setMessageCursor(null);setQuestion("");setError("");setMemberId("");rememberConversation(null);
  }
  function accept({answer,replaced}:Finished,version:number){
    if(version!==requestVersion.current)return;
    if(answer.resolvedFamilyMemberId)setMemberId(answer.resolvedFamilyMemberId);
    setConversationId(answer.conversationId??null);setRevision(answer.conversationRevision??0);
    // An earlier answer this one replaced ("Actually it was Daniel, not Grace") is marked now, with the server's own
    // replacement (the one the reopened chat shows): never left on screen unmarked until a reload (TE-ACC-20261116).
    setMessages(previous=>[...applyReplaced(previous,replaced),{role:"assistant",content:answer.summary,answer}]);
  }
  async function waitForJob(id:string,signal:AbortSignal,version:number):Promise<Finished>{
    jobId.current=id;
    // Never an endless spinner: after this long the turn is reported as not
    // finished, with the message kept, whatever the server still says.
    const wait=waitingClock(Date.now(),CHAT_MAX_WAIT_MS,CHAT_LOST_MS);
    for(;;){
      wait.tick(Date.now());
      if(wait.tooLong(Date.now())){jobId.current=null;throw new StoppedWaiting("This is taking much longer than it should, so DearPolicy stopped waiting. Your question is saved, and the answer may still arrive.");}
      if(signal.aborted||version!==requestVersion.current)throw new DOMException("Cancelled","AbortError");
      const asked=Date.now(),response=await send("/api/chat/jobs/"+id,{signal,cache:"no-store",timeoutMs:CHAT_POLL_TIMEOUT_MS});
      const data=await response.json();
      // A gateway's own error page says nothing about the answer either: it is still on its way (Critic).
      if(data?.noConnection||(response.status>=500&&!data?.error)){
        if(wait.lost(asked,Date.now())){jobId.current=null;throw new StoppedWaiting("DearPolicy couldn't be reached while your answer was on its way. Your question is saved, and the answer may still arrive. Check your connection, then open this chat again.");}
        await pause(signal,CHAT_LOST_RETRY_MS);continue;
      }
      wait.tick(Date.now());wait.reached();
      if(!response.ok||!data?.job)throw new Error(data?.error??"DearPolicy lost track of this answer. Please check again in a moment.");
      if(data.job.status==="complete"){jobId.current=null;return {answer:data.result.answer,replaced:Array.isArray(data.replaced)?data.replaced:[]};}
      // A job this page did not cancel ends "cancelled" only when the chat
      // changed under it (lib/chat/jobs.ts: ChatConflict -> cancelled).
      if(data.job.status==="cancelled")throw new ConflictError();
      if(data.job.status==="failed")throw new Error(data.job.error??"DearPolicy couldn't finish this answer");
      if(version===requestVersion.current){
        const p=data.job.progress;
        setQueued(data.job.status==="queued");
        setStageId(isAnswerStage(p?.stageId)?p.stageId:null);
        setProgress(p?.stage?customerMessage(p?.stage,""):"");
        setProgressDetail(p?.total?{completed:p.completed,total:p.total}:null);
      }
      await pause(signal,CHAT_POLL_MS);
    }
  }
  async function restore(id:string,asked?:Message){
    stopLocal();const version=requestVersion.current;
    const abort=new AbortController();controller.current=abort;
    setBusy(true);setError("");setProgress(OPENING_SAVED_CHAT);setStageId(null);setQueued(false);setProgressDetail(null);
    try{
      const response=await send("/api/chat/history/"+id,{signal:abort.signal,cache:"no-store"});
      const data=await response.json();
      if(!response.ok)throw new Error(data.error??"Could not open saved chat");
      if(version!==requestVersion.current)return;
      setConversationId(id);setRevision(data.conversation.revision);rememberConversation(id);
      setMemberId(data.conversation.family_member_id??"");
      setMessageCursor(data.nextCursor??null);
      const stored:Message[]=data.messages.map((m:{id:string;role:Message["role"];content:string;answer_json?:ChatAnswer})=>({id:m.id,role:m.role,content:m.content,answer:m.answer_json??undefined}));
      // "Check for the answer", and it had failed: the question is in no saved chat, so it stays here and goes back in the box.
      const lost=!!asked&&!data.pendingJob&&!holds(stored,data.conversation.revision,asked),free=!boxText.current.trim();
      if(lost&&free)setQuestion(asked.content);
      setMessages(lost?[...stored,{...asked,error:NOT_ANSWERED,stopped:false,restored:free}]:stored);
      if(data.pendingJob){
        // A job that was still running when the tab closed (or the app
        // restarted mid-analysis) needs to be shown as answered, failed, or
        // still in flight -- not silently re-added as a plain, unanswered
        // "You" bubble that looks identical to one nobody ever picked up.
        const pendingMessage:Message={role:"user",content:data.pendingJob.message};
        setMessages(previous=>[...previous,pendingMessage]);
        try{
          accept(await waitForJob(data.pendingJob.id,abort.signal,version),version);
        }catch(e){
          if(version===requestVersion.current&&!(e instanceof DOMException&&e.name==="AbortError")){
            const stopped=e instanceof StoppedWaiting,message=stopped?e.message:customerError(e,ANSWER_FAILED);
            setMessages(previous=>previous.map(m=>m===pendingMessage?{...m,error:message,stopped}:m));
          }
        }
      }
    }catch(e){if(version===requestVersion.current&&!(e instanceof DOMException&&e.name==="AbortError"))setError(customerError(e,"Could not open chat"));}
    finally{if(version===requestVersion.current){setBusy(false);controller.current=null;}}
  }
  // The page stopped waiting, and the answer may have arrived since: it looks by itself when the connection is back or the
  // person comes back to the page. Nobody asked for this look, so it changes nothing on the page until there is something to
  // say: a look that fails, or finds the answer still being worked on, looks again in a while (Test engineer, PR 1616).
  // Never while a question is on its way or something is typed.
  const lookAgain=useRef<()=>void>(()=>undefined);
  const looking=useRef(false),nextLook=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  const mayLook=useRef<()=>boolean>(()=>false);
  /** Whether the chat on the server holds this very question with its answer. The same question asked earlier in the chat is
   * not this one: the chat has moved on since, or holds it as often as the page does. */
  function holds(shown:Message[],now:number,asked:Message):boolean{
    const times=(list:Message[])=>list.filter(m=>m.role==="user"&&m.content.trim()===asked.content.trim()&&(m===asked||!m.error)).length;
    // Another question asked since, on another device, does not make this one unsaved (Critic, PR 1616).
    return (alreadySentLast(shown,asked.content)&&now>revision)||times(shown)>=times(messages);
  }
  async function lookQuietly(id:string,asked:Message,version:number,tries:number,missing:number){
    if(looking.current||tries>MOST_LOOKS)return;
    looking.current=true;let again=false,notSaved=missing;
    try{
      const response=await send("/api/chat/history/"+id,{cache:"no-store"});
      const chat=await response.json();
      const state=response.ok&&Array.isArray(chat?.messages)?catchUpState(chat):null;
      if(version!==requestVersion.current||!mayLook.current())return;
      if(!state){again=!!chat?.noConnection;return;}
      if(chat.pendingJob){again=true;notSaved=0;return;}
      const shown:Message[]=chat.messages.map((m:{id:string;role:Message["role"];content:string;answer_json?:ChatAnswer})=>({id:m.id,role:m.role,content:m.content,answer:m.answer_json??undefined}));
      if(holds(shown,state.revision,asked)){
        setRevision(state.revision);setMemberId(state.memberId);setMessageCursor(state.cursor);setMessages(shown);
        return;
      }
      // The answer failed on the server: neither it nor the question was kept. Asked twice, as an answer being saved this
      // moment may be in neither list. The question stays, and goes back in the box.
      if(++notSaved<2){again=true;return;}
      keepPlace.current=true;
      setQuestion(asked.content);
      setMessages(previous=>previous.map(m=>m===asked?{...m,error:NOT_ANSWERED,stopped:false,restored:true}:m));
    }catch{/* the notice and its button are still there */}
    finally{looking.current=false;if(again){clearTimeout(nextLook.current);nextLook.current=setTimeout(()=>{if(mayLook.current())void lookQuietly(id,asked,version,tries+1,notSaved);},lookAgainIn(tries));}}
  }
  useEffect(()=>{
    const asked=messages[messages.length-1];
    mayLook.current=()=>!busy&&!!conversationId&&!question.trim()&&!!asked?.stopped&&document.visibilityState==="visible"&&navigator.onLine;
    lookAgain.current=()=>{if(conversationId&&asked&&mayLook.current())void lookQuietly(conversationId,asked,requestVersion.current,0,0);};
  });
  useEffect(()=>{
    const look=()=>lookAgain.current();
    window.addEventListener("online",look);document.addEventListener("visibilitychange",look);
    return()=>{clearTimeout(nextLook.current);window.removeEventListener("online",look);document.removeEventListener("visibilitychange",look);};
  },[]);
  async function olderMessages(){
    if(!conversationId||!messageCursor||busy)return;
    const version=requestVersion.current;
    try{
      const response=await fetch("/api/chat/history/"+conversationId+"?cursor="+messageCursor);
      const data=await response.json();if(!response.ok)throw new Error(data.error??"Could not load older messages");
      if(version!==requestVersion.current)return;
      setMessages(previous=>[...data.messages.map((m:{id:string;role:Message["role"];content:string;answer_json?:ChatAnswer})=>({id:m.id,role:m.role,content:m.content,answer:m.answer_json??undefined})),...previous]);
      setMessageCursor(data.nextCursor??null);
    }catch(e){setError(customerError(e,"Could not load messages"));}
  }
  /** After a refused send the page is behind its own chat: take the chat as it now stands (revision, person, messages) so the
   * next send is not refused the same way, and keep the failed message and its note at the end. Never sends anything. */
  async function catchUp(id:string,version:number,text:string){
    try{
      const response=await fetch("/api/chat/history/"+id,{cache:"no-store"});
      // A chat deleted elsewhere is refused forever: say so, instead of "send it again" (Test engineer F2, #594).
      if(response.status===404&&version===requestVersion.current){
        setMessages(previous=>previous.map((m,i)=>i===previous.length-1&&m.role==="user"?{...m,error:CHAT_GONE_TEXT+" Start a new chat to ask again.",conflict:false}:m));
        return;
      }
      const chat=await response.json();
      const state=response.ok?catchUpState(chat):null;
      if(!state||version!==requestVersion.current)return;
      setRevision(state.revision);setMemberId(state.memberId);setMessageCursor(state.cursor);
      const shown=chat.messages.map((m:{id:string;role:Message["role"];content:string;answer_json?:ChatAnswer})=>({id:m.id,role:m.role,content:m.content,answer:m.answer_json??undefined}));
      // The chat already ends with this very message (an earlier send of it was stored but its answer never reached this
      // page): do not draw it twice or offer to send it again, which would ask twice (Test engineer F1, #594).
      // The server saves a message and its answer together, so the chat ends with the answer: compare with the last message
      // the household sent, not the last message.
      const stored=alreadySentLast(shown,text);
      if(stored){
        if(boxText.current.trim()===text)setQuestion("");
        setMessages(previous=>{const failed=previous[previous.length-1];return failed&&failed.role==="user"?[...shown,{...failed,error:ALREADY_SENT_TEXT,conflict:false,restored:false}]:shown;});
        return;
      }
      setMessages(previous=>{const failed=previous[previous.length-1];return failed&&failed.role==="user"?[...shown,failed]:previous;});
    }catch{/* the Reload button still works */}
  }
  async function sendText(text:string,personChoiceId?:string){
    text=text.trim();if(!text||busy)return;
    const version=++requestVersion.current,abort=new AbortController();controller.current=abort;
    const userMessage:Message={role:"user",content:text};
    setMessages(previous=>[...previous,userMessage]);setQuestion("");setBusy(true);setError("");setProgress("");setStageId(null);setQueued(false);setProgressDetail(null);
    try{
      // Neither list has said whose page this is yet: ask first, so a question never goes to a household the page doesn't know (Test engineer, PR 1566).
      if(!shownHousehold.current)await refreshHistory().catch(e=>{throw customerError(e,NOT_SENT)===NO_CONNECTION_MESSAGE?e:new Error(NOT_SENT);});
      if(version!==requestVersion.current)return;
      const response=await send("/api/chat",{method:"POST",headers:{"content-type":"application/json"},signal:abort.signal,timeoutMs:CHAT_SEND_TIMEOUT_MS,
        body:JSON.stringify({familyMemberId:memberId||null,scope:memberId?"member":"family",
          question:text,conversationId,conversationRevision:conversationId?revision:undefined,asynchronous:true,
          timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone,personChoiceId,household:shownHousehold.current})});
      const data=await response.json().catch(()=>({}));
      if(!response.ok){const said=typeof data.error==="string"?data.error:"",kind=sendFailure(response.status,said,data.code);if(kind==="no_family")throw new NoFamilyError(said);if(data.code==="question_limit"&&said)throw new PlanLimitError(said);if(kind==="conflict")throw new ConflictError();if(data.noConnection&&response.status===504&&!conversationId)throw new Error(MAY_HAVE_ARRIVED);
        // Refused, so nothing was saved: words that say nothing to a household ("Forbidden") never become "Your message is saved".
        throw new Error(response.status<500?customerMessage(/^invalid request\.?$/i.test(said.trim())?"":said,NOT_TAKEN):said||"DearPolicy couldn't answer just now");}
      if(typeof data?.jobId!=="string")throw new Error("DearPolicy couldn't answer just now");
      if(version!==requestVersion.current)return;
      setConversationId(data.conversationId);setRevision(data.conversationRevision);rememberConversation(data.conversationId??null);
      const resolved=data.familyMemberId??"";setMemberId(resolved);
      const finished=await waitForJob(data.jobId,abort.signal,version);accept(finished,version);
      if(version===requestVersion.current)await refreshHistory().catch(()=>undefined);
    }catch(e){
      // Marking the message itself -- instead of only a page-level banner --
      // is what stops a failed send from looking like a message that simply
      // never got a reply: the person can see exactly which of their
      // messages didn't go through, and why, right where they sent it.
      if(version===requestVersion.current&&!(e instanceof DOMException&&e.name==="AbortError")){
        const said=String((e as {message?:unknown}|null)?.message??"");
        const kind=e instanceof NoFamilyError?"no_family":e instanceof ConflictError?"conflict":sendFailure(null,said);
        const noFamily=kind==="no_family",conflict=kind==="conflict",planLimit=e instanceof PlanLimitError;
        const stopped=e instanceof StoppedWaiting;
        const message=planLimit?said:noFamily?customerMessage(said,NO_FAMILY_TEXT):conflict?CONFLICT_TEXT:stopped?e.message:customerError(e,ANSWER_FAILED);
        // The unsent text goes back into the box, ready to send again -- unless something new is already typed there, or
        // the page only stopped waiting: that answer may still arrive, and sending again would ask twice.
        const restored=!stopped&&!boxText.current.trim();
        if(restored)setQuestion(text);
        setMessages(previous=>previous.map(m=>m===userMessage?{...m,error:message,conflict,noFamily,planLimit,stopped,restored}:m));
        if(conflict&&conversationId)void catchUp(conversationId,version,text);
      }
    }
    finally{if(version===requestVersion.current){jobId.current=null;setBusy(false);controller.current=null;}if(planStatus.status?.upgrade)planStatus.refresh();}
  }
  async function removeChat(id:string){
    // Inline arm-then-confirm avoids window.confirm()'s tab-freezing blocking
    // dialog (see the Delete button below) while keeping a deliberate second
    // click before anything irreversible happens.
    if(confirmDeleteChatId!==id){setConfirmDeleteChatId(id);return;}
    setConfirmDeleteChatId(null);
    if(id===conversationId)reset();
    try{
      const response=await fetch("/api/chat/history",{method:"DELETE",headers:{"content-type":"application/json"},body:JSON.stringify({conversationId:id,household:shownHousehold.current})});
      const data=await response.json();if(!response.ok)throw new Error(data.error??"Could not delete chat");
      await refreshHistory();
    }catch(e){setHistoryError(customerError(e,"Could not delete chat"));}
  }
  async function clearHistory(){
    if(!confirmClearHistory){setConfirmClearHistory(true);return;}
    setConfirmClearHistory(false);
    reset();setHistoryError("");
    try{
      const response=await fetch("/api/chat/history",{method:"DELETE",headers:{"content-type":"application/json"},
        body:JSON.stringify({scope:"all",household:shownHousehold.current})});
      const data=await response.json();if(!response.ok)throw new Error(data.error??"Could not clear history");
      await refreshHistory();
    }catch(e){setHistoryError(customerError(e,"Could not clear history"));}
  }
  useEffect(()=>{
    let live=true;
    fetch("/api/family").then(async r=>{const data=await r.json().catch(()=>null);if(!r.ok||!Array.isArray(data?.family))throw new Error("DearPolicy couldn't load your family members. Please refresh the page.");return data;}).then(data=>{
      if(!live)return;sameHousehold(data);const members=data.family;setFamily(members);
    }).catch(e=>{if(live)setError(customerError(e,"DearPolicy couldn't load your family members. Please refresh the page."));}).finally(()=>{
      const saved=params.get("conversation")??params.get("claim");if(live&&saved)void restore(saved);
    });
    return()=>{live=false;controller.current?.abort();requestVersion.current++;};
  },[]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(()=>{
    const abort=new AbortController();
    send("/api/chat/history?scope=all",{signal:abort.signal,cache:"no-store"}).then(async response=>{
      const data=await response.json();if(!response.ok||!Array.isArray(data?.conversations))throw new Error(data?.error??HISTORY_FAILED);
      if(!abort.signal.aborted){sameHousehold(data);setHistory(data.conversations);setHistoryCursor(data.nextCursor??null);setHistoryError("");}
    }).catch((e)=>{if(!abort.signal.aborted)setHistoryError(customerError(e,HISTORY_FAILED));});
    return()=>abort.abort();
  },[]);
  // A completed answer can arrive before the history refresh finishes.
  // Target it once and leave the reader in place when history catches up.
  const answerShown=messages[messages.length-1]?.role==="assistant";
  const showWait=busy&&(!answerShown||progress===OPENING_SAVED_CHAT);
  // A new answer scrolls to its FIRST line (a long answer read from the top,
  // not from its disclaimer); while a message is sending, the pending bubble
  // at the bottom stays in view.
  useEffect(()=>{
    if(keepPlace.current){keepPlace.current=false;return;}
    const behavior:ScrollBehavior=typeof window!=="undefined"&&window.matchMedia?.("(prefers-reduced-motion: reduce)").matches?"auto":"smooth";
    if(!showWait&&!messages.length)return;
    if(!showWait&&answerShown&&latest.current){latest.current.scrollIntoView({behavior,block:"start"});return;}
    end.current?.scrollIntoView({behavior,block:"end"});
  },[messages,answerShown,showWait]);
  useEffect(()=>{boxText.current=question;},[question]);
  // Tab can land behind the sticky composer even when the browser considers
  // the control in view. Measure after native focus scrolling, including zoom.
  function revealChatFocus(event:React.FocusEvent<HTMLDivElement>){
    const target=event.target;
    if(!target.matches(":focus-visible"))return;
    requestAnimationFrame(()=>{
      const form=composer.current?.form;
      if(!form||document.activeElement!==target)return;
      const rect=target.getBoundingClientRect();
      const overlap=rect.bottom+8-form.getBoundingClientRect().top;
      const room=rect.top-(parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop)||0);
      if(overlap>0&&room>0)window.scrollBy({top:Math.min(overlap,room),behavior:"instant"});
    });
  }
  async function ask(event:FormEvent){event.preventDefault();await sendText(question);}
  /** Enter sends and Shift+Enter starts a new line, on a keyboard. On a
   * touch screen Enter stays a new line: the Send button is right there. */
  function sendOnEnter(event:React.KeyboardEvent<HTMLTextAreaElement>){
    if(event.key!=="Enter"||event.shiftKey||event.nativeEvent.isComposing)return;
    if(typeof window!=="undefined"&&window.matchMedia?.("(pointer: coarse)").matches)return;
    event.preventDefault();void sendText(question);
  }
  // The box grows with what is typed (up to a limit), so a phone keeps most
  // of the screen for the answer.
  useEffect(()=>{const box=composer.current;if(!box)return;box.style.height="auto";box.style.height=Math.min(box.scrollHeight,240)+"px";},[question]);
  const active=family.find(m=>m.id===memberId);

  // Matches every word typed, in any order, against the chat's title and whose chat it is.
  // Only while the box is on screen: a list that drops below the threshold (a chat deleted) is never left filtered.
  const findWords=history.length>=HISTORY_FIND_FROM?historyFind.toLowerCase().split(/\s+/).filter(Boolean):[];
  // Two saved chats with the same question, person and day would read alike; those two also show the time.
  // Titles that differ only in capitals or spaces read alike, so they count as the same question.
  const sameTitle=(a:string,b:string)=>a.normalize("NFC").trim().replace(/\s+/g," ").toLowerCase()===b.normalize("NFC").trim().replace(/\s+/g," ").toLowerCase();
  const chatPerson=(chat:SavedChat)=>family.find(p=>p.id===chat.family_member_id)?.display_name??"Whole family";
  const chatWhen=(chat:SavedChat)=>{const day=sgDate(chat.updated_at);const twin=history.some(o=>o.id!==chat.id&&sameTitle(o.title,chat.title)&&o.family_member_id===chat.family_member_id&&sgDate(o.updated_at)===day);return twin?day+", "+new Date(chat.updated_at).toLocaleTimeString("en-SG",{hour:"numeric",minute:"2-digit"}):day;};
  const foundChats=findWords.length?history.filter(chat=>{const hay=(chat.title+" "+(family.find(p=>p.id===chat.family_member_id)?.display_name??"Whole family")).toLowerCase();return findWords.every(w=>hay.includes(w));}):history;
  return <div className="page chat-page">
    <header className="chat-header">
      <div><h1><span className="title-icon"><Icon name="ask"/></span>Ask DearPolicy</h1></div>
      {/* Who the chat is about shows once someone is chosen; until then the welcome says to name who. */}
      <div className="chat-head-actions">{active?<div className="auto-context"><strong><Icon name="person"/> Asking about {active.display_name}</strong><span>Mention someone else to switch.</span></div>:null}<button className="button secondary compact" onClick={reset}><Icon name="plus"/>New chat</button></div>
    </header>
    {/* From 8 of the month's questions, an owner on Free sees one upgrade line here, above the chat, where the sticky
        box never covers it (components/plan-status.tsx). */}
    <UpgradePrompt place="ask"/>
    {/* A first-time user has no previous chats: the empty panel is left out rather than shown as "Previous chats · 0". */}
    {history.length||historyCursor?<details className="chat-history"><summary>Previous chats · {findWords.length?`${foundChats.length} of `:""}{history.length}{historyCursor?"+":""}</summary>
      {/* Many saved chats ask nearly the same thing (live check, 14 Dec): a find box over the loaded titles and names. */}
      {history.length>=HISTORY_FIND_FROM?<div className="field history-find"><label htmlFor="history-find">Find a chat</label><input id="history-find" type="search" value={historyFind} onChange={e=>{setHistoryFind(e.target.value);setConfirmClearHistory(false);setConfirmDeleteChatId(null);}} placeholder="A word from the question, or a name" autoComplete="off" aria-describedby={historyCursor?"history-find-note":undefined}/>{historyCursor?<small id="history-find-note" className="field-note">Looks in the chats loaded so far. Load more chats to look further back.</small>:null}</div>:null}
      {!history.length?<p>No previous chats yet.</p>:!foundChats.length?<p data-testid="history-find-none" role="status">No saved chat matches these words.</p>:<ul>{foundChats.map(chat=><li key={chat.id}>
        <button className="history-open" disabled={busy} onClick={()=>void restore(chat.id)} aria-current={conversationId===chat.id?"true":undefined}>{shownChatTitle(chat.title)}<small>{chatPerson(chat)} · {chatWhen(chat)}</small></button>
        {canManage&&<button className={`mini-button${confirmDeleteChatId===chat.id?" danger armed":""}`} onClick={()=>void removeChat(chat.id)} aria-label={"Delete chat: "+shownChatTitle(chat.title)+", "+chatPerson(chat)+", "+chatWhen(chat)}>{confirmDeleteChatId===chat.id?"Confirm delete":"Delete"}</button>}
        {confirmDeleteChatId===chat.id&&<button className="mini-button" onClick={()=>setConfirmDeleteChatId(null)}>Cancel</button>}
      </li>)}</ul>}
      {historyCursor?<button className="mini-button" onClick={()=>void refreshHistory(historyCursor).catch(()=>setHistoryError("Could not load more chats."))}>Load more chats</button>:null}
      {historyError?<p role="alert">{historyError}</p>:null}
      {/* Deleting every chat sits after the list, away from the heading, and not while a find narrows the list. */}
      {canManage?(findWords.length?null:<div className="history-actions"><button className={`mini-button${confirmClearHistory?" danger armed":""}`} disabled={!history.length} onClick={clearHistory}>{confirmClearHistory?"Confirm delete all":"Delete all chats"}</button>{confirmClearHistory&&<button className="mini-button" onClick={()=>setConfirmClearHistory(false)}>Cancel</button>}</div>):<p className="muted owner-only-note" data-testid="owner-only-note">Only the household owner can delete saved chats.</p>}
    </details>:historyError?<div className="alert" role="alert" data-testid="history-failed"><span>{historyError===NO_CONNECTION_MESSAGE?HISTORY_FAILED+" Check your connection and try again.":historyError} </span><button className="mini-button" type="button" onClick={()=>void refreshHistory().catch(e=>setHistoryError(customerError(e,HISTORY_FAILED)))}>Try again</button></div>:null}
    <div className="chat-window" aria-live="polite" onFocusCapture={revealChatFocus}>
      {!messages.length&&!busy?<ChatWelcome library={library} hasDraft={!!question.trim()} onPick={text=>{setQuestion(text);composer.current?.focus();}}/>:null}
      {messageCursor?<button className="mini-button" disabled={busy} onClick={()=>void olderMessages()}>Load older messages</button>:null}
      {withQuestionsOnce(messages).map((message,index,all)=><div className={"message "+message.role} key={message.id??index} ref={index===messages.length-1?latest:undefined}>
        <div className="message-label">{message.role==="user"?"You":"DearPolicy"}</div><div className="message-body">{/* Round 6: a question is presented once, by its card below; the body never repeats it. */}
          {/* An answer that arrives with checked statements is shown as cards (bottom line, one card per amount, sources one tap
              away); the same text otherwise, as before. A claim assessment keeps its own layout. */}
          {message.role==="assistant"&&message.answer?.questions.length&&!message.answer.invalidated&&index===messages.length-1&&(showsCards(message.answer)||uniqueSteps(message.answer.nextSteps).length||message.answer.insurerContacts?.some(c=>c.items?.length))?<FactQuestionPointer target={factQuestionId(message.id??String(index),message.answer.questions[0].id)}/>:null}
          {message.role==="assistant"&&preliminaryOverview(message.answer)?<PreliminaryNotice answer={message.answer}/>:null}
          {(()=>{const cards=message.role==="assistant"&&showsCards(message.answer);return <>
          {cards?<AnswerCards answer={message.answer as Parameters<typeof AnswerCards>[0]["answer"]} render={text=>readableDates(customerAnswerText(shown(text)))} prose={[message.content??"",...(message.answer!.details??[])]} sources={<SourceList citations={message.answer!.citations}/>} after={nextStepsAfter(message.answer)} stepsFirst={asksWhatToDo(all.slice(0,index).reverse().find(m=>m.role==="user")?.content)}/>:null}
          {/* A turn that stopped before answering is drawn as a stop, with one tap to a narrower question. */}
          {cards?null:message.role==="assistant"&&isStopped(message.answer,message.content)?<StoppedNotice text={readableDates(customerAnswerText(message.content))} question={all.slice(0,index).reverse().find(m=>m.role==="user")?.content} people={family.map(m=>({id:m.id,name:m.display_name}))} onAsk={(text,id)=>{setQuestion(text.slice(0,MAX_QUESTION_LENGTH));if(id)setMemberId(id);composer.current?.focus();}}/>
          :message.role==="assistant"?(message.content&&!preliminaryOverview(message.answer)?<p>{readableDates(customerAnswerText(message.content))}</p>:null):<p>{message.content}</p>}
          {!cards&&message.answer&&!hasAssessment(message.answer)&&message.answer.questions.length?message.answer.details.map((detail,i)=><p key={"d"+i}>{shown(detail)}</p>):null}
          </>;})()}
          {message.answer?.invalidated?<div className="alert" role="note" data-testid="answer-invalidated" data-reason={message.answer.invalidated.reason}><strong>{message.answer.invalidated.reason==="superseded"?"Replaced.":"Out of date."}</strong> {({policy_deleted:"A policy document this answer relied on has been deleted, so it no longer describes your cover.",documents_added:"Documents have been added since this answer, so it may no longer be right.",person_unlinked:"Someone this answer was about has since been removed from the document it relied on.",superseded:"This answer was replaced by the corrected answer below."} as Record<string,string>)[message.answer.invalidated.reason]??"This answer no longer describes your cover."}</div>:null}
          {/* dj-live-3: while a question is open, the supported practical steps are shown ahead of it (never collapsed behind it). */}
          {(()=>{const steps=uniqueSteps(message.answer?.nextSteps);return message.answer?.questions.length?<>{steps.length?<div className="next-steps" data-testid="next-step"><strong>{steps.length>1?"Next steps":"Next step"}</strong>{steps.length>1?<ol>{steps.map((step,i)=><li key={i} data-testid="next-step-item">{shown(step)}</li>)}</ol>:<p data-testid="next-step-item">{shown(steps[0])}</p>}</div>:null}<InsurerContacts contacts={message.answer.insurerContacts}/></>:null;})()}
          {message.answer?.questions.map(q=><div className="fact-question" key={q.id} id={factQuestionId(message.id??String(index),q.id)}><div className="question-label">A fact that changes this answer</div><strong>{shown(q.text)}</strong>{questionWhy(q.why)?<small>{shown(questionWhy(q.why))}</small>:null}
            <div className="quick-replies">{(q.id==="claim_person"||q.id==="rag_person")&&message.answer?.personCandidates?.length?message.answer.personCandidates.map(p=><button key={p.id} disabled={busy||index!==messages.length-1} onClick={()=>void sendText(p.label,p.id)}>{p.label}</button>):q.options?.map(option=><button key={option} disabled={busy||index!==messages.length-1} onClick={()=>void sendText(option)}>{option}</button>)}</div>
            {/* A date or a free-text fact is answered in place: the reply
                restates the question so the fact it answers is unambiguous. */}
            {q.id!=="claim_person"&&q.id!=="rag_person"&&(q.type==="date"||q.type==="text")?<InlineAnswer kind={q.type==="date"?"date":"text"} disabled={busy||index!==messages.length-1} onSubmit={value=>void sendText(q.text.replace(/\?\s*$/,"")+": "+value)} />:null}
          </div>)}
          {/* One question at a time, always answerable: when the turn asks
              nothing directly but the fact-finding plan still needs facts,
              the first open question gets the same highlighted, tappable
              treatment instead of sitting in a bullet list nobody answers.
              Tapping restates the question with the answer so the recorded
              fact is unambiguous. */}
          {message.answer&&!message.answer.questions.length?(()=>{const plans=message.answer?.factFinding??[];const active=plans.find(plan=>plan.nextQuestions.length);const q=active?.nextQuestions[0];if(!active||!q)return null;
            const remaining=plans.reduce((n,plan)=>n+plan.nextQuestions.length,0)-1;
            const reply=(text:string)=>void sendText(q.text.replace(/\?\s*$/,"")+": "+text);
            const locked=busy||index!==messages.length-1;
            return <div className="fact-question" key={q.id}><div className="question-label">{active.subjectName?active.subjectName+" · ":""}{active.label}{remaining>0?` · ${remaining} more question${remaining===1?"":"s"} after this`:""}</div><strong>{shown(q.text)}</strong>{questionWhy(q.why)?<small>{shown(questionWhy(q.why))}</small>:null}
              {q.type==="yes_no"?<div className="quick-replies">{["Yes","No","Not sure"].map(option=><button key={option} disabled={locked} onClick={()=>reply(option)}>{option}</button>)}</div>
              :q.type==="choice"&&q.options?.length?<div className="quick-replies">{q.options.map(option=><button key={option} disabled={locked} onClick={()=>reply(option)}>{option}</button>)}</div>
              :<InlineAnswer kind={q.type==="date"?"date":"text"} disabled={locked} onSubmit={reply} />}
            </div>;})():null}
          {!preliminaryOverview(message.answer)?<ClaimUploadLink answer={message.answer}/>:null}
          {/* Questions and evidence requests come before the full assessment. */}
          {(()=>{const detail=<>
          {message.answer?.factFinding?.length?<div className="fact-finding" data-testid="fact-finding"><h2>What’s needed</h2><div className="fact-finding-list">{message.answer.factFinding.map((plan,i)=><div className="fact-finding-plan" key={i} data-status={plan.status}>
            <div className="fact-finding-head"><h3>{plan.subjectName?plan.subjectName+" · ":""}{plan.label}</h3><span className="fact-finding-status">{factFindingStatusCopy[plan.status]}</span></div>
            {plan.missingDocuments.length?<p className="fact-finding-documents">{plan.missingDocuments.join("; ")}</p>:null}
            {plan.reportedAmountsIgnored.length?<p className="fact-finding-reported">Reported amounts don’t count toward cover or payouts.</p>:null}
          </div>)}</div></div>:null}
          {message.answer?.assessmentKind==="preliminary"&&!preliminaryOverview(message.answer)?<PreliminaryNotice/>:null}
          {message.answer?.policyStatedLimits?.length?<PolicyLimits limits={message.answer.policyStatedLimits}/>:null}
          {(()=>{
            const facts=message.answer?.knownFacts;
            const factList=facts?.length?<div className="known-facts"><strong>What we know</strong><div>{facts.map((f,i)=><span key={i}>{shown(f)}</span>)}</div></div>:null;
            const results=message.answer?.claimItems.some(item=>item.status!=="not_applicable")?<div className="claim-results">{message.answer.claimItems.filter(item=>item.status!=="not_applicable").map((item,i)=><div className={"claim-result "+item.status} key={i}>
            <div className="claim-result-head"><strong>{item.title}</strong><span>{statusCopy[item.status]}</span></div>{item.preliminaryStatus?<span className="preliminary-status">{preliminaryStatusCopy[item.preliminaryStatus]}</span>:null}<p>{shown(item.reason)}</p>
            {item.conditions.length?<details className="claim-conditions"><summary>{item.conditions.length===1?"1 condition":item.conditions.length+" conditions"}</summary><ul>{item.conditions.map((c,j)=><li key={j}>{shown(c)}</li>)}</ul></details>:null}
          </div>)}</div>:null;
            return preliminaryOverview(message.answer)&&(message.content||factList||results)?<details className="preliminary-narrative" data-testid="preliminary-narrative">
              <summary>Full assessment</summary>{factList}{message.content?<p>{readableDates(customerAnswerText(message.content))}</p>:null}{results}
            </details>:<>{factList}{results}</>;
          })()}
          {message.answer?.composition?<div className="claim-composition">
            <div className="composition-totals"><small>Indicative estimate · from reviewed evidence · the insurer decides</small>
              <div>{message.answer.composition.totalsByCurrency.length?message.answer.composition.totalsByCurrency.map(t=><strong key={t.currency}>{t.amountText}</strong>):<strong>No amount calculated yet</strong>}</div>
              <p>{message.answer.composition.disclaimer}</p>
            </div>
            {message.answer.composition.policies.map(policy=><div className="composition-policy" key={policy.policyId}>
              <div className="composition-policy-head"><strong>{policy.policyLabel}</strong>{policy.subtotalsByCurrency.length?<span>{policy.subtotalsByCurrency.map(s=>s.amountText).join(" + ")}</span>:null}</div>
              {policy.benefits.map(b=><div className={"composition-benefit "+b.status} key={b.calculationId}>
                <div className="composition-benefit-head"><span>{b.benefitCategory}</span><strong>{b.status==="included"?b.payableAmountText:"—"}</strong><em>{b.status==="included"?"Included in total":b.status==="needs_document"?"Needs a document":b.status==="needs_review"?"Needs review":b.status==="excluded"?"Excluded":"Blocked"}</em></div>
                {b.status!=="included"&&b.blockedReasons.length?<p className="composition-blocked-reason">{shown(b.blockedReasons.join(" "))}</p>:null}
                {b.deductionReferences.length||b.capReferences.some(c=>c.applied)?<details className="composition-why"><summary>Why this amount?</summary>
                  {b.rawAmount!==b.payableAmount?<p>Calculated amount before deductions: {formatMoney(b.rawAmount,b.currency)}</p>:null}
                  {b.deductionReferences.map((d,i)=><p key={i}>−{d.amountText} · {words(d.reason)}</p>)}
                  {b.capReferences.filter(c=>c.applied).map((c,i)=><p key={i}>Capped by {c.label} ({words(c.scope).toLowerCase()}): {c.amountDeductedText} deducted, cap {c.amountText}</p>)}
                </details>:null}
                {b.evidenceReferences.length?<div className="composition-evidence">{b.evidenceReferences.map((e,i)=><span key={i}>{e.label??"Policy wording"} · page {e.pageStart}{e.pageEnd!==e.pageStart?"–"+e.pageEnd:""}</span>)}</div>:null}
              </div>)}
            </div>)}
            {message.answer.composition.alternativeGroups.length?<div className="composition-alternatives"><strong>Alternative benefits · policy pays only one</strong>{message.answer.composition.alternativeGroups.map(g=><ul key={g.compositionGroupId}>{g.benefits.map(b=><li key={b.calculationId}>{b.benefitCategory} — {b.status==="included"&&b.payableAmountText?b.payableAmountText:"not counted in any total"}{b.calculationId===g.selectedBenefitCalculationId?" · selected (higher amount)":" · not selected"}</li>)}</ul>)}</div>:null}
            {message.answer.composition.outstandingQuestions.length?<div className="composition-outstanding"><strong>Still needed to finish this calculation</strong><ul>{message.answer.composition.outstandingQuestions.map((q,i)=><li key={i}>{shown(q)}</li>)}</ul></div>:null}
          </div>:null}
          {message.answer?.claimSessionId&&message.answer.mode==="claim_assessment"&&message.answer.claimItems.length?<a className="claim-pack-link" href={`/api/claims/${message.answer.claimSessionId}/pack`}>Download the claim pack (PDF)</a>:null}
          {message.answer?.portfolioItems?.length?<div className="policy-table-scroll"><table className="chat-policy-table"><caption>Personal policy inventory</caption><thead><tr><th>Family member</th><th>Policy</th><th>Confirmed cover</th><th>Active status</th></tr></thead><tbody>{message.answer.portfolioItems.map(item=><tr key={item.id}><td data-label="Family member">{item.ownerName}</td><td data-label="Policy">{item.policyName}</td><td data-label="Confirmed cover">{item.confirmed?item.coverages.map((c,i)=><div key={i}>{c.productName??c.category}{c.amount!=null?(c.currency?" · "+formatMoney(c.amount,c.currency):" · "+c.amount.toLocaleString()+" (currency not stated)"):""}</div>):"Personal evidence needs review"}</td><td data-label="Active status" title={item.currentness?.detail}>{item.currentness?.label??"Not checked"}</td></tr>)}</tbody></table></div>:null}
          {/* Round 13: on a claim answer, what applies to every card is said once, under its own heading. */}
          {message.answer?.mode==="claim_assessment"&&message.answer.details.length&&message.answer.claimItems.some(item=>item.status!=="not_applicable")
            ?<div className="claim-before" data-testid="claim-before"><strong>Before you claim</strong>{message.answer.details.map((detail,i)=><p key={i}>{shown(detail)}</p>)}</div>
            :message.answer&&!hasAssessment(message.answer)&&message.answer.questions.length?null:message.role==="assistant"&&showsCards(message.answer)?null:message.answer?.details.map((detail,i)=><p key={i}>{shown(detail)}</p>)}
          {message.answer?.reviewCoverage&&!message.answer.reviewCoverage.complete?<div className="review-coverage partial" data-testid="answer-uncertainty"><p>DearPolicy could not check every part of your documents for this, so this is not a finding that it is missing.</p></div>:null}
          {/* V1.5: every saved next step, in order, each once (a repeated step is shown once) -- never only the first. While a
              question is waiting for an answer they are drawn above it. */}
          {message.role==="assistant"&&showsCards(message.answer)?null:nextStepsAfter(message.answer)}
          {message.answer?.citations.length&&!(message.role==="assistant"&&showsCards(message.answer))?<details className="citations"><summary>Sources</summary><SourceList citations={message.answer.citations}/></details>:null}
          </>;return detail;})()}
          {/* Only a notice about this answer itself (an estimate is not a payout); the general note is said once, under the box. */}
          {message.answer?.disclaimer&&message.answer.disclaimer.trim()!==GENERIC_DISCLAIMER&&!(message.answer.assessmentKind==="preliminary"&&message.answer.disclaimer.trim()===PRELIMINARY_ASSESSMENT_NOTICE)&&!isStopped(message.answer,message.content)?<div className="answer-disclaimer">{message.answer.disclaimer}</div>:null}
          {/* Knowledge library: general explanations of terms this answer uses (static, never changes the answer). */}
          {message.role==="assistant"&&message.answer&&!isStopped(message.answer,message.content)?<LearnLinks texts={[message.content.replace(COVER_NOTE," "),...(message.answer.details??[]),...(message.answer.claimItems??[]).flatMap(item=>[item.reason,...(item.conditions??[])])]}/>:null}
        </div>
        {message.error?(message.planLimit
          ?<div className="alert message-inline-error" role="alert" data-testid="chat-plan-limit"><strong>Not sent.</strong><span> {message.error}</span><UpgradeLink/></div>
          :message.noFamily
          ?<div className="alert error message-inline-error" role="alert" data-testid="chat-no-family"><strong>Not sent.</strong><span> {message.error}</span><Link className="mini-button" href="/family">Add family members</Link></div>
          :message.conflict
          ?<div className="alert error message-inline-error" role="alert" data-testid="chat-conflict"><strong>Not sent.</strong><span> {message.error}</span>{conversationId?<button type="button" className="mini-button" disabled={busy} onClick={()=>void restore(conversationId)}>Reload this chat</button>:null}</div>
          :message.stopped
          ?<div className="alert message-inline-error" role="alert" data-testid="chat-stopped-waiting"><strong>Still not answered.</strong><span> {message.error}</span>{conversationId?<button type="button" className="mini-button" disabled={busy} onClick={()=>void restore(conversationId,message)}>Check for the answer</button>:null}</div>
          :message.error.startsWith(MAY_HAVE_ARRIVED)
          ?<div className="alert message-inline-error" role="alert" data-testid="chat-may-have-arrived"><strong>No answer yet.</strong><span> {message.error}</span></div>
          :<div className="alert error message-inline-error" role="alert"><strong>This didn&rsquo;t go through.</strong><span> {message.error.replace(/\.?\s*$/,".")} {(message.error.startsWith(CHAT_GONE_TEXT)||message.error.startsWith(ALREADY_SENT_TEXT))?"":message.restored&&index===messages.length-1&&!busy?"Your question is back in the box below, ready to send again.":"Send it again when you’re ready."}</span></div>):null}
      </div>)}
      {showWait?<div className="message assistant"><div className="message-label">DearPolicy</div>
        <AnswerWait label={progress} stageId={stageId} detail={progressDetail} elapsed={elapsed} queued={queued}/></div>:null}
      {error?<div className="alert error" role="alert"><strong>Something went wrong.</strong><span> {error}</span></div>:null}<div ref={end} className="chat-end"/>
    </div>
    {/* Nothing uploaded yet: the welcome above says so and what happens next; a box that can only be answered from nothing,
        and the footer repeating the welcome's "answers only from…" line, are left out until a document is on file (TE2
        round 88 #1). Never while a chat is open. */}
    {library?.total===0&&!messages.length&&!busy?null:<>
    <form className="chat-composer" onSubmit={ask}><textarea ref={composer} aria-label="Message to DearPolicy" aria-describedby="chat-length" value={question} maxLength={MAX_QUESTION_LENGTH} onChange={e=>setQuestion(e.target.value.slice(0,MAX_QUESTION_LENGTH))} onKeyDown={sendOnEnter} placeholder="Ask anything about your policies…" rows={2}/>
      <small id="chat-length" className={"chat-length"+(question.length>=MAX_QUESTION_LENGTH*0.9?" near-limit":"")+(question.length>=MAX_QUESTION_LENGTH*0.8?" visible":"")} aria-live="polite">{question.length.toLocaleString()} / {MAX_QUESTION_LENGTH.toLocaleString()}{question.length>=MAX_QUESTION_LENGTH?" — that’s the limit for one message. Split a longer story into two messages.":""}</small>
      {busy&&question.trim()?<small className="chat-wait-hint" role="status">You can send this once the answer above arrives.</small>:null}
      <button disabled={busy||!question.trim()} className="button primary" type="submit">Send<Icon name="arrowRight"/></button></form>
    {/* Said to owner and member alike: a member uploads nothing (TE2 round 84 #5). */}
    <p className="chat-disclaimer" data-testid="chat-disclaimer">DearPolicy answers only from household documents. Your insurer decides any claim.</p>
    </>}
  </div>;
}
export default function ChatPage(){return <Suspense fallback={<div className="page">Loading…</div>}><GuidedAskGate><ChatContent/></GuidedAskGate></Suspense>;}

