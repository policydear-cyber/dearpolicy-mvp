/**
 * Round 75 follow-up (beside #1173 and #1175): amounts in Chinese large units with the yuan sign ("50万元", "1亿元") are
 * confirmed as printed, and chat's answer check reads the sign after a figure (38,500원, 3280円) as its currency, never
 * as a bare figure; 元 names no one currency (Taiwan and Hong Kong use it too). A figure that is only part of one of them is never vouched for.
 */
import assert from "node:assert/strict";
import { moneyPrinted } from "@/lib/documents/fact-check";
import { amountPrintedWith } from "@/lib/chat/assertions";

const yes: [string, number][] = [["Sum insured: 50万元", 5e5], ["保额：1亿元", 1e8], ["保额：1亿5,000万元", 1.5e8], ["Death benefit: 1억원", 1e8]];
const no: [string, number][] = [["Sum insured: 50万元", 50], ["保额：21亿元", 1e8], ["保额：1亿元", 1], ["保险期间 10年", 10]];
for (const [t, v] of yes) assert.equal(moneyPrinted(t, v), true, `${t} prints ${v}`);
for (const [t, v] of no) assert.equal(moneyPrinted(t, v), false, `${t} does not print ${v}`);
assert.equal(amountPrintedWith(38500, "KRW", "Monthly premium: 38,500원"), "match");
assert.equal(amountPrintedWith(3280, "JPY", "Monthly premium: 3280円"), "match");
// 元 is also the Taiwan and Hong Kong dollar's unit: it names no one currency (Critic on #1176).
assert.equal(amountPrintedWith(1200, "CNY", "Premium: 1,200元"), "bare");
assert.equal(amountPrintedWith(5000, "TWD", "保额 新台币5,000元"), "bare");
assert.equal(amountPrintedWith(38500, "SGD", "Monthly premium: 38,500원"), "other");
// 원 as the first syllable of a word is never the won (TE2 on #1176): "제1원칙", "1원인 질환", "3원화 지급", "제3원 보장" stay bare.
for (const [n, line] of [[1, "제1원칙에 따라"], [1, "1원인 질환"], [3, "3원화 지급"]] as const) assert.notEqual(amountPrintedWith(n, "KRW", line), "match", line);
assert.equal(amountPrintedWith(38500, "KRW", "월 보험료는 38,500원입니다"), "match");
console.log(`yuan-units-chat-signs-test: ${yes.length + no.length + 9} passed`);
