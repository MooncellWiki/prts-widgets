import { describe, expect, it, vi } from "vitest";

import {
  GUARD_COMMENT_MARKER,
  buildGuardMarker,
  detectClaudePr,
  extractGitTrailers,
  formatCloseComment,
  hasGuardCommentForHead,
  isClaudeEmail,
  isClaudeLogin,
  isClaudeName,
  parseContributorTrailer,
  run,
  type IssueCommentLike,
  type PullRequestCommitLike,
  type PullRequestLike,
  type RunOptions,
} from "../scripts/ci/close-claude-pr.mjs";

const HEAD_SHA_A = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const HEAD_SHA_B = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const BASE_SHA_A = "1111111111111111111111111111111111111111";
const BASE_SHA_B = "2222222222222222222222222222222222222222";

function createCleanPr(
  overrides: Partial<PullRequestLike> = {},
): PullRequestLike {
  return {
    number: 700,
    state: "open",
    title: "feat(penguin-widget): 迁移到设计系统组件",
    body: "关联 #587，本地已完成 lint、测试和页面验证。",
    commits: 1,
    head: { sha: HEAD_SHA_A },
    user: { login: "NormalContributor" },
    base: {
      ref: "main",
      sha: BASE_SHA_A,
      repo: { default_branch: "main" },
    },
    ...overrides,
  };
}

function createCleanCommit(
  overrides: Partial<PullRequestCommitLike> = {},
): PullRequestCommitLike {
  return {
    sha: "abcdef1234567890abcdef1234567890abcdef12",
    author: { login: "NormalContributor" },
    committer: { login: "NormalContributor" },
    commit: {
      author: { name: "Normal Contributor", email: "dev@example.com" },
      committer: { name: "Normal Contributor", email: "dev@example.com" },
      message: "feat(penguin-widget): replace naive-ui radio group",
    },
    ...overrides,
  };
}

function createMockRunOptions(options: {
  pr?: PullRequestLike;
  prSequence?: PullRequestLike[];
  commits?: PullRequestCommitLike[];
  commitCalls?: PullRequestCommitLike[][][];
  commitsError?: Error;
  comments?: IssueCommentLike[];
  commentPages?: IssueCommentLike[][];
  graphql?: (
    query: string,
    variables?: Record<string, unknown>,
  ) => Promise<unknown>;
  pullNumber?: number | undefined;
}) {
  const callOrder: string[] = [];
  const prSequence = options.prSequence ?? [options.pr ?? createCleanPr()];
  let prGetIndex = 0;

  const commitCalls = options.commitCalls ?? [
    [options.commits ?? [createCleanCommit()]],
  ];
  let commitCallIndex = 0;
  let commitPageIndex = 0;

  const commentPages = options.commentPages ?? [options.comments ?? []];
  let commentPageIndex = 0;

  const get = vi.fn(async () => {
    callOrder.push("pulls.get");
    const index = Math.min(prGetIndex, prSequence.length - 1);
    prGetIndex += 1;
    return { data: prSequence[index] };
  });
  const listCommits = vi.fn(async () => {
    callOrder.push("pulls.listCommits");
    if (options.commitsError) {
      throw options.commitsError;
    }
    const pages =
      commitCalls[Math.min(commitCallIndex, commitCalls.length - 1)];
    const data = pages[commitPageIndex] ?? [];
    commitPageIndex += 1;
    return { data };
  });
  const update = vi.fn(async () => {
    callOrder.push("pulls.update");
    return {};
  });
  const listComments = vi.fn(async () => {
    callOrder.push("issues.listComments");
    const data = commentPages[commentPageIndex] ?? [];
    commentPageIndex += 1;
    return { data };
  });
  const createComment = vi.fn(async () => {
    callOrder.push("issues.createComment");
    return {};
  });

  const paginateSpy = vi.fn();
  const graphql = options.graphql ? vi.fn(options.graphql) : undefined;
  const info = vi.fn();
  const warning = vi.fn();
  const setFailed = vi.fn();

  const runOptions: RunOptions = {
    github: {
      rest: {
        pulls: { get, listCommits, update },
        issues: { listComments, createComment },
      },
      async paginate(method, params) {
        paginateSpy(method, params);
        const items: unknown[] = [];
        if (method === (listCommits as unknown)) {
          const pages =
            commitCalls[Math.min(commitCallIndex, commitCalls.length - 1)];
          commitPageIndex = 0;
          for (let i = 0; i < pages.length; i += 1) {
            const response = await method(params);
            items.push(...response.data);
          }
          commitCallIndex += 1;
          return items as never;
        }
        if (method === (listComments as unknown)) {
          commentPageIndex = 0;
          for (let i = 0; i < commentPages.length; i += 1) {
            const response = await method(params);
            items.push(...response.data);
          }
          return items as never;
        }
        const response = await method(params);
        return response.data;
      },
      graphql,
    },
    context: {
      repo: { owner: "MooncellWiki", repo: "prts-widgets" },
      payload: {
        pull_request:
          "pullNumber" in options
            ? { number: options.pullNumber }
            : { number: prSequence[0]?.number ?? 700 },
        repository: { default_branch: "main" },
      },
    },
    core: { info, warning, setFailed },
  };

  return {
    runOptions,
    callOrder,
    mocks: {
      get,
      listCommits,
      update,
      listComments,
      createComment,
      paginate: paginateSpy,
      graphql,
      info,
      warning,
      setFailed,
    },
  };
}

describe("close-claude-pr identity and trailer matchers", () => {
  it.each([
    ["claude", true],
    ["Claude", true],
    ["claude[bot]", true],
    ["claude-code", true],
    ["claude-code[bot]", true],
    ["Firefade0329", false],
    ["claude-fan", false],
    [null, false],
  ])("isClaudeLogin(%s) === %s", (login, expected) => {
    expect(isClaudeLogin(login)).toBe(expected);
  });

  it.each([
    ["noreply@anthropic.com", true],
    ["claude@anthropic.com", true],
    ["claude-code@anthropic.com", true],
    ["NOREPLY@ANTHROPIC.COM", true],
    ["81847+claude@users.noreply.github.com", true],
    ["209825114+claude[bot]@users.noreply.github.com", true],
    ["claude[bot]@users.noreply.github.com", true],
    ["alex.chen@anthropic.com", false],
    ["110321506+TangYiyan@users.noreply.github.com", false],
    ["starheart233@gmail.com", false],
    ["user@not-anthropic.com", false],
    [undefined, false],
  ])("isClaudeEmail(%s) === %s", (email, expected) => {
    expect(isClaudeEmail(email)).toBe(expected);
  });

  it.each([
    ["claude[bot]", true],
    ["Claude Code", true],
    ["claude-code[bot]", true],
    ["Claude Opus 5.6", true],
    ["Claude Opus 4.6 (1M context)", true],
    ["Claude Sonnet 4.5", true],
    ["Claude Haiku 4.5", true],
    ["Claude 3.7 Sonnet", true],
    ["Claude 4", true],
    ["Claude AI", true],
    ["Claude", false],
    ["Claude Monet", false],
    ["Claude Shannon", false],
    ["Jean-Claude", false],
    ["Claudette", false],
    ["", false],
  ])("isClaudeName(%s) === %s", (name, expected) => {
    expect(isClaudeName(name)).toBe(expected);
  });

  it("parses contributor trailers with and without angle brackets", () => {
    expect(
      parseContributorTrailer("Claude Opus 5.6 <noreply@anthropic.com>"),
    ).toEqual({
      name: "Claude Opus 5.6",
      email: "noreply@anthropic.com",
    });
    expect(parseContributorTrailer("<noreply@anthropic.com>")).toEqual({
      name: "",
      email: "noreply@anthropic.com",
    });
    expect(parseContributorTrailer("noreply@anthropic.com")).toEqual({
      name: "",
      email: "noreply@anthropic.com",
    });
    expect(parseContributorTrailer("Claude Code")).toEqual({
      name: "Claude Code",
      email: "",
    });
  });

  it("extracts terminal Git trailers including folded continuation lines and no-space colons", () => {
    const message = [
      "docs: document guard rules",
      "",
      "Example inside commit body:",
      "  Co-authored-by: Claude <noreply@anthropic.com>",
      "Claude-Session: none",
      "",
      "Signed-off-by:Normal Contributor <dev@example.com>",
      "Co-Authored-By: Claude Opus 5.6",
      "  <noreply@anthropic.com>",
      "",
    ].join("\n");

    expect(extractGitTrailers(message)).toEqual([
      {
        key: "signed-off-by",
        value: "Normal Contributor <dev@example.com>",
      },
      {
        key: "co-authored-by",
        value: "Claude Opus 5.6 <noreply@anthropic.com>",
      },
    ]);

    expect(
      extractGitTrailers("Co-authored-by: Claude <noreply@anthropic.com>"),
    ).toEqual([]);
  });
});

describe("detectClaudePr", () => {
  it("matches PR #614 payload across PR body and commits", () => {
    const pr614: PullRequestLike = {
      number: 614,
      state: "open",
      title: "refactor(penguin-widget): 改用设计系统单选按钮组，移除 naive-ui",
      body: [
        '<!-- claude-projects-attribution: {"github_login":"Firefade0329"} -->',
        "",
        "关联 #587（第二节的 PenguinWidget），取代已关闭的 #576。",
        "",
        "🤖 Generated with [Claude Code](https://claude.com/claude-code)",
        "",
        "https://claude.ai/code/session_01P8FKN5XhrzNtmKUiQ1uRRG",
      ].join("\n"),
      commits: 2,
      head: { sha: HEAD_SHA_A },
      user: { login: "Firefade0329" },
    };

    const commits614: PullRequestCommitLike[] = [
      {
        sha: "03a756f608d99287f4e91eca6db273eaeae47a82",
        author: { login: "claude" },
        committer: { login: "claude" },
        commit: {
          author: { name: "Claude", email: "noreply@anthropic.com" },
          committer: { name: "Claude", email: "noreply@anthropic.com" },
          message:
            "refactor(penguin-widget): 改用设计系统单选按钮组\n\nCo-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>\nClaude-Session: https://claude.ai/code/session_01P8FKN5XhrzNtmKUiQ1uRRG",
        },
      },
      {
        sha: "26dc4e312e52254d5c29f8ff50f41ad00027f7fb",
        author: { login: "claude" },
        committer: { login: "claude" },
        commit: {
          author: { name: "Claude", email: "noreply@anthropic.com" },
          committer: { name: "Claude", email: "noreply@anthropic.com" },
          message:
            "Merge remote-tracking branch 'upstream/main' into claude/project-thread-n4iml3",
        },
      },
    ];

    expect(detectClaudePr(pr614, commits614)).toEqual({
      matched: true,
      prAuthorLogin: null,
      hasPrAttributionComment: true,
      hasPrSessionUrl: true,
      hasPrGeneratedWith: true,
      contributorCommits: [
        "03a756f608d99287f4e91eca6db273eaeae47a82",
        "26dc4e312e52254d5c29f8ff50f41ad00027f7fb",
      ],
      sessionCommits: ["03a756f608d99287f4e91eca6db273eaeae47a82"],
      generatedWithCommits: [],
    });
  });

  it("detects PR directly authored by claude[bot]", () => {
    const result = detectClaudePr(
      createCleanPr({ user: { login: "claude[bot]" } }),
      [createCleanCommit()],
    );
    expect(result.matched).toBe(true);
    expect(result.prAuthorLogin).toBe("claude[bot]");
  });

  it.each([
    "https://claude.ai/code/session_01P8FKN5XhrzNtmKUiQ1uRRG",
    "https://claude.ai/code/session/01P8FKN5",
    "https://claude.ai/code/sessions/01P8FKN5",
    "https://claude.com/code/session_01P8FKN5",
    "claude.ai/code/session",
  ])("detects Claude session URL variant in PR body: %s", (sessionUrl) => {
    const result = detectClaudePr(createCleanPr({ body: sessionUrl }), [
      createCleanCommit(),
    ]);
    expect(result.matched).toBe(true);
    expect(result.hasPrSessionUrl).toBe(true);
  });

  it.each([
    "🤖 Generated with [Claude Code](https://claude.com/claude-code)",
    "Generated with [Claude](https://claude.ai)",
    "Generated with Claude Code",
    "Generated with Claude",
    "Generated with _Claude_",
    "Generated with __Claude__",
    "Generated with\nClaude Code",
    "Generated by [Claude Code](https://claude.com/claude-code)",
    "Generated with **Claude Code**",
    'Generated with <a href="https://claude.com/claude-code">Claude Code</a>',
    "Generated with Anthropic Claude",
  ])("detects Generated with Claude footer variant: %s", (footer) => {
    const result = detectClaudePr(createCleanPr({ body: footer }), [
      createCleanCommit(),
    ]);
    expect(result.matched).toBe(true);
    expect(result.hasPrGeneratedWith).toBe(true);
  });

  it.each([
    [
      "Co-Authored-By trailer",
      createCleanCommit({
        sha: "1111111aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        commit: {
          author: { name: "Human", email: "human@example.com" },
          committer: { name: "Human", email: "human@example.com" },
          message:
            "feat: update widget\n\nCo-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>",
        },
      }),
    ],
    [
      "folded Co-Authored-By trailer without space after colon",
      createCleanCommit({
        sha: "1111111aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        commit: {
          author: { name: "Human", email: "human@example.com" },
          committer: { name: "Human", email: "human@example.com" },
          message:
            "feat: update widget\n\nCo-Authored-By:Claude Opus 5.6\n  <noreply@anthropic.com>",
        },
      }),
    ],
    [
      "Signed-off-by trailer with claude[bot]",
      createCleanCommit({
        sha: "1111111aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        commit: {
          author: { name: "Human", email: "human@example.com" },
          committer: { name: "Human", email: "human@example.com" },
          message:
            "fix: tweak spacing\n\nSigned-off-by: claude[bot] <209825114+claude[bot]@users.noreply.github.com>",
        },
      }),
    ],
    [
      "commit author login without git metadata",
      createCleanCommit({
        sha: "1111111aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        author: { login: "claude" },
      }),
    ],
    [
      "commit committer email without GitHub user link",
      createCleanCommit({
        sha: "1111111aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        author: null,
        committer: null,
        commit: {
          author: { name: "Human", email: "human@example.com" },
          committer: { name: "Claude", email: "noreply@anthropic.com" },
          message: "chore: format",
        },
      }),
    ],
  ])("detects Claude contributor in commit (%s)", (_label, commit) => {
    const result = detectClaudePr(createCleanPr(), [commit]);
    expect(result.matched).toBe(true);
    expect(result.contributorCommits).toEqual([
      "1111111aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    ]);
  });

  it("detects valid Claude-Session trailer and Generated with Claude in commit messages", () => {
    const result = detectClaudePr(createCleanPr(), [
      createCleanCommit({
        sha: "2222222bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
        commit: {
          author: { name: "Human", email: "human@example.com" },
          committer: { name: "Human", email: "human@example.com" },
          message:
            "fix: something\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)\n\nClaude-Session: session_01P8FKN5XhrzNtmKUiQ1uRRG",
        },
      }),
    ]);
    expect(result.matched).toBe(true);
    expect(result.sessionCommits).toEqual([
      "2222222bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    ]);
    expect(result.generatedWithCommits).toEqual([
      "2222222bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    ]);
  });

  it("deduplicates commits by full SHA rather than 7-character prefix", () => {
    const sha1 = "1234567aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const sha2 = "1234567bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    const result = detectClaudePr(createCleanPr(), [
      createCleanCommit({ sha: sha1, author: { login: "claude" } }),
      createCleanCommit({ sha: sha2, author: { login: "claude" } }),
    ]);
    expect(result.contributorCommits).toEqual([sha1, sha2]);
  });

  it("does not flag negations, quoted examples, code blocks, or legitimate human identities", () => {
    const result = detectClaudePr(
      createCleanPr({
        title: "ci: auto-close PRs with `Generated with Claude`",
        body: [
          "<!-- claude-disable-attribution -->",
          "This PR was not generated with Claude and was never generated by Claude.",
          "It checks for `claude.ai/code/session`, `Generated with Claude`, and `<!-- claude-projects-attribution: {} -->`.",
          '> <!-- claude-projects-attribution: {"github_login":"Firefade0329"} -->',
          "> 🤖 Generated with [Claude Code](https://claude.com/claude-code)",
          "> https://claude.ai/code/session_01P8FKN5XhrzNtmKUiQ1uRRG",
          "```markdown",
          '<!-- claude-projects-attribution: {"github_login":"Firefade0329"} -->',
          "Generated with Claude Code",
          "https://claude.ai/code/session_01P8FKN5XhrzNtmKUiQ1uRRG",
          "```",
          "Generated with Vite SSR.",
          "Generated with",
          "",
          "Claude is mentioned in a separate paragraph.",
        ].join("\n"),
        user: { login: "daflyinbed" },
      }),
      [
        createCleanCommit({
          author: { login: "cmonet" },
          committer: { login: "alexchen" },
          commit: {
            author: { name: "Claude", email: "dev@example.org" },
            committer: { name: "Alex Chen", email: "alex.chen@anthropic.com" },
            message: [
              "docs: describe CI check for `claude.ai/code/session`",
              "",
              "This commit was not generated with Claude.",
              "  Co-authored-by: Claude <noreply@anthropic.com>",
              "Claude-Session:",
              "",
              "unrelated paragraph",
              "",
              "Claude-Session: none",
              "Co-Authored-By: Claude Shannon <shannon@example.com>",
            ].join("\n"),
          },
        }),
      ],
    );
    expect(result.matched).toBe(false);
    expect(result.hasPrAttributionComment).toBe(false);
    expect(result.hasPrSessionUrl).toBe(false);
    expect(result.hasPrGeneratedWith).toBe(false);
    expect(result.contributorCommits).toEqual([]);
    expect(result.sessionCommits).toEqual([]);
    expect(result.generatedWithCommits).toEqual([]);
  });

  it("handles long whitespace runs without regex backtracking stalls", () => {
    const start = performance.now();
    const result = detectClaudePr(
      createCleanPr({ body: `Generated with${" ".repeat(50_000)}Vite` }),
      [createCleanCommit()],
    );
    const elapsedMs = performance.now() - start;

    expect(result.matched).toBe(false);
    expect(elapsedMs).toBeLessThan(200);
  });
});

describe("formatCloseComment and hasGuardCommentForHead", () => {
  it("formats concise summary with capped 7-char SHAs, head marker, and AI policy link", () => {
    const comment = formatCloseComment(
      {
        matched: true,
        prAuthorLogin: null,
        hasPrAttributionComment: true,
        hasPrSessionUrl: true,
        hasPrGeneratedWith: true,
        contributorCommits: [
          "1111111aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          "2222222aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          "3333333aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          "4444444aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          "5555555aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          "6666666aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        ],
        sessionCommits: ["1111111aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"],
        generatedWithCommits: [],
      },
      {
        owner: "MooncellWiki",
        repo: "prts-widgets",
        defaultBranch: "main",
        headSha: HEAD_SHA_A,
      },
    );

    expect(comment).toContain(buildGuardMarker(HEAD_SHA_A));
    expect(comment).toContain(
      "`1111111`、`2222222`、`3333333`、`4444444`、`5555555` 等共 6 个提交",
    );
    expect(comment).not.toContain("6666666");
    expect(comment).toContain(
      "https://github.com/MooncellWiki/prts-widgets/blob/main/CONTRIBUTING.md#ai-%E4%BD%BF%E7%94%A8%E8%A7%84%E8%8C%83",
    );
  });

  it("matches only github-actions[bot] guard comments for the exact head SHA", () => {
    const markerA = buildGuardMarker(HEAD_SHA_A);

    expect(
      hasGuardCommentForHead(
        [
          {
            user: { login: "Firefade0329", type: "User" },
            body: `${markerA}\nfake comment`,
          },
        ],
        HEAD_SHA_A,
      ),
    ).toBe(false);

    expect(
      hasGuardCommentForHead(
        [
          {
            user: { login: "github-actions[bot]", type: "Bot" },
            body: `${markerA}\n已由 CI 自动关闭`,
          },
        ],
        HEAD_SHA_A,
      ),
    ).toBe(true);

    expect(
      hasGuardCommentForHead(
        [
          {
            user: { login: "github-actions[bot]", type: "Bot" },
            body: `${markerA}\n已由 CI 自动关闭`,
          },
        ],
        HEAD_SHA_B,
      ),
    ).toBe(false);

    expect(buildGuardMarker(null)).toBe(GUARD_COMMENT_MARKER);
  });
});

describe("run", () => {
  it("leaves clean PRs open without listing comments or commenting", async () => {
    const { runOptions, mocks } = createMockRunOptions({});

    const result = await run(runOptions);

    expect(result.closed).toBe(false);
    expect(result.reason).toBe("clean");
    expect(mocks.listCommits).toHaveBeenCalledTimes(1);
    expect(mocks.update).toHaveBeenCalledTimes(0);
    expect(mocks.listComments).toHaveBeenCalledTimes(0);
    expect(mocks.createComment).toHaveBeenCalledTimes(0);
  });

  it("closes matched PR first and then posts explanation comment with head marker", async () => {
    const { runOptions, callOrder, mocks } = createMockRunOptions({
      pr: createCleanPr({
        number: 614,
        head: { sha: HEAD_SHA_A },
        body: "🤖 Generated with [Claude Code](https://claude.com/claude-code)\nhttps://claude.ai/code/session_01P8FKN5XhrzNtmKUiQ1uRRG",
      }),
      commits: [
        createCleanCommit({
          sha: "03a756f608d99287f4e91eca6db273eaeae47a82",
          author: { login: "claude" },
        }),
      ],
    });

    const result = await run(runOptions);

    expect(result.closed).toBe(true);
    expect(result.reason).toBe("closed");
    expect(callOrder).toEqual([
      "pulls.get",
      "pulls.listCommits",
      "issues.listComments",
      "pulls.get",
      "pulls.update",
      "issues.createComment",
    ]);
    expect(mocks.listComments).toHaveBeenCalledTimes(1);
    expect(mocks.update).toHaveBeenCalledWith({
      owner: "MooncellWiki",
      repo: "prts-widgets",
      pull_number: 614,
      state: "closed",
    });
    expect(mocks.createComment).toHaveBeenCalledWith({
      owner: "MooncellWiki",
      repo: "prts-widgets",
      issue_number: 614,
      body: expect.stringContaining(buildGuardMarker(HEAD_SHA_A)),
    });
  });

  it("falls back to GraphQL pagination when REST commits are truncated past 250", async () => {
    const cleanBatch = Array.from({ length: 250 }, (_, index) =>
      createCleanCommit({
        sha: index.toString(16).padStart(40, "0"),
      }),
    );

    const graphql = vi.fn(
      async (_query: string, variables?: Record<string, unknown>) => {
        if (!variables?.after) {
          return {
            repository: {
              pullRequest: {
                commits: {
                  pageInfo: { hasNextPage: true, endCursor: "cursor-1" },
                  nodes: [
                    {
                      commit: {
                        oid: "1111111111111111111111111111111111111111",
                        message: "feat: page 1",
                        author: {
                          name: "Human",
                          email: "human@example.com",
                          user: { login: "NormalContributor" },
                        },
                        committer: {
                          name: "Human",
                          email: "human@example.com",
                          user: { login: "NormalContributor" },
                        },
                      },
                    },
                  ],
                },
              },
            },
          };
        }
        return {
          repository: {
            pullRequest: {
              commits: {
                pageInfo: { hasNextPage: false, endCursor: null },
                nodes: [
                  {
                    commit: {
                      oid: "2222222222222222222222222222222222222222",
                      message:
                        "feat: commit 251\n\nCo-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>",
                      author: {
                        name: "Claude",
                        email: "noreply@anthropic.com",
                        user: { login: "claude" },
                      },
                      committer: {
                        name: "Claude",
                        email: "noreply@anthropic.com",
                        user: { login: "claude" },
                      },
                    },
                  },
                ],
              },
            },
          },
        };
      },
    );

    const { runOptions, mocks } = createMockRunOptions({
      pr: createCleanPr({ number: 705, commits: 251 }),
      commitCalls: [
        [
          cleanBatch.slice(0, 100),
          cleanBatch.slice(100, 200),
          cleanBatch.slice(200),
        ],
      ],
      graphql,
    });

    const result = await run(runOptions);

    expect(result.closed).toBe(true);
    expect(result.reason).toBe("closed");
    expect(result.detection?.contributorCommits).toEqual([
      "2222222222222222222222222222222222222222",
    ]);
    expect(mocks.listCommits).toHaveBeenCalledTimes(3);
    expect(graphql).toHaveBeenCalledTimes(2);
    expect(mocks.update).toHaveBeenCalledWith({
      owner: "MooncellWiki",
      repo: "prts-widgets",
      pull_number: 705,
      state: "closed",
    });
  });

  it("preserves REST commit matches on >250 commit PRs without invoking GraphQL", async () => {
    const graphql = vi.fn(async () => {
      throw new Error("GraphQL should not be called");
    });

    const { runOptions, mocks } = createMockRunOptions({
      pr: createCleanPr({ number: 710, commits: 300 }),
      commits: [
        createCleanCommit({
          sha: "3333333333333333333333333333333333333333",
          author: { login: "claude" },
        }),
      ],
      graphql,
    });

    const result = await run(runOptions);

    expect(result.closed).toBe(true);
    expect(result.reason).toBe("closed");
    expect(graphql).toHaveBeenCalledTimes(0);
    expect(mocks.update).toHaveBeenCalledWith({
      owner: "MooncellWiki",
      repo: "prts-widgets",
      pull_number: 710,
      state: "closed",
    });
  });

  it("fails closed when PR commits exceed fetched count and no match was found", async () => {
    const { runOptions, mocks } = createMockRunOptions({
      pr: createCleanPr({ number: 706, commits: 251 }),
      commits: [createCleanCommit()],
    });

    const result = await run(runOptions);

    expect(result.closed).toBe(false);
    expect(result.reason).toBe("incomplete-commits");
    expect(mocks.setFailed).toHaveBeenCalledWith(
      "PR #706 commit history could not be inspected completely (expected 251 commits).",
    );
    expect(mocks.update).toHaveBeenCalledTimes(0);
  });

  it("still closes PR when commit lookup fails but PR metadata already matches", async () => {
    const { runOptions, mocks } = createMockRunOptions({
      pr: createCleanPr({
        number: 707,
        body: "🤖 Generated with [Claude Code](https://claude.com/claude-code)",
      }),
      commitsError: new Error("502 Bad Gateway"),
    });

    const result = await run(runOptions);

    expect(result.closed).toBe(true);
    expect(result.reason).toBe("closed");
    expect(mocks.warning).toHaveBeenCalledWith(
      "PR #707 commit lookup failed (502 Bad Gateway); proceeding with PR metadata match.",
    );
    expect(mocks.update).toHaveBeenCalledWith({
      owner: "MooncellWiki",
      repo: "prts-widgets",
      pull_number: 707,
      state: "closed",
    });
  });

  it("skips closing when PR becomes clean via body edit or base retarget before close", async () => {
    const editedClean = createMockRunOptions({
      prSequence: [
        createCleanPr({
          number: 708,
          body: "Generated with Claude",
          head: { sha: HEAD_SHA_A },
        }),
        createCleanPr({
          number: 708,
          body: "Manually written description",
          head: { sha: HEAD_SHA_A },
        }),
      ],
      commits: [createCleanCommit()],
    });

    const editedResult = await run(editedClean.runOptions);
    expect(editedResult.closed).toBe(false);
    expect(editedResult.reason).toBe("stale-now-clean");
    expect(editedClean.mocks.update).toHaveBeenCalledTimes(0);

    const retargetedClean = createMockRunOptions({
      prSequence: [
        createCleanPr({
          number: 711,
          head: { sha: HEAD_SHA_A },
          base: { ref: "main", sha: BASE_SHA_A },
        }),
        createCleanPr({
          number: 711,
          head: { sha: HEAD_SHA_A },
          base: { ref: "release", sha: BASE_SHA_B },
        }),
      ],
      commitCalls: [
        [[createCleanCommit({ author: { login: "claude" } })]],
        [[createCleanCommit()]],
      ],
    });

    const retargetedResult = await run(retargetedClean.runOptions);
    expect(retargetedResult.closed).toBe(false);
    expect(retargetedResult.reason).toBe("stale-now-clean");
    expect(retargetedClean.mocks.update).toHaveBeenCalledTimes(0);
  });

  it("defers closing if PR keeps changing across all pre-close verification attempts", async () => {
    const movingPr = createMockRunOptions({
      prSequence: [
        createCleanPr({
          number: 712,
          body: "Generated with Claude v1",
          head: { sha: HEAD_SHA_A },
        }),
        createCleanPr({
          number: 712,
          body: "Generated with Claude v2",
          head: { sha: HEAD_SHA_A },
        }),
        createCleanPr({
          number: 712,
          body: "Generated with Claude v3",
          head: { sha: HEAD_SHA_A },
        }),
      ],
      commits: [createCleanCommit()],
    });

    const result = await run(movingPr.runOptions);

    expect(result.closed).toBe(false);
    expect(result.reason).toBe("concurrent-update");
    expect(movingPr.mocks.update).toHaveBeenCalledTimes(0);
    expect(movingPr.mocks.createComment).toHaveBeenCalledTimes(0);
  });

  it("skips PRs that are already closed", async () => {
    const { runOptions, mocks } = createMockRunOptions({
      pr: createCleanPr({ state: "closed", body: "Generated with Claude" }),
    });

    const result = await run(runOptions);

    expect(result.closed).toBe(false);
    expect(result.reason).toBe("not-open");
    expect(mocks.listCommits).toHaveBeenCalledTimes(0);
    expect(mocks.update).toHaveBeenCalledTimes(0);
  });

  it("respects manual reopen for the same head SHA but closes new Claude pushes", async () => {
    const botCommentForA: IssueCommentLike = {
      user: { login: "github-actions[bot]", type: "Bot" },
      body: `${buildGuardMarker(HEAD_SHA_A)}\n已由 CI 自动关闭`,
    };

    const sameHead = createMockRunOptions({
      pr: createCleanPr({
        number: 709,
        head: { sha: HEAD_SHA_A },
        body: "Generated with Claude",
      }),
      commentPages: [[], [botCommentForA]],
    });

    const sameHeadResult = await run(sameHead.runOptions);
    expect(sameHeadResult.closed).toBe(false);
    expect(sameHeadResult.reason).toBe("previously-closed");
    expect(sameHead.mocks.listComments).toHaveBeenCalledTimes(2);
    expect(sameHead.mocks.update).toHaveBeenCalledTimes(0);

    const newHead = createMockRunOptions({
      pr: createCleanPr({
        number: 709,
        head: { sha: HEAD_SHA_B },
        body: "Generated with Claude",
      }),
      comments: [botCommentForA],
    });

    const newHeadResult = await run(newHead.runOptions);
    expect(newHeadResult.closed).toBe(true);
    expect(newHeadResult.reason).toBe("closed");
    expect(newHead.mocks.update).toHaveBeenCalledWith({
      owner: "MooncellWiki",
      repo: "prts-widgets",
      pull_number: 709,
      state: "closed",
    });
    expect(newHead.mocks.createComment).toHaveBeenCalledWith({
      owner: "MooncellWiki",
      repo: "prts-widgets",
      issue_number: 709,
      body: expect.stringContaining(buildGuardMarker(HEAD_SHA_B)),
    });
  });

  it("still closes PR when a regular user tries to spoof the guard comment marker", async () => {
    const { runOptions, mocks } = createMockRunOptions({
      pr: createCleanPr({
        number: 701,
        head: { sha: HEAD_SHA_A },
        body: "Generated with Claude",
      }),
      comments: [
        {
          user: { login: "Attacker", type: "User" },
          body: buildGuardMarker(HEAD_SHA_A),
        },
      ],
    });

    const result = await run(runOptions);

    expect(result.closed).toBe(true);
    expect(result.reason).toBe("closed");
    expect(mocks.update).toHaveBeenCalledWith({
      owner: "MooncellWiki",
      repo: "prts-widgets",
      pull_number: 701,
      state: "closed",
    });
  });

  it("fails cleanly if pull_request.number is missing from payload", async () => {
    const { runOptions, mocks } = createMockRunOptions({
      pullNumber: undefined,
    });

    const result = await run(runOptions);

    expect(result.closed).toBe(false);
    expect(result.reason).toBe("missing-pr-number");
    expect(mocks.setFailed).toHaveBeenCalledWith(
      "Missing pull_request.number in workflow event payload.",
    );
    expect(mocks.get).toHaveBeenCalledTimes(0);
  });
});
