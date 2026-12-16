import { supabase } from "@/integrations/supabase/client";

/** Midweigh ticket numbers linked to Skiptrak jobs, for jobs whose raw row has no ticket reference. */
export async function fetchLinkedWeighbridgeTickets(jobNumbers: string[]): Promise<Map<string, string[]>> {
  const wanted = Array.from(new Set(jobNumbers.map((n) => n.trim()).filter(Boolean)));
  const bySkipJob = new Map<string, string[]>();
  for (let i = 0; i < wanted.length; i += 200) {
    const { data, error } = await supabase
      .from("data_hub_jobs")
      .select("job_number, linked_skip_job")
      .eq("source", "midweigh")
      .in("linked_skip_job", wanted.slice(i, i + 200));
    if (error) throw error;
    for (const row of data ?? []) {
      const skipJob = String(row.linked_skip_job ?? "").trim();
      const ticket = String(row.job_number ?? "").trim();
      if (!skipJob || !ticket) continue;
      bySkipJob.set(skipJob, Array.from(new Set([...(bySkipJob.get(skipJob) ?? []), ticket])));
    }
  }
  return bySkipJob;
}
