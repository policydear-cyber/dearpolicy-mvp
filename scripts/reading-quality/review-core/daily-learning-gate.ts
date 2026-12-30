import { PRIVACY_NOTICE_FINAL } from "@/lib/privacy/published";
export function dailyLearningEnabled(env:NodeJS.ProcessEnv=process.env,published=PRIVACY_NOTICE_FINAL){
 return published===true&&env.DEARPOLICY_DAILY_LEARNING==="on";
}
