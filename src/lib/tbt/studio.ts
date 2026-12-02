import type { Database, Json } from "@/integrations/supabase/types";
export type TbtTalk = Database["public"]["Tables"]["tbt_talks"]["Row"];
export type TbtVersion =
  Database["public"]["Tables"]["tbt_talk_versions"]["Row"];
export type Expectations = {
  shared: string[];
  drivers: string[];
  yard: string[];
  emergency_steps: string[];
};
export const DECLARATION =
  "I have read, understood and will follow the instructions in this Toolbox Talk. I will ask my supervisor if anything is unclear.";
export const lines = (text: string) =>
  text
    .split("\n")
    .map((s) => s.trim().replace(/^[•\-]\s*/, ""))
    .filter(Boolean);
export function expectations(value: Json): Expectations {
  const obj =
    value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const list = (key: string) =>
    Array.isArray(obj[key])
      ? obj[key].filter((v): v is string => typeof v === "string")
      : [];
  return {
    shared: list("shared"),
    drivers: list("drivers"),
    yard: list("yard"),
    emergency_steps: list("emergency_steps"),
  };
}
export function studioChecks(
  version: Pick<
    TbtVersion,
    | "why"
    | "key_hazards"
    | "key_messages"
    | "discussion_questions"
    | "expectations"
  >,
) {
  const e = expectations(version.expectations);
  return [
    {
      key: "why",
      label: "Why we are talking about this",
      pass: version.why.trim().length > 0,
      detail: "Introduction required",
    },
    {
      key: "key_hazards",
      label: "Key hazards",
      pass:
        version.key_hazards.filter((s) => s.trim()).length >= 5 &&
        version.key_hazards.filter((s) => s.trim()).length <= 7,
      detail: `${version.key_hazards.filter((s) => s.trim()).length} hazards · 5–7 required`,
    },
    {
      key: "expectations",
      label: "What we expect",
      pass: [...e.shared, ...e.drivers, ...e.yard].some((s) => s.trim()),
      detail: "Practical controls required",
    },
    {
      key: "key_messages",
      label: "Key messages",
      pass: version.key_messages.filter((s) => s.trim()).length === 5,
      detail: `${version.key_messages.filter((s) => s.trim()).length} of 5`,
    },
    {
      key: "discussion_questions",
      label: "Discussion questions",
      pass: version.discussion_questions.filter((s) => s.trim()).length === 5,
      detail: `${version.discussion_questions.filter((s) => s.trim()).length} of 5`,
    },
  ];
}
export function validTalkTitle(title: string) {
  return !!title.trim() && !/TBT[\s-]*\d/i.test(title);
}
export const statusLabel = (status: string) =>
  ({
    drafting: "Draft",
    in_review: "Awaiting approval",
    approved: "Approved",
    banked: "Ready",
    scheduled: "Scheduled",
    published: "Published",
    retired: "Retired",
  })[status] ?? status;
