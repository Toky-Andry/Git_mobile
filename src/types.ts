export type CommitMode = 'empty' | 'log';

export type Repo = {
  id: string;
  owner: string;
  repo: string;
  branch: string;
  mode: CommitMode;
  lastStatus?: string;
  lastPushAt?: string;
};

export type PushResult = {
  ok: boolean;
  message: string;
  commitUrl?: string;
};
