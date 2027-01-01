/**
 * Singapore schemes: plain-English articles about national schemes for Singapore Citizens and Permanent Residents.
 *
 * GENERAL EDUCATION ONLY, like the rest of the library, but unlike the general guides these name schemes and state
 * official figures. Rules (checked by scripts/learn/learn-content-test.ts):
 * - Facts come only from official government pages (cpf.gov.sg, moh.gov.sg, mas.gov.sg, gov.sg) or the insurer that
 *   runs a scheme. No third-party sites. Each article lists its sources and the day they were checked.
 * - Every figure sits in a "fact" or "table" block that names its source. Money is written "S$", never a bare "$".
 * - No insurer or plan is recommended or ranked. Nothing says what a particular person will be paid.
 * Rules change: when a source changes, update the fact and the checkedOn date together.
 */
import type { LearnGuide, LearnSource } from "./content";

const SG = { code: "SG", name: "Singapore" } as const;
const CHECKED = "2026-11-12";

const SRC = {
  msl: { label: "CPF Board: MediShield Life", url: "https://www.cpf.gov.sg/member/healthcare-financing/medishield-life" },
  mslDeductible: { label: "CPF Board: What is the MediShield Life deductible?", url: "https://www.cpf.gov.sg/service/article/what-is-the-medishield-life-deductible" },
  mslClaim: { label: "CPF Board: What can you claim under MediShield Life?", url: "https://www.cpf.gov.sg/member/infohub/educational-resources/what-can-you-claim-under-medishieldlife" },
  ip: { label: "CPF Board: Integrated Shield Plan", url: "https://www.cpf.gov.sg/member/healthcare-financing/getting-supplementary-coverage/integrated-shield-plan" },
  ipRiders: { label: "Ministry of Health: New requirements for Integrated Shield Plan riders", url: "https://www.moh.gov.sg/newsroom/new-requirements-for-integrated-shield-plan-riders-to-strengthen-sustainability-of-private-health-insurance-and-address-rising-healthcare-costs/", published: "Nov 2025" },
  csl: { label: "CPF Board: CareShield Life", url: "https://www.cpf.gov.sg/member/healthcare-financing/careshield-life" },
  cslPayout: { label: "CPF Board: What is the monthly payout amount for CareShield Life?", url: "https://www.cpf.gov.sg/service/article/what-is-the-monthly-payout-amount-for-careshield-life" },
  cslJoining: { label: "CPF Board: CareShield Life enrolment from 1 January 2026", url: "https://www.cpf.gov.sg/service/article/who-can-still-enrol-in-careshield-life-after-1-january-2026" },
  dps: { label: "CPF Board: Insuring to protect your dependants", url: "https://www.cpf.gov.sg/member/account-services/providing-for-your-loved-ones/insuring-to-protect-your-dependants" },
  dpsPremiums: { label: "CPF Board: Great Eastern Life's contract as DPS administrator extended to 2028 (premium table)", url: "https://www.cpf.gov.sg/member/infohub/news/news-releases/cpf-board-extends-great-eastern-lifes-contract-dependants-protection-scheme-administrator-to-2028" },
  dpsEntry: { label: "CPF Board: DPS eligibility and application ages (comparison table)", url: "https://www.cpf.gov.sg/member/infohub/news/news-releases/cpf-members-to-enjoy-higher-sum-assured-increased-coverage-for-dependants-protection-scheme" },
  dpsCover: { label: "CPF Board: What is the Dependants' Protection Scheme?", url: "https://www.cpf.gov.sg/service/article/what-is-the-dependants-protection-scheme" },
  medisave: { label: "CPF Board: Using your MediSave savings", url: "https://www.cpf.gov.sg/member/healthcare-financing/using-your-medisave-savings" },
  nomination: { label: "CPF Board: Making a CPF nomination", url: "https://www.cpf.gov.sg/member/account-services/providing-for-your-loved-ones/making-a-cpf-nomination" },
  hps: { label: "CPF Board: Protect your home: insurance for your HDB flat", url: "https://www.cpf.gov.sg/member/infohub/educational-resources/protect-your-home-insurance-for-your-hdb-flat" },
  hpsBenefits: { label: "CPF Board: 3 benefits of the Home Protection Scheme", url: "https://www.cpf.gov.sg/member/infohub/educational-resources/3-benefits-of-the-home-protection-scheme" },
  hpsExpansion: { label: "CPF Board: Expanded Home Protection Scheme eligibility from 26 May 2025", url: "https://www.cpf.gov.sg/service/article/when-will-the-home-protection-scheme-hps-be-expanded-to-cover-more-members-with-certain-pre-existing-health-conditions-to-obtain-hps-coverage-at-a-higher-premium-rate-i-e-with-premium-loading" },
  hpsExemption: { label: "CPF Board: How can I be granted an exemption from the Home Protection Scheme?", url: "https://www.cpf.gov.sg/service/article/how-can-i-be-granted-an-exemption-from-the-home-protection-scheme" },
  hpsSteps: { label: "CPF Board: HPS exemption calculator and application steps", url: "https://www.cpf.gov.sg/member/tools-and-services/calculators/home-protection-scheme-exemption" },
  hpsLoading: { label: "CPF Board: What is premium loading for Home Protection Scheme?", url: "https://www.cpf.gov.sg/service/article/what-is-premium-loading-for-home-protection-scheme" },
  eldershield: { label: "CPF Board: ElderShield", url: "https://www.cpf.gov.sg/member/healthcare-financing/eldershield" },
  medifund: { label: "Ministry of Health: MediFund", url: "https://www.moh.gov.sg/managing-expenses/schemes-and-subsidies/medifund" },
  chas: { label: "Ministry of Health: Community Health Assist Scheme (CHAS)", url: "https://www.moh.gov.sg/managing-expenses/schemes-and-subsidies/chas" },
} satisfies Record<string, LearnSource>;
const CHECKED_13NOV = "2026-11-13";
const CHECKED_15NOV = "2026-11-15";

export const SINGAPORE_GUIDES: LearnGuide[] = [
  {
    slug: "sg-medishield-life",
    group: "singapore",
    icon: "hospital",
    region: SG,
    checkedOn: "2027-01-01",
    sources: [SRC.msl, SRC.mslClaim, SRC.ip, SRC.mslDeductible],
    keywords: ["medishield", "medisheld", "medishield life", "msl", "hospital insurance", "basic health insurance", "medisave", "deductible", "co-insurance", "B2", "C ward"],
    title: "What is MediShield Life?",
    summary: "Singapore's basic health insurance for every Citizen and PR: what it helps pay for, and how a hospital bill is shared.",
    sections: [
      { heading: "In one line", blocks: [
        { kind: "fact", source: 0, text: "MediShield Life is a national health insurance that helps pay large hospital bills and some costly outpatient treatments. All Singapore Citizens and Permanent Residents are automatically covered, for life, whatever their age or health." },
      ] },
      { heading: "What it helps pay for", blocks: [
        { kind: "tiles", caption: "The three kinds of cost CPF Board lists.", tiles: [
          { icon: "hospital", title: "Hospital stays and day surgery", text: "Helps with large hospital bills." },
          { icon: "illness", title: "Costly outpatient treatment", text: "Such as kidney dialysis, cancer drugs and radiotherapy." },
          { icon: "home", title: "Longer-term care", text: "Community hospitals and inpatient palliative care." },
        ] },
      ] },
      { heading: "How a hospital bill is shared", blocks: [
        { kind: "p", text: "MediShield Life pays part of a bill, not all of it. The rest can be paid from MediSave, up to limits, and in cash." },
        { kind: "steps", caption: "The order CPF Board describes.", steps: [
          { icon: "receipt", title: "Claimable amount", text: "The bill is adjusted for ward and treatment type, then claim limits apply." },
          { icon: "fixed", title: "Deductible", text: "A fixed amount you pay first, once each policy year." },
          { icon: "percent", title: "Co-insurance", text: "A percentage of the claimable amount you pay after the deductible." },
          { icon: "shield", title: "MediShield Life pays the rest", text: "Of the claimable amount, up to the limits." },
        ] },
        { kind: "fact", source: 3, text: "For admissions or treatments on or after 1 June 2026, the deductible ranges from S$500 to S$4,500. It depends on ward class, treatment type and age (next birthday at the start of the policy year). The deductible applies once per policy year. Amounts paid towards it across claims in that year add up." },
        { kind: "fact", source: 1, text: "The co-insurance rate falls from 10% to 5% and then 3% as the claim amount gets larger." },
        { kind: "fact", source: 1, text: "The maximum claim limit is S$200,000 per policy year, with no lifetime limit. You pay any part of a bill above the claim limits." },
        { kind: "fact", source: 1, text: "Cover is highest for subsidised treatment in Class B2 and C wards. In higher ward classes or for non-subsidised treatment, a smaller part of the bill is claimable." },
      ] },
      { heading: "Paying for it", blocks: [
        { kind: "fact", source: 0, text: "Premiums can be paid in full from your own MediSave or a family member's. The Government gives subsidies and support so that everyone can stay covered." },
      ] },
      { heading: "How it fits with other health cover", blocks: [
        { kind: "layers", caption: "MediShield Life is the base layer. Integrated Shield Plans and riders are optional layers from private insurers.", layers: [
          { icon: "rider", title: "Rider (optional)", text: "An add-on to an Integrated Shield Plan that helps reduce co-payment." },
          { icon: "insurer", title: "Integrated Shield Plan (optional)", text: "A private insurer's extra cover, for higher ward classes and private hospitals." },
          { icon: "shield", title: "MediShield Life (everyone)", text: "Basic cover for all Citizens and PRs, for life." },
        ] },
        { kind: "p", text: "Read more in \"Integrated Shield Plans and riders\" in this section." },
      ] },
      { heading: "Check yourself", blocks: [
        { kind: "cards", prompt: "Myth or fact? Tap each card.", cards: [
          { front: "\"MediShield Life pays my whole hospital bill.\"", back: "No. You pay the deductible and co-insurance, and anything above the claim limits. MediSave can help with your share, up to limits." },
          { front: "\"I need to sign up for MediShield Life.\"", back: "No. All Singapore Citizens and Permanent Residents are covered automatically." },
          { front: "\"A higher ward class means MediShield Life covers more.\"", back: "The reverse. Cover is highest for subsidised B2 and C wards; in higher classes a smaller part of the bill is claimable." },
        ] },
        { kind: "quiz", question: "Someone with only MediShield Life chooses a Class A ward. Compared with a subsidised B2 ward, how much of the bill can MediShield Life usually help with?",
          options: ["A larger part", "A smaller part", "The whole bill"],
          answer: 1, explain: "CPF Board says cover is highest for subsidised B2 and C wards. In higher ward classes the bill is first adjusted down, so a smaller part is claimable." },
      ] },
    ],
  },
  {
    slug: "sg-integrated-shield-plans",
    group: "singapore",
    icon: "rider",
    region: SG,
    checkedOn: CHECKED,
    sources: [SRC.ip, SRC.ipRiders],
    keywords: ["integrated shield", "integrated shield plan", "ip", "isp", "shield plan", "rider", "riders", "co-payment rider", "private hospital", "A ward", "B1", "additional withdrawal limit", "awl", "what can I add to medishield", "medisheld rider"],
    title: "Integrated Shield Plans and riders",
    summary: "What you can add on top of MediShield Life, how it is paid for, and the rider rules that changed in April 2026.",
    sections: [
      { heading: "In one line", blocks: [
        { kind: "fact", source: 0, text: "An Integrated Shield Plan combines MediShield Life with extra private insurance from a private insurer. A rider is an optional add-on to that plan that helps reduce your co-payment." },
        { kind: "layers", caption: "Each layer sits on the one below. You can only hold one Integrated Shield Plan at a time.", layers: [
          { icon: "rider", title: "Rider (optional)", text: "Helps reduce co-payment. Bought together with the plan." },
          { icon: "insurer", title: "Integrated Shield Plan (optional)", text: "Extra cover from a private insurer." },
          { icon: "shield", title: "MediShield Life (everyone)", text: "The base layer inside every plan." },
        ] },
      ] },
      { heading: "What the extra cover is for", blocks: [
        { kind: "tiles", caption: "What CPF Board says an Integrated Shield Plan adds.", tiles: [
          { icon: "hospital", title: "Higher wards and private hospitals", text: "Class A or B1 wards in public hospitals, and private hospitals." },
          { icon: "person", title: "Choice of doctor", text: "Choose your doctor and see specialists without a referral." },
        ] },
        { kind: "fact", source: 0, text: "You can only be covered by one Integrated Shield Plan at a time." },
      ] },
      { heading: "Paying for a plan", blocks: [
        { kind: "fact", source: 0, text: "The MediShield Life part of the premium can be paid in full from MediSave. The private part can be paid from MediSave only up to the Additional Withdrawal Limit for your age; the rest is paid in cash." },
        { kind: "table", source: 0, caption: "Additional Withdrawal Limits, per year, by age next birthday", head: ["Age next birthday", "Limit"], rows: [["40 and below", "S$300"], ["41 to 70", "S$600"], ["71 and above", "S$900"]] },
        { kind: "fact", source: 0, text: "Premiums rise with age and, CPF Board notes, could be up to five times MediShield Life premiums in your 70s or 80s. It suggests checking you can keep paying, especially after retirement." },
      ] },
      { heading: "Riders: the April 2026 rules", blocks: [
        { kind: "fact", source: 1, text: "From 1 April 2026, new riders may no longer cover the minimum Integrated Shield Plan deductible set by the Ministry of Health." },
        { kind: "fact", source: 1, text: "The minimum deductible ranges from S$1,500 to S$3,500 per policy year and varies by ward class (MOH's table, November 2025; it may be updated)." },
        { kind: "fact", source: 1, text: "A rider must still leave you a co-payment of at least 5%. The yearly cap on that co-payment is now at least S$6,000, not counting the deductible, and applies to eligible claims such as panel or pre-authorised claims." },
        { kind: "fact", source: 1, text: "Insurers decide their own approach for riders people already hold. Anyone who bought a rider that does not meet the new rules on or after 27 November 2025 must be told it will move to one that does, no later than their next renewal after 1 April 2028." },
        { kind: "flow", caption: "Who pays what on a bill under a plan with a new rider, in the order the Ministry of Health describes.", items: [
          { icon: "fixed", title: "You pay the deductible", text: "A new rider cannot cover the minimum deductible." },
          { icon: "percent", title: "You pay a co-payment", text: "A minimum share of the bill, capped each year for eligible claims." },
          { icon: "insurer", title: "Plan and rider pay the rest", text: "Of the claimable amount, up to the policy's limits." },
        ] },
        { kind: "p", text: "MediSave can be used for the deductible and co-payment, within the withdrawal limits. Your own plan and rider documents set the exact deductible, co-payment, limits and whether a claim counts as panel or pre-authorised." },
      ] },
      { heading: "Check yourself", blocks: [
        { kind: "cards", prompt: "Tap each card.", cards: [
          { front: "Can a new rider cover my deductible?", back: "Not the minimum deductible set by the Ministry of Health, for riders sold from 1 April 2026." },
          { front: "Can I hold two Integrated Shield Plans?", back: "No. CPF Board says you can only be covered by one Integrated Shield Plan at a time." },
          { front: "Can MediSave pay my whole plan premium?", back: "Only the MediShield Life part in full. The private part only up to the Additional Withdrawal Limit for your age; the rest is cash." },
          { front: "Which plan should I choose?", back: "DearPolicy does not recommend or rank insurers or plans. CPF Board suggests weighing the cover you want against premiums you can afford for life." },
        ] },
        { kind: "quiz", question: "Under the rider rules from 1 April 2026, what is the lowest co-payment a rider can leave you with on a claim?",
          options: ["Nothing at all", "At least 5%", "At least half the bill"],
          answer: 1, explain: "The Ministry of Health kept the minimum 5% co-payment. A yearly cap of at least S$6,000 then limits it for eligible claims, not counting the deductible." },
      ] },
    ],
  },
  {
    slug: "sg-careshield-life",
    group: "singapore",
    icon: "disability",
    region: SG,
    checkedOn: "2027-01-01",
    sources: [SRC.csl, SRC.cslJoining, SRC.cslPayout],
    keywords: ["careshield", "careshield life", "csl", "eldershield", "long-term care", "severe disability", "activities of daily living", "adl", "disability insurance"],
    title: "What is CareShield Life?",
    summary: "Long-term care insurance that pays monthly cash for life if you become severely disabled. Who is covered and how claims work.",
    sections: [
      { heading: "In one line", blocks: [
        { kind: "fact", source: 0, text: "CareShield Life is a long-term care insurance scheme. It pays monthly cash, for life, if you develop severe disability, wherever in the world you live." },
      ] },
      { heading: "Who is covered", blocks: [
        { kind: "tiles", caption: "When you join depends on the year you were born.", tiles: [
          { icon: "person", title: "Born 1980 or later", text: "Covered automatically from age 30, even with a pre-existing condition or disability." },
          { icon: "family", title: "Born 1979 or earlier", text: "Joining is usually optional. Different rules apply to new Citizens and PRs." },
        ] },
        { kind: "fact", source: 0, text: "Those born in 1980 or later are covered automatically once they turn 30, or from 1 October 2020, whichever is later. Those born between 1970 and 1979 who were insured under ElderShield 400 and had not developed severe disability were enrolled automatically from 1 December 2021." },
        { kind: "fact", source: 1, text: "From 1 January 2026, people born in 1979 or earlier can join voluntarily only if they have no pre-existing disability." },
        { kind: "fact", source: 0, text: "Those who join voluntarily have a 60-day free-look period." },
        { kind: "fact", source: 0, text: "For people born in 1979 or earlier who became Singapore Citizens or PRs from 1 October 2020, joining is compulsory if they meet the disability rule. For status granted through 31 December 2025, they must have no severe disability. For status granted from 1 January 2026, they must have no disability." },
      ] },
      { heading: "When it pays: 3 of 6 daily activities", blocks: [
        { kind: "fact", source: 0, text: "You can claim once a Ministry of Health-accredited assessor finds you cannot carry out at least 3 of these 6 activities of daily living. Payouts continue for as long as that remains the case." },
        { kind: "tiles", caption: "The six activities of daily living, as CPF Board lists them.", tiles: [
          { icon: "wash", title: "Washing", text: "In the bath or shower, including getting in and out." },
          { icon: "dress", title: "Dressing", text: "Putting on and taking off clothes and any aids." },
          { icon: "feed", title: "Feeding", text: "Feeding yourself once food is ready." },
          { icon: "toilet", title: "Toileting", text: "Using the toilet or managing bowel and bladder." },
          { icon: "walk", title: "Walking or moving around", text: "From room to room on a level floor." },
          { icon: "transfer", title: "Transferring", text: "From bed to chair or wheelchair, and back." },
        ] },
      ] },
      { heading: "How much it pays", blocks: [
        { kind: "fact", source: 2, text: "The potential monthly payout rises each year until age 67 or a successful claim, whichever comes first. It is paid in cash for as long as you remain severely disabled and insured." },
        { kind: "p", text: "If you are 66 or younger, your rate depends on the calendar year you first met the payout criteria. Applying later does not increase that rate. See the Agency for Integrated Care’s CareShield Life FAQ 9." },
        { kind: "fact", source: 2, text: "For example, someone born in 1980 who first qualified at age 46 in 2026 would receive S$689 a month on a successful claim while still eligible." },
      ] },
      { heading: "Premiums and claims", blocks: [
        { kind: "fact", source: 0, text: "Premiums can be paid in full from MediSave, and family can help from their own MediSave. You pay until age 67, or for 10 years after joining if later, and stay covered for life. Subsidies are available, and no one loses cover because they cannot afford premiums." },
        { kind: "fact", source: 0, text: "Claims are made online through the Agency for Integrated Care's portal with Singpass. The disability assessment costs S$100 at a clinic or S$250 for a house call; the first assessment is free, and the fee is refunded with the first payout if you are assessed as severely disabled." },
        { kind: "fact", source: 0, text: "Optional supplements can add to CareShield Life cover, for example with higher monthly payouts." },
      ] },
      { heading: "Check yourself", blocks: [
        { kind: "cards", prompt: "Tap each card.", cards: [
          { front: "Does CareShield Life pay my hospital bills?", back: "That is not what it is for. It pays monthly cash while you are severely disabled. MediShield Life is the scheme that helps with large hospital bills." },
          { front: "Do payouts stop if I move overseas?", back: "No. CPF Board says you stay covered, can claim and receive payouts wherever you live." },
          { front: "Who decides whether I qualify?", back: "A Ministry of Health-accredited assessor checks which daily activities you cannot do." },
        ] },
        { kind: "quiz", question: "How many of the six activities of daily living must a person be unable to do for CareShield Life to pay?",
          options: ["Any 1", "At least 3", "All 6"],
          answer: 1, explain: "Payouts start once an accredited assessor finds you cannot do at least 3 of the 6, and continue while that stays true." },
      ] },
    ],
  },
  {
    slug: "sg-dependants-protection-scheme",
    group: "singapore",
    icon: "family",
    region: SG,
    checkedOn: "2027-01-01",
    sources: [SRC.dps, SRC.dpsPremiums, SRC.dpsCover, SRC.dpsEntry],
    keywords: ["dps", "dependants protection scheme", "dependant protection scheme", "dependents protection scheme", "cpf life insurance", "term life", "death", "terminal illness", "total permanent disability", "tpd"],
    title: "What is the Dependants' Protection Scheme?",
    summary: "Basic term life cover linked to CPF: who is covered, the sum assured, yearly premiums, and how to stop or claim.",
    sections: [
      { heading: "In one line", blocks: [
        { kind: "fact", source: 0, text: "The Dependants' Protection Scheme (DPS) is a term life insurance scheme. It gives you and your family basic financial protection if you die, or have a terminal illness or total permanent disability. It is run solely by Great Eastern Life." },
        { kind: "tiles", caption: "The three events DPS covers.", tiles: [
          { icon: "life", title: "Death", text: "Next of kin make the claim." },
          { icon: "illness", title: "Terminal illness", text: "When certified." },
          { icon: "disability", title: "Total permanent disability", text: "When certified." },
        ] },
      ] },
      { heading: "Who is covered", blocks: [
        { kind: "fact", source: 3, text: "For Singapore Citizens and PRs aged 21 or older but under 65, a valid CPF working contribution triggers automatic DPS cover, subject to good health." },
        { kind: "fact", source: 3, text: "Singapore Citizens and PRs who are not automatically covered can apply directly to Great Eastern Life if they are at least 16 but under 65. Eligibility depends on good health." },
      ] },
      { heading: "How much cover, and what it costs", blocks: [
        { kind: "fact", source: 2, text: "The sum assured is S$70,000 through the policy year in which you turn 60. From the policy anniversary when your age at your last birthday is 60, it is S$55,000 through the policy year in which you turn 65." },
        { kind: "table", source: 1, caption: "Yearly DPS premium by age at last birthday", head: ["Age", "Yearly premium", "Sum assured"], rows: [
          ["34 and below", "S$18", "S$70,000"], ["35 to 39", "S$30", "S$70,000"], ["40 to 44", "S$50", "S$70,000"],
          ["45 to 49", "S$93", "S$70,000"], ["50 to 54", "S$188", "S$70,000"], ["55 to 59", "S$298", "S$70,000"], ["60 to 64", "S$298", "S$55,000"],
        ] },
        { kind: "fact", source: 1, text: "Cover lasts one year at a time and is renewed automatically each year before your 65th birthday." },
      ] },
      { heading: "Keeping it, or stopping it", blocks: [
        { kind: "flow", caption: "How DPS cover runs, as CPF Board describes it.", items: [
          { icon: "approve", title: "Automatic cover", text: "Ages 21 to 64, with a valid CPF working contribution and subject to good health." },
          { icon: "renewal", title: "Renews each year", text: "Automatically, before your 65th birthday." },
          { icon: "decide", title: "Can be stopped", text: "At any time, by contacting Great Eastern Life." },
        ] },
        { kind: "fact", source: 0, text: "DPS is not compulsory. You can end it at any time by contacting Great Eastern Life. To rejoin later you must declare your health, and cover depends on good health." },
        { kind: "fact", source: 0, text: "Premiums rise with age. CPF Board's examples of people who may not need DPS: those whose dependants are grown up and independent, those with enough savings to leave their dependants, and those with enough private life or term insurance." },
        { kind: "fact", source: 0, text: "From early 2025, the CPF Special Account closes at age 55, which may affect how your DPS premium is paid. CPF Board suggests arranging another way to pay if you want to keep the cover." },
      ] },
      { heading: "Check yourself", blocks: [
        { kind: "cards", prompt: "Tap each card.", cards: [
          { front: "Do I have to sign up for DPS?", back: "For Citizens and PRs aged 21 or older but under 65, cover starts automatically with a valid CPF working contribution, subject to good health. Those aged 16 or older but under 65 without automatic cover can apply. Anyone who opted out must apply to rejoin." },
          { front: "Who makes a claim if the member dies?", back: "The member's next of kin. CPF Board points to Great Eastern Life's DPS pages for how to claim." },
          { front: "Is DPS my only life cover?", back: "Check your documents. Many people also hold private life or term policies; DearPolicy can list the ones you upload." },
        ] },
        { kind: "quiz", question: "An insured member is 62. What is the most DPS covers them for?",
          options: ["S$70,000", "S$55,000", "Nothing: cover ends at 60"],
          answer: 1, explain: "At 62, an insured member is in the 60 to 64 age band in the premium table. The sum assured for that band is S$55,000. Applications must be made before 65, but existing cover can continue to the end of the policy year in which the member turns 65." },
      ] },
    ],
  },
  {
    slug: "sg-medisave",
    group: "singapore",
    icon: "savings",
    region: SG,
    checkedOn: CHECKED_13NOV,
    sources: [SRC.medisave],
    keywords: ["medisave", "medi save", "medisav", "cpf medisave", "basic healthcare sum", "bhs", "healthcare savings", "pay hospital bill with cpf", "medisave for family", "medisave for parents", "parents", "family members", "community hospital"],
    title: "What is MediSave?",
    summary: "Your CPF healthcare savings account: what it can pay for, whose bills it can pay, and how it works alongside insurance.",
    sections: [
      { heading: "In one line", blocks: [
        { kind: "fact", source: 0, text: "MediSave is your personal healthcare savings account. When you are working, you save between 8% and 10.5% of your monthly salary in your MediSave." },
        { kind: "fact", source: 0, text: "Your Basic Healthcare Sum (BHS) is the estimated amount of savings you need for basic subsidised healthcare expenses in old age. It is the most you can have in your MediSave." },
      ] },
      { heading: "What it can pay for", blocks: [
        { kind: "tiles", caption: "The kinds of cost CPF Board lists. Each has its own withdrawal limits.", tiles: [
          { icon: "hospital", title: "Hospital and day surgery", text: "Stays and procedures, within limits." },
          { icon: "receipt", title: "Some outpatient care", text: "Such as chronic disease management, vaccinations, screenings and scans." },
          { icon: "walk", title: "Rehabilitation and palliative care", text: "Including community hospitals and hospices, within limits." },
          { icon: "shield", title: "Insurance premiums", text: "MediShield Life, Integrated Shield Plans, ElderShield and CareShield Life." },
        ] },
        { kind: "fact", source: 0, text: "Withdrawal limits apply. For example, an inpatient at an approved community hospital can use up to S$250 per day." },
      ] },
      { heading: "Whose bills it can pay", blocks: [
        { kind: "fact", source: 0, text: "MediSave can pay for your own medical expenses and those of your spouse, children, parents, grandparents or siblings. Family members can be of any nationality, except grandparents and siblings, who must be Singapore Citizens or Permanent Residents." },
      ] },
      { heading: "MediSave and insurance", blocks: [
        { kind: "flow", caption: "How MediSave fits with insurance on a hospital bill, in general. Your own plan sets the details.", items: [
          { icon: "shield", title: "Insurance pays its share", text: "Such as MediShield Life or a private plan, after any deductible and co-payment." },
          { icon: "savings", title: "MediSave can help", text: "With what is left, within the withdrawal limits." },
          { icon: "receipt", title: "Cash for the rest", text: "Anything above the limits." },
        ] },
        { kind: "p", text: "MediSave is savings, not insurance: it pays from your own account, so what it pays reduces your balance. DearPolicy does not recommend or rank insurers or plans." },
        { kind: "cards", prompt: "Tap each card.", cards: [
          { front: "Can I use my MediSave for my parent's hospital bill?", back: "Yes, CPF Board lists parents as family members whose medical expenses MediSave can pay, within the limits." },
          { front: "Can MediSave pay my insurance premiums?", back: "For MediShield Life, Integrated Shield Plans, ElderShield and CareShield Life, as CPF Board lists. For an Integrated Shield Plan, MediSave pays the private part only up to a yearly limit for your age; the rest is paid in cash." },
          { front: "Is MediSave the same as MediShield Life?", back: "No. MediSave is a savings account; MediShield Life is insurance. MediShield Life premiums can be paid from MediSave." },
        ] },
        { kind: "quiz", question: "Which of these must be a Singapore Citizen or PR for your MediSave to pay their bills?",
          options: ["Your spouse", "Your sibling", "Your child"],
          answer: 1, explain: "CPF Board says family members can be of any nationality, except grandparents and siblings, who must be Singapore Citizens or Permanent Residents." },
      ] },
    ],
  },
  {
    slug: "sg-cpf-nominations",
    group: "singapore",
    icon: "family",
    region: SG,
    checkedOn: CHECKED_13NOV,
    sources: [SRC.nomination],
    keywords: ["cpf nomination", "nomination", "nominate", "nominee", "cpf after death", "public trustee", "will", "who gets my cpf", "estate"],
    title: "CPF nominations",
    summary: "Who receives your CPF savings after you die, why a will does not cover them, and how a nomination differs from an insurance one.",
    sections: [
      { heading: "In one line", blocks: [
        { kind: "fact", source: 0, text: "A CPF nomination lets you decide who receives your CPF savings, and how much each person gets, after your death. Making a CPF nomination is free." },
        { kind: "fact", source: 0, text: "CPF savings cannot be included in your will because they do not form your estate." },
      ] },
      { heading: "With and without a nomination", blocks: [
        { kind: "flow", caption: "What CPF Board says happens to CPF savings after a death.", items: [
          { icon: "person", title: "With a nomination", text: "Savings go to the people you named, in the shares you chose." },
          { icon: "insurer", title: "Without one", text: "Savings go to the Public Trustee's Office." },
          { icon: "family", title: "Then to family", text: "The Public Trustee's Office distributes them to family members, less a fee." },
        ] },
        { kind: "fact", source: 0, text: "Without a CPF nomination, your CPF savings will be transferred to the Public Trustee's Office, which distributes them to your family members and deducts an administrative fee from your CPF savings." },
      ] },
      { heading: "Making one", blocks: [
        { kind: "steps", caption: "The ways CPF Board describes. Its page has the current steps.", steps: [
          { icon: "search", title: "Online", text: "Nominate online, or get help at a ServiceSG Centre." },
          { icon: "person", title: "Two witnesses", text: "They confirm you made it willingly. They cannot be a nominee or an organisation." },
          { icon: "renewal", title: "Review after marriage", text: "Marriage revokes an existing CPF nomination." },
        ] },
        { kind: "fact", source: 0, text: "You need two witnesses who can attest that you made your nomination willingly and consciously. Your witnesses cannot be your nominee or an organisation. Upon marriage, any existing CPF nomination will be revoked." },
      ] },
      { heading: "CPF and insurance nominations", blocks: [
        { kind: "p", text: "A CPF nomination covers CPF savings. Insurance policies name their own beneficiaries or nominees with each insurer, so check each policy separately. DearPolicy does not recommend or rank insurers or plans." },
        { kind: "cards", prompt: "Tap each card.", cards: [
          { front: "My will leaves everything to my spouse. Does that include my CPF?", back: "No. CPF Board says CPF savings cannot be included in a will because they do not form your estate. A CPF nomination decides it." },
          { front: "I made a CPF nomination before I married. Is it still valid?", back: "No. CPF Board says marriage revokes any existing CPF nomination, so a new one is needed if you want one." },
          { front: "Does my CPF nomination cover my life insurance?", back: "No. Insurance policies have their own nominations or beneficiaries, made with each insurer." },
        ] },
        { kind: "quiz", question: "Someone dies without a CPF nomination. Where do their CPF savings go first?",
          options: ["Into their estate, under their will", "To the Public Trustee's Office", "They are lost"],
          answer: 1, explain: "CPF Board says the savings are transferred to the Public Trustee's Office, which distributes them to family members and deducts an administrative fee." },
      ] },
    ],
  },
  {
    slug: "sg-home-protection-scheme",
    group: "singapore",
    icon: "home",
    region: SG,
    checkedOn: "2027-01-01",
    sources: [SRC.hps, SRC.hpsBenefits, SRC.hpsExpansion, SRC.hpsLoading, SRC.hpsExemption, SRC.hpsSteps],
    keywords: ["hps", "home protection scheme", "home protection", "hdb", "hdb flat", "mortgage insurance", "mortgage-reducing insurance", "housing loan", "cpf housing", "home loan"],
    title: "What is the Home Protection Scheme?",
    summary: "Mortgage-reducing insurance for HDB flats bought with CPF: what it covers, who needs it, and how a claim is paid.",
    sections: [
      { heading: "In one line", blocks: [
        { kind: "fact", source: 0, text: "The Home Protection Scheme (HPS) is a mortgage-reducing insurance that protects you and your loved ones from losing your HDB flat in the event of death, terminal illness or total permanent disability." },
        { kind: "tiles", caption: "The three events HPS covers.", tiles: [
          { icon: "life", title: "Death", text: "The outstanding loan is settled, up to the sum insured." },
          { icon: "illness", title: "Terminal illness", text: "As for death." },
          { icon: "disability", title: "Total permanent disability", text: "As for death." },
        ] },
      ] },
      { heading: "Who needs it", blocks: [
        { kind: "fact", source: 0, text: "HDB flat owners who use CPF savings for monthly housing instalments generally need HPS." },
        { kind: "fact", source: 4, text: "An exemption needs CPF Board approval. Private insurance must be in force and cover the outstanding loan for death, terminal illness and total permanent disability until the loan ends or the owner turns 65, whichever comes first." },
        { kind: "fact", source: 5, text: "When setting up CPF instalments, apply for HPS first. Once you legally own the flat or have completed refinancing, you can apply for an exemption. This helps avoid interruptions while CPF Board considers the request." },
        { kind: "fact", source: 2, text: "CPF Board assesses each application. Since 26 May 2025, some members with less severe pre-existing health conditions may qualify for HPS at a higher premium. Approval is not guaranteed." },
        { kind: "fact", source: 3, text: "This extra charge on top of the standard premium is called premium loading." },
        { kind: "fact", source: 0, text: "A medical examination may be required." },
      ] },
      { heading: "How long, and how it is paid", blocks: [
        { kind: "fact", source: 0, text: "HPS insures members until they turn 65, or until the housing loans are paid up, whichever is earlier." },
        { kind: "fact", source: 0, text: "The premium is deducted automatically each year from your Ordinary Account. You pay premiums for 90% of the cover period: for a 30-year cover period, premiums are paid for 27 years." },
      ] },
      { heading: "How a claim is paid", blocks: [
        { kind: "flow", caption: "Where an HPS claim payment goes, as CPF Board describes it.", items: [
          { icon: "illness", title: "A covered event", text: "Death, terminal illness or total permanent disability." },
          { icon: "insurer", title: "The claim is settled", text: "Up to the sum insured, for that owner's share of cover." },
          { icon: "home", title: "The loan is paid down", text: "Paid to HDB or the mortgagee, not to the family." },
        ] },
        { kind: "fact", source: 0, text: "HPS settles the outstanding housing loan, up to the sum insured, with HDB or the mortgagee directly." },
        { kind: "fact", source: 1, text: "Joint owners each choose a share of cover, which should at least match the share of the monthly instalment each pays." },
        { kind: "fact", source: 0, text: "The total share of cover per household must add up to at least 100%." },
        { kind: "fact", source: 0, text: "If a co-owner's share of cover is 50%, a claim for them pays only 50% of the outstanding housing loan, up to the sum insured." },
        { kind: "p", text: "Because the payment goes to the loan, not to the family, HPS is different from a life policy that pays a beneficiary. Families checking cover after a death or diagnosis can look at both. DearPolicy does not recommend or rank insurers or plans." },
        { kind: "cards", prompt: "Tap each card.", cards: [
          { front: "Who receives the money from an HPS claim?", back: "HDB or the mortgagee, directly, to settle the outstanding loan up to the sum insured. It is not paid to the family." },
          { front: "Does HPS last for the whole loan?", back: "Until the member turns 65 or the loan is paid up, whichever is earlier." },
          { front: "We co-own the flat. Are we each covered for the whole loan?", back: "Each owner is covered for their chosen share. Together, the owners' shares must cover at least the whole household loan, as CPF Board sets out." },
        ] },
        { kind: "quiz", question: "A co-owner's HPS share of cover is 50%. What does a claim for them settle?",
          options: ["The whole loan", "50% of the outstanding loan, up to the sum insured", "Nothing, unless both owners claim"],
          answer: 1, explain: "CPF Board's example: with a 50% share of cover, HPS pays 50% of the outstanding housing loan, up to the insured sum, to the mortgagee." },
      ] },
    ],
  },
  {
    slug: "sg-eldershield",
    group: "singapore",
    icon: "walk",
    region: SG,
    checkedOn: CHECKED_15NOV,
    sources: [SRC.eldershield],
    keywords: ["eldershield", "elder shield", "eldershild", "eldershield 300", "eldershield 400", "severe disability", "long-term care", "ltc", "activities of daily living", "adl", "eldershield supplement", "eldershield to careshield"],
    title: "What is ElderShield?",
    summary: "The older long-term care insurance for severe disability: what it pays, how a claim works, and how it relates to CareShield Life.",
    sections: [
      { heading: "In one line", blocks: [
        { kind: "fact", source: 0, text: "ElderShield is a long-term care insurance targeted at severe disability. It provides cash payouts of S$300 or S$400 per month, for up to five or six years, depending on the plan type." },
        { kind: "fact", source: 0, text: "The ElderShield scheme is no longer open for new applications. Before 2020, Singapore Citizens and Permanent Residents with MediSave Accounts were generally enrolled at age 40 unless they opted out." },
      ] },
      { heading: "The two plans", blocks: [
        { kind: "table", source: 0, caption: "ElderShield monthly payouts, by plan", head: ["Plan", "Monthly payout", "For up to"], rows: [["ElderShield 300", "S$300", "60 months"], ["ElderShield 400", "S$400", "72 months"]] },
        { kind: "p", text: "Which plan someone holds depends on when they joined. Their own policy documents name it." },
      ] },
      { heading: "When it pays", blocks: [
        { kind: "fact", source: 0, text: "A claimant must be unable to carry out three of the six activities of daily living, as determined by an MOH-accredited assessor." },
        { kind: "tiles", caption: "The six activities of daily living CPF Board lists.", tiles: [
          { icon: "wash", title: "Washing", text: "Bathing or showering." },
          { icon: "dress", title: "Dressing", text: "Putting on and taking off clothes." },
          { icon: "feed", title: "Feeding", text: "Eating once food is ready." },
          { icon: "toilet", title: "Toileting", text: "Using the toilet." },
          { icon: "walk", title: "Walking or moving around", text: "Indoors, from room to room." },
          { icon: "transfer", title: "Transferring", text: "Between a bed and a chair." },
        ] },
      ] },
      { heading: "How a claim works", blocks: [
        { kind: "steps", caption: "The steps CPF Board describes. Its page has the current details.", steps: [
          { icon: "person", title: "Get assessed", text: "By an MOH-accredited severe disability assessor." },
          { icon: "read", title: "Submit the claim", text: "Online, logging in with Singpass." },
          { icon: "decide", title: "Payouts start", text: "If the claim is approved." },
        ] },
        { kind: "fact", source: 0, text: "Assessment fees are S$100 for a clinic visit and S$250 for a house call. The full fee is reimbursed with your first payout if you are found to be severely disabled." },
      ] },
      { heading: "Premiums, supplements and CareShield Life", blocks: [
        { kind: "fact", source: 0, text: "Premiums are set by the age you join and stay fixed. You pay them until the policy anniversary after your 65th birthday, or until you make a successful claim. MediSave can be used to pay them." },
        { kind: "fact", source: 0, text: "Supplements complement your ElderShield or CareShield Life coverage, with additional benefits such as higher monthly payouts." },
        { kind: "fact", source: 0, text: "Your ElderShield policy will be replaced by your CareShield Life policy if your application for CareShield Life is successful. The ElderShield premiums you have paid will be taken into consideration." },
        { kind: "layers", caption: "How the pieces stack. A supplement is optional, from a private insurer.", layers: [
          { icon: "rider", title: "Supplement (optional)", text: "Extra benefits, such as higher monthly payouts." },
          { icon: "shield", title: "ElderShield or CareShield Life", text: "The base long-term care cover." },
        ] },
        { kind: "p", text: "Read \"What is CareShield Life?\" in this section for the newer scheme. DearPolicy does not recommend or rank insurers or plans." },
      ] },
      { heading: "Check yourself", blocks: [
        { kind: "cards", prompt: "Tap each card.", cards: [
          { front: "Can I sign up for ElderShield now?", back: "No. CPF Board says the scheme is no longer open for new applications." },
          { front: "Does ElderShield pay for life?", back: "Cover lasts for life once premiums are fully paid, but payouts are for a set number of months, depending on the plan." },
          { front: "Who decides if someone is severely disabled?", back: "An MOH-accredited assessor, using the six activities of daily living." },
        ] },
        { kind: "quiz", question: "How many of the six activities of daily living must someone be unable to do for an ElderShield claim?",
          options: ["One", "Three", "All six"],
          answer: 1, explain: "CPF Board says a claimant must be unable to carry out three of the six activities of daily living, as determined by an MOH-accredited assessor." },
      ] },
    ],
  },
  {
    slug: "sg-medifund",
    group: "singapore",
    icon: "helping",
    region: SG,
    checkedOn: CHECKED_15NOV,
    sources: [SRC.medifund],
    keywords: ["medifund", "medi fund", "medifun", "cannot pay hospital bill", "can't afford hospital bill", "financial help hospital", "medical social worker", "safety net", "help with medical bills"],
    title: "What is MediFund?",
    summary: "The safety net for Singaporeans who still cannot pay a public healthcare bill after subsidies, insurance and MediSave.",
    sections: [
      { heading: "In one line", blocks: [
        { kind: "fact", source: 0, text: "MediFund is a safety net for Singaporeans who face financial difficulties with their remaining bills after Government subsidies, insurance and MediSave. It is a Government endowment fund whose interest income supports needy patients." },
      ] },
      { heading: "Where it fits", blocks: [
        { kind: "flow", caption: "The order the Ministry of Health describes for a public healthcare bill.", items: [
          { icon: "insurer", title: "Subsidies and insurance", text: "Government subsidies, MediShield Life and any other insurance." },
          { icon: "savings", title: "MediSave", text: "Within its limits." },
          { icon: "helping", title: "MediFund", text: "For those who still have difficulty paying what is left." },
        ] },
      ] },
      { heading: "Who can apply", blocks: [
        { kind: "fact", source: 0, text: "Applicants must be Singapore Citizens and subsidised patients who have received or need treatment at a MediFund-approved institution, and have difficulty paying their healthcare bills after Government subsidies, insurance and MediSave." },
        { kind: "fact", source: 0, text: "MediFund helps with bills at public healthcare institutions, and also includes community hospitals and approved long-term care facilities. Each approved institution's MediFund Committee decides the amount, based on financial, health and social circumstances." },
      ] },
      { heading: "How to apply", blocks: [
        { kind: "steps", caption: "The route the Ministry of Health describes.", steps: [
          { icon: "tell", title: "Speak to a medical social worker", text: "At the MediFund-approved institution where treatment or care was received." },
          { icon: "conditions", title: "Your situation is assessed", text: "Financial, health and social circumstances." },
          { icon: "decide", title: "The committee decides", text: "The institution's MediFund Committee decides the amount." },
        ] },
        { kind: "fact", source: 0, text: "Patients or their families can approach the Medical Social Workers at the MediFund-approved institution where treatment or care was received. The social workers can also explore other financing options." },
        { kind: "cards", prompt: "Tap each card.", cards: [
          { front: "Is MediFund insurance?", back: "No. It is a Government endowment fund that helps needy patients with what is left after subsidies, insurance and MediSave." },
          { front: "Who do I talk to?", back: "The Medical Social Workers at the MediFund-approved institution where treatment or care was received." },
          { front: "Is the amount fixed?", back: "No. Each institution's MediFund Committee decides, based on the patient's circumstances." },
        ] },
        { kind: "quiz", question: "When does MediFund come in for a public hospital bill?",
          options: ["Before insurance pays", "After subsidies, insurance and MediSave, if the patient still has difficulty paying", "Only for private hospitals"],
          answer: 1, explain: "The Ministry of Health describes MediFund as a safety net for remaining bills after Government subsidies, insurance and MediSave." },
      ] },
    ],
  },
  {
    slug: "sg-chas",
    group: "singapore",
    icon: "clinic",
    region: SG,
    checkedOn: CHECKED_15NOV,
    sources: [SRC.chas],
    keywords: ["chas", "community health assist scheme", "chas card", "chas blue", "chas orange", "chas green", "gp subsidy", "dental subsidy", "clinic subsidy", "outpatient subsidy", "polyclinic"],
    title: "What is CHAS?",
    summary: "The Community Health Assist Scheme: subsidies at participating GP and dental clinics, and how the card tiers work.",
    sections: [
      { heading: "In one line", blocks: [
        { kind: "fact", source: 0, text: "The Community Health Assist Scheme (CHAS) gives subsidies for preventive, medical and dental care at participating GP and dental clinics. All Singapore Citizens, regardless of income, are eligible." },
      ] },
      { heading: "What it helps with", blocks: [
        { kind: "tiles", caption: "The kinds of care the Ministry of Health lists.", tiles: [
          { icon: "clinic", title: "Common illnesses", text: "Visits to a participating GP." },
          { icon: "illness", title: "Selected chronic conditions", text: "Ongoing care at a GP." },
          { icon: "smile", title: "Dental procedures", text: "At participating dental clinics." },
          { icon: "approve", title: "Screenings and vaccinations", text: "Preventive care." },
        ] },
      ] },
      { heading: "The card tiers", blocks: [
        { kind: "fact", source: 0, text: "Cards are CHAS Green, CHAS Orange and CHAS Blue. The tier depends on household monthly income per person, or, for households with no income, the Annual Value of the home. Merdeka Generation and Pioneer Generation cardholders also receive subsidies." },
        { kind: "table", source: 0, caption: "CHAS tiers by household monthly income per person", head: ["Tier", "Income per person"], rows: [["CHAS Blue", "S$1,500 and below"], ["CHAS Orange", "S$1,501 to S$2,300"], ["CHAS Green", "Above S$2,300"]] },
        { kind: "table", source: 0, caption: "For households with no income: by Annual Value of the home", head: ["Tier", "Annual Value"], rows: [["CHAS Blue", "S$21,000 and below"], ["CHAS Orange", "S$21,001 to S$31,000"], ["CHAS Green", "Above S$31,000"]] },
      ] },
      { heading: "CHAS and insurance", blocks: [
        { kind: "flow", caption: "How a clinic bill can be lowered, in general.", items: [
          { icon: "clinic", title: "A participating clinic", text: "A GP or dental clinic that takes CHAS." },
          { icon: "percent", title: "CHAS subsidy", text: "Lowers the bill, by card tier." },
          { icon: "shield", title: "Insurance, if any", text: "An outpatient benefit may help with what is left." },
        ] },
        { kind: "p", text: "CHAS is a subsidy, not insurance: it lowers the bill at the clinic. Some insurance policies also cover clinic visits. Check each policy's outpatient section for what it covers. DearPolicy does not recommend or rank insurers or plans." },
        { kind: "cards", prompt: "Tap each card.", cards: [
          { front: "Do I need a low income to get CHAS?", back: "No. The Ministry of Health says all Singapore Citizens, regardless of income, are eligible. Income sets the tier." },
          { front: "Can I use CHAS at any clinic?", back: "At participating GP and dental clinics." },
          { front: "Is CHAS insurance?", back: "No. It is a subsidy that lowers the bill at participating clinics." },
        ] },
        { kind: "quiz", question: "A household's monthly income per person is S$1,500 and below. Which CHAS tier is that?",
          options: ["CHAS Blue", "CHAS Orange", "CHAS Green"],
          answer: 0, explain: "The Ministry of Health's table puts S$1,500 and below per person in CHAS Blue, S$1,501 to S$2,300 in CHAS Orange, and above S$2,300 in CHAS Green." },
      ] },
    ],
  },
];
