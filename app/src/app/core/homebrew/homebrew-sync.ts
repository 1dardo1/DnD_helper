/**
 * Decisions of the synchronisation of the user's own content (backgrounds, items) with the repo
 * (homebrew/<kind>/<id>.json). Simple on purpose: the last writer wins, by `updatedAt`. Pure
 * functions; HomebrewCollection does the I/O.
 *
 *   local → (push) → synced      pending-delete → (push) → forgotten
 */
export type HomebrewStatus = 'local' | 'synced' | 'pending-delete';

/** What every kind of own content has; the rest of its fields don't matter here. */
export interface HomebrewEntry {
  id: string;
  name: string;
  dmApproved: boolean;
  updatedAt: string;
  updatedBy: string;
}

export interface HomebrewRecord<T extends HomebrewEntry = HomebrewEntry> {
  entry: T;
  status: HomebrewStatus;
  /** Sha of the repo file this record is based on (null: never uploaded). */
  baseSha: string | null;
}

export interface HomebrewSyncResult {
  added: number;
  updated: number;
  uploaded: number;
  deleted: number;
}

export const emptySyncResult = (): HomebrewSyncResult => ({
  added: 0,
  updated: 0,
  uploaded: 0,
  deleted: 0,
});

export const pathOf = (dir: string, id: string) => `${dir}/${id}.json`;
export const idOf = (path: string) => path.replace(/^.*\//, '').replace(/\.json$/, '');

const time = (iso: string) => Date.parse(iso) || 0;

/**
 * Whether the repo file has to be read: it's new here, or changed since this device last saw it.
 * An entry marked for deletion is not read (the push decides).
 */
export function needsRead(local: HomebrewRecord | undefined, fileSha: string): boolean {
  if (!local) return true;
  if (local.status === 'pending-delete') return false;
  return local.baseSha !== fileSha;
}

export type RemoteChange = 'add' | 'take-remote' | 'keep-local';

/**
 * The repo has a version this device hasn't seen. A synced entry simply takes it; one with
 * changes here keeps whichever was written later (equal times: the repo's, which every device sees).
 */
export function decideRemoteChange(
  local: HomebrewRecord | undefined,
  remote: HomebrewEntry,
): RemoteChange {
  if (!local) return 'add';
  if (local.status === 'synced') return 'take-remote';
  return time(remote.updatedAt) >= time(local.entry.updatedAt) ? 'take-remote' : 'keep-local';
}

/**
 * A local record whose file is gone from the repo: deleted elsewhere. Backgrounds take the safe
 * choice and upload it again; `deletedElsewhere: 'forget'` (items) lets the deletion stand, as the
 * DM's encounters do. Something edited here meanwhile is never lost.
 */
export function decideMissingRemote(
  local: HomebrewRecord,
  deletedElsewhere: 'upload' | 'forget' = 'upload',
): 'upload' | 'forget' {
  if (local.status === 'pending-delete') return 'forget';
  return local.status === 'synced' ? deletedElsewhere : 'upload';
}

/** The records that have something to send: edited ones, and synced ones whose file vanished. */
export function toPush<R extends HomebrewRecord>(
  records: readonly R[],
  inRepo: ReadonlyMap<string, string>,
): R[] {
  return records.filter(
    (r) =>
      r.status === 'local' ||
      r.status === 'pending-delete' ||
      (r.status === 'synced' && !inRepo.has(r.entry.id)),
  );
}

// -- backups -------------------------------------------------------------------------------------

export interface HomebrewImportPlan<T extends HomebrewEntry> {
  /** To write on this device: new ones, and those in the file edited later than here. */
  toWrite: T[];
  added: number;
  updated: number;
  skipped: number;
}

/** What importing own content from a backup does: the most recently edited version of each id wins. */
export function planHomebrewImport<T extends HomebrewEntry>(
  incoming: readonly T[],
  existing: readonly T[],
): HomebrewImportPlan<T> {
  const latest = new Map<string, T>();
  for (const b of incoming) {
    const seen = latest.get(b.id);
    if (!seen || time(b.updatedAt) > time(seen.updatedAt)) latest.set(b.id, b);
  }
  const here = new Map(existing.map((b) => [b.id, b]));
  const plan: HomebrewImportPlan<T> = { toWrite: [], added: 0, updated: 0, skipped: 0 };
  for (const b of latest.values()) {
    const mine = here.get(b.id);
    if (!mine) {
      plan.toWrite.push(b);
      plan.added++;
    } else if (time(b.updatedAt) > time(mine.updatedAt)) {
      plan.toWrite.push(b);
      plan.updated++;
    } else plan.skipped++;
  }
  return plan;
}
