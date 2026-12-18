export const CUSTOMER_SHARED_FILES_BUCKET = "customer-shared-files";
export const CUSTOMER_SHARED_FILE_MAX_BYTES = 50 * 1024 * 1024;

export function validateSharedFile(file: Pick<File, "name" | "size">): string | null {
  if (!file.name.trim()) return "Choose a file with a name.";
  if (file.size <= 0) return "That file is empty.";
  if (file.size > CUSTOMER_SHARED_FILE_MAX_BYTES) return "Please choose a file smaller than 50 MB.";
  return null;
}

/** Keep the original name for display; only the storage key is sanitised. */
export function sharedFilePath(customerId: string, fileName: string): string {
  const safeName = fileName.trim().replace(/[^\w.\-]+/g, "_").replace(/^\.+/, "").slice(-160) || "file";
  return `${customerId}/${crypto.randomUUID()}-${safeName}`;
}

export function formatSharedFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
