// The accounts of the PDS. The list itself is one request (listRepos); an account's profile and
// handle are fetched only when something on screen needs them, a few at a time, and only once.
import { limiter } from "./limit";
import { getHandle, getProfile, listRepos } from "./pds";

export class Account {
  readonly did: string;
  /** the repository's latest revision when the list was fetched */
  readonly rev: string;
  displayName = $state("");
  handle = $state("");
  avatarCid = $state<string | null>(null);
  profileLoaded = $state(false);
  handleLoaded = $state(false);

  constructor(did: string, rev: string) {
    this.did = did;
    this.rev = rev;
  }
}

const accounts = new Map<string, Account>();
const run = limiter(6);
const profileJobs = new Map<string, Promise<void>>();
const handleJobs = new Map<string, Promise<void>>();
let listing: Promise<Account[]> | null = null;

export function accountFor(did: string, rev = ""): Account {
  let account = accounts.get(did);
  if (!account) {
    account = new Account(did, rev);
    accounts.set(did, account);
  }
  return account;
}

export function isKnownAccount(did: string): boolean {
  return accounts.has(did);
}

/** Every active account, in the PDS's own order. One request, whatever the number of accounts. */
export function loadAccounts(): Promise<Account[]> {
  listing ??= listRepos().then(
    (repos) => repos.map((repo) => accountFor(repo.did, repo.rev)),
    (error) => {
      listing = null;
      throw error;
    },
  );
  return listing;
}

export function ensureProfile(account: Account): Promise<void> {
  let job = profileJobs.get(account.did);
  if (!job) {
    job = run(() => getProfile(account.did)).then(
      (profile) => {
        account.displayName = profile.displayName;
        account.avatarCid = profile.avatarCid;
      },
      (error) => {
        console.warn(`profile of ${account.did}:`, error);
        profileJobs.delete(account.did); // the next thing that needs it asks again
      },
    ).finally(() => {
      account.profileLoaded = true;
    });
    profileJobs.set(account.did, job);
  }
  return job;
}

export function ensureHandle(account: Account): Promise<void> {
  let job = handleJobs.get(account.did);
  if (!job) {
    job = run(() => getHandle(account.did)).then(
      (handle) => {
        account.handle = handle;
      },
      (error) => {
        console.warn(`handle of ${account.did}:`, error);
        handleJobs.delete(account.did);
      },
    ).finally(() => {
      account.handleLoaded = true;
    });
    handleJobs.set(account.did, job);
  }
  return job;
}

/** The account's profile record changed: fetch it again, if anything on screen had asked for it. */
export function profileChanged(did: string): void {
  const account = accounts.get(did);
  if (!account || !profileJobs.delete(did)) return;
  void ensureProfile(account);
}

/** The account's handle changed: fetch it again, if anything on screen had asked for it. */
export function handleChanged(did: string): void {
  const account = accounts.get(did);
  if (!account || !handleJobs.delete(did)) return;
  void ensureHandle(account);
}
