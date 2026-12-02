/** Signatures taken on the tablet are kept on the device until the portal confirms them,
 *  so a session carries on when the signal drops in the yard. */
export interface QueuedSignature {
  id: string;
  session_id: string;
  talk_id: string;
  version_id: string;
  user_id: string | null;
  guest_name: string | null;
  guest_company: string | null;
  language: "en" | "pl" | "uk" | "ro";
  signature_svg: string;
  signed_at: string;
  method: "tablet";
}
export interface QueueProblem { id: string; name: string; message: string }

const KEY = "tbt-signature-queue";
type Store = Pick<Storage, "getItem" | "setItem">;

export function readQueue(store: Store = localStorage): QueuedSignature[] {
  try {
    const value = JSON.parse(store.getItem(KEY) ?? "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}
function writeQueue(items: QueuedSignature[], store: Store) {
  store.setItem(KEY, JSON.stringify(items));
}
export function enqueue(item: QueuedSignature, store: Store = localStorage) {
  writeQueue([...readQueue(store).filter(q => q.id !== item.id), item], store);
}

export type SendResult = { ok: true } | { ok: false; code?: string; message: string; network?: boolean };

/** Send everything waiting. A signature leaves the queue only when the portal has it:
 *  saved now, or already saved earlier (a repeat). Anything else stays on the tablet. */
export async function flushQueue(
  send: (item: QueuedSignature) => Promise<SendResult>,
  store: Store = localStorage,
): Promise<{ sent: string[]; waiting: number; problems: QueueProblem[] }> {
  const sent: string[] = [];
  const problems: QueueProblem[] = [];
  for (const item of readQueue(store)) {
    let result: { ok: boolean; code?: string; message?: string; network?: boolean };
    try {
      result = await send(item);
    } catch (e) {
      result = { ok: false, network: true, message: e instanceof Error ? e.message : "No connection" };
    }
    if (result.ok || result.code === "23505") {
      sent.push(item.id);
      writeQueue(readQueue(store).filter(q => q.id !== item.id), store);
    } else if (result.network) {
      break; // still offline: keep the rest in order and try again later
    } else {
      problems.push({ id: item.id, name: item.guest_name ?? "", message: result.message ?? "" });
    }
  }
  return { sent, waiting: readQueue(store).length, problems };
}
