import { auth, defineMcp } from "@lovable.dev/mcp-js";
import listBankTalks from "./tools/list-bank-talks";
import getBankTalk from "./tools/get-bank-talk";
import listPublishedTalks from "./tools/list-published-talks";
import saveDraftTalk from "./tools/save-draft-talk";

// Vite inlines the stable ref; the published SUPABASE_URL may be a proxy.
const projectRef = import.meta.env["VITE_SUPABASE_PROJECT_ID"] ?? "project-ref-unset";

export default defineMcp({
  name: "clews-handbook-hub",
  title: "Clews Handbook Hub",
  version: "0.1.0",
  instructions:
    "Toolbox Talk Bank for the Clews portal. Read banked and published talks, and save new talks to the bank as drafts. Drafts are never live: a manager reviews and publishes them in the portal. Write talks in plain UK English with the sections: Why we are talking about this, Key points, Discussion questions, Actions / what we expect.",
  auth: auth.oauth.issuer({
    issuer: `https://${projectRef}.supabase.co/auth/v1`,
    acceptedAudiences: "authenticated",
  }),
  tools: [listBankTalks, getBankTalk, listPublishedTalks, saveDraftTalk],
});
