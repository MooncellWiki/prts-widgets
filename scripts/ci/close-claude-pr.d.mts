export const GUARD_COMMENT_MARKER: string;

export interface GitIdentity {
  name?: string | null;
  email?: string | null;
}

export interface GitTrailer {
  key: string;
  value: string;
}

export interface PullRequestLike {
  number?: number;
  state?: string;
  title?: string | null;
  body?: string | null;
  commits?: number;
  head?: {
    sha?: string | null;
  } | null;
  user?: {
    login?: string | null;
  } | null;
  base?: {
    ref?: string | null;
    sha?: string | null;
    repo?: {
      default_branch?: string | null;
    } | null;
  } | null;
}

export interface PullRequestCommitLike {
  sha?: string | null;
  author?: {
    login?: string | null;
  } | null;
  committer?: {
    login?: string | null;
  } | null;
  commit?: {
    author?: GitIdentity | null;
    committer?: GitIdentity | null;
    message?: string | null;
  } | null;
}

export interface IssueCommentLike {
  body?: string | null;
  user?: {
    login?: string | null;
    type?: string | null;
  } | null;
}

export interface ClaudePrDetection {
  matched: boolean;
  prAuthorLogin: string | null;
  hasPrAttributionComment: boolean;
  hasPrSessionUrl: boolean;
  hasPrGeneratedWith: boolean;
  contributorCommits: string[];
  sessionCommits: string[];
  generatedWithCommits: string[];
}

export interface FormatCloseCommentOptions {
  owner?: string;
  repo?: string;
  defaultBranch?: string;
  headSha?: string | null;
}

export interface RunOptions {
  github: {
    rest: {
      pulls: {
        get: (params: {
          owner: string;
          repo: string;
          pull_number: number;
        }) => Promise<{ data: PullRequestLike }>;
        listCommits: (params: {
          owner: string;
          repo: string;
          pull_number: number;
          per_page?: number;
        }) => Promise<{ data: PullRequestCommitLike[] }>;
        update: (params: {
          owner: string;
          repo: string;
          pull_number: number;
          state: "closed";
        }) => Promise<unknown>;
      };
      issues: {
        listComments: (params: {
          owner: string;
          repo: string;
          issue_number: number;
          per_page?: number;
        }) => Promise<{ data: IssueCommentLike[] }>;
        createComment: (params: {
          owner: string;
          repo: string;
          issue_number: number;
          body: string;
        }) => Promise<unknown>;
      };
    };
    paginate: <TParams, TItem>(
      method: (params: TParams) => Promise<{ data: TItem[] }>,
      params: TParams,
    ) => Promise<TItem[]>;
    graphql?: (
      query: string,
      variables?: Record<string, unknown>,
    ) => Promise<unknown>;
  };
  context: {
    repo: {
      owner: string;
      repo: string;
    };
    payload?: {
      pull_request?: {
        number?: number;
      };
      repository?: {
        default_branch?: string;
      };
    };
  };
  core: {
    info: (message: string) => void;
    warning: (message: string) => void;
    setFailed: (message: string) => void;
  };
}

export interface RunResult {
  closed: boolean;
  reason:
    | "missing-pr-number"
    | "not-open"
    | "clean"
    | "incomplete-commits"
    | "stale-now-clean"
    | "concurrent-update"
    | "previously-closed"
    | "closed";
  detection?: ClaudePrDetection;
}

export function isClaudeLogin(login: string | null | undefined): boolean;
export function isClaudeEmail(email: string | null | undefined): boolean;
export function isClaudeName(name: string | null | undefined): boolean;
export function parseContributorTrailer(value: string | null | undefined): {
  name: string;
  email: string;
};
export function extractGitTrailers(
  message: string | null | undefined,
): GitTrailer[];
export function stripQuotedAndCodeMarkdown(
  text: string | null | undefined,
): string;
export function detectClaudePr(
  pr: PullRequestLike | null | undefined,
  commits?: PullRequestCommitLike[],
): ClaudePrDetection;
export function buildGuardMarker(headSha?: string | null): string;
export function formatCloseComment(
  detection: ClaudePrDetection,
  options?: FormatCloseCommentOptions,
): string;
export function hasGuardCommentForHead(
  comments?: IssueCommentLike[],
  headSha?: string | null,
): boolean;
export function run(options: RunOptions): Promise<RunResult>;
