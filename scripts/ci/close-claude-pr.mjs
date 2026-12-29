export const GUARD_COMMENT_MARKER = "<!-- auto-close-claude-pr -->";

const GUARD_COMMENT_HEAD_PREFIX = "<!-- auto-close-claude-pr:head=";

const CLAUDE_LOGIN_RE = /^claude(?:-code)?(?:\[bot\])?$/i;

const CLAUDE_EMAIL_RE =
  /^(?:(?:noreply|claude(?:[-.+_][^@\s]*)?)@anthropic\.com|(?:\d+\+)?claude(?:-code)?(?:\[bot\])?@users\.noreply\.github\.com)$/i;

const CLAUDE_NAME_RE =
  /^claude(?:\[bot\]|[\s-]+(?:code|opus|sonnet|haiku|ai|\d+(?:\.\d+)*)(?:[\s(-].*|\[bot\])?)$/i;

const CLAUDE_ATTRIBUTION_COMMENT_RE =
  /<!--\s*claude-(?:projects|code)-attribution\s*:/i;

const CLAUDE_SESSION_URL_RE =
  /\bclaude\.(?:ai|com)\/code\/sessions?(?:[_/-]|(?![a-z0-9]))/i;

const CLAUDE_SESSION_VALUE_RE =
  /^(?:https?:\/\/claude\.(?:ai|com)\/code\/sessions?(?:[_/-]\S+)?|session_[a-z0-9_-]+)$/i;

const GENERATED_WITH_CLAUDE_RE =
  /\bgenerated(?:[ \t]+(?:\r?\n[ \t]*)?|\r?\n[ \t]*)(?:with|by)(?:[ \t]+(?:\r?\n[ \t]*)?|\r?\n[ \t]*)(?:<a\b[^>]*>[ \t]*)?(?:[*_`~[]+[ \t]*)?(?:anthropic[ \t]+)?claude(?![a-z0-9])/gi;

const NEGATION_BEFORE_GENERATED_RE =
  /(?:^|[\s([{"'“‘,:;—–-])(?:not|never|no|without|isn['’]t|aren['’]t|wasn['’]t|weren['’]t)[ \t]+$/i;

const GIT_TRAILER_LINE_RE = /^([A-Za-z][A-Za-z0-9-]*):[ \t]*(.*)$/;

const GIT_TRAILER_CONTINUATION_RE = /^[ \t]+\S/;

const CONTRIBUTOR_TRAILER_KEYS = new Set([
  "co-authored-by",
  "signed-off-by",
  "authored-by",
  "committed-by",
]);

const VALID_SHA_RE = /^[0-9a-f]{7,40}$/i;

const MAX_LISTED_COMMITS = 5;
const MAX_GRAPHQL_COMMIT_PAGES = 100;
const MAX_STALE_RECHECKS = 2;

const LIST_PR_COMMITS_GRAPHQL = `
  query ListPrCommits($owner: String!, $repo: String!, $number: Int!, $after: String) {
    repository(owner: $owner, name: $repo) {
      pullRequest(number: $number) {
        commits(first: 100, after: $after) {
          pageInfo {
            hasNextPage
            endCursor
          }
          nodes {
            commit {
              oid
              message
              author {
                name
                email
                user {
                  login
                }
              }
              committer {
                name
                email
                user {
                  login
                }
              }
            }
          }
        }
      }
    }
  }
`;

export function isClaudeLogin(login) {
  return typeof login === "string" && CLAUDE_LOGIN_RE.test(login.trim());
}

export function isClaudeEmail(email) {
  return typeof email === "string" && CLAUDE_EMAIL_RE.test(email.trim());
}

export function isClaudeName(name) {
  return typeof name === "string" && CLAUDE_NAME_RE.test(name.trim());
}

export function parseContributorTrailer(value) {
  const trimmed = typeof value === "string" ? value.trim() : "";
  const angleMatch = trimmed.match(/^([^<>]*)<([^<>]+)>$/);
  if (angleMatch) {
    return {
      name: angleMatch[1].trim(),
      email: angleMatch[2].trim(),
    };
  }
  if (trimmed.includes("@")) {
    return { name: "", email: trimmed };
  }
  return { name: trimmed, email: "" };
}

export function extractGitTrailers(message) {
  if (typeof message !== "string" || message.length === 0) {
    return [];
  }
  const lines = message.split(/\r?\n/);
  let end = lines.length - 1;
  while (end >= 0 && lines[end].trim() === "") {
    end -= 1;
  }
  if (end <= 0) {
    return [];
  }

  const trailers = [];
  let continuationLines = [];

  for (let i = end; i >= 1; i -= 1) {
    const line = lines[i];
    if (GIT_TRAILER_CONTINUATION_RE.test(line)) {
      continuationLines.push(line.trim());
      continue;
    }
    const match = line.match(GIT_TRAILER_LINE_RE);
    if (!match) {
      break;
    }
    continuationLines.reverse();
    const parts = [match[2].trim(), ...continuationLines].filter(
      (part) => part.length > 0,
    );
    continuationLines = [];
    if (parts.length === 0) {
      break;
    }
    trailers.push({
      key: match[1].toLowerCase(),
      value: parts.join(" "),
    });
  }

  trailers.reverse();
  return trailers;
}

export function stripQuotedAndCodeMarkdown(text) {
  if (typeof text !== "string" || text.length === 0) {
    return "";
  }
  const lines = text.split(/\r?\n/);
  const kept = [];
  let activeFence = null;

  for (const line of lines) {
    const fenceMatch = line.match(/^[ \t]{0,3}(`{3,}|~{3,})/);
    if (activeFence) {
      if (
        fenceMatch &&
        fenceMatch[1][0] === activeFence[0] &&
        fenceMatch[1].length >= activeFence.length
      ) {
        activeFence = null;
      }
      continue;
    }
    if (fenceMatch) {
      activeFence = fenceMatch[1];
      continue;
    }
    if (/^[ \t]{0,3}>/.test(line)) {
      continue;
    }
    kept.push(line.replace(/`[^`\r\n]*`/g, " "));
  }

  return kept.join("\n");
}

function hasGeneratedWithClaude(text) {
  if (typeof text !== "string" || text.length === 0) {
    return false;
  }
  GENERATED_WITH_CLAUDE_RE.lastIndex = 0;
  let match = GENERATED_WITH_CLAUDE_RE.exec(text);
  while (match !== null) {
    const prefix = text.slice(Math.max(0, match.index - 24), match.index);
    if (!NEGATION_BEFORE_GENERATED_RE.test(prefix)) {
      return true;
    }
    match = GENERATED_WITH_CLAUDE_RE.exec(text);
  }
  return false;
}

function isClaudeGitIdentity(identity) {
  if (!identity || typeof identity !== "object") {
    return false;
  }
  return isClaudeEmail(identity.email) || isClaudeName(identity.name);
}

function hasClaudeContributorTrailer(trailers) {
  for (const trailer of trailers) {
    if (!CONTRIBUTOR_TRAILER_KEYS.has(trailer.key)) {
      continue;
    }
    const { name, email } = parseContributorTrailer(trailer.value);
    if (isClaudeEmail(email) || isClaudeName(name)) {
      return true;
    }
  }
  return false;
}

function hasClaudeSessionTrailer(trailers) {
  for (const trailer of trailers) {
    if (
      trailer.key === "claude-session" &&
      CLAUDE_SESSION_VALUE_RE.test(trailer.value)
    ) {
      return true;
    }
  }
  return false;
}

function normalizeSha(sha) {
  if (typeof sha === "string" && VALID_SHA_RE.test(sha.trim())) {
    return sha.trim().toLowerCase();
  }
  return "unknown";
}

function pushUnique(list, value) {
  if (!list.includes(value)) {
    list.push(value);
  }
}

export function detectClaudePr(pr, commits = []) {
  const title = typeof pr?.title === "string" ? pr.title : "";
  const body = typeof pr?.body === "string" ? pr.body : "";
  const sanitizedTitle = stripQuotedAndCodeMarkdown(title);
  const sanitizedBody = stripQuotedAndCodeMarkdown(body);
  const sanitizedPrText = `${sanitizedTitle}\n${sanitizedBody}`;

  const prAuthorLogin = isClaudeLogin(pr?.user?.login)
    ? pr.user.login.trim()
    : null;
  const hasPrAttributionComment =
    CLAUDE_ATTRIBUTION_COMMENT_RE.test(sanitizedBody);
  const hasPrSessionUrl = CLAUDE_SESSION_URL_RE.test(sanitizedPrText);
  const hasPrGeneratedWith = hasGeneratedWithClaude(sanitizedPrText);

  const contributorCommits = [];
  const sessionCommits = [];
  const generatedWithCommits = [];

  for (const commit of Array.isArray(commits) ? commits : []) {
    const fullSha = normalizeSha(commit?.sha);
    const message =
      typeof commit?.commit?.message === "string" ? commit.commit.message : "";
    const trailers = extractGitTrailers(message);
    const sanitizedMessage = stripQuotedAndCodeMarkdown(message);

    const hasClaudeContributor =
      isClaudeLogin(commit?.author?.login) ||
      isClaudeLogin(commit?.committer?.login) ||
      isClaudeGitIdentity(commit?.commit?.author) ||
      isClaudeGitIdentity(commit?.commit?.committer) ||
      hasClaudeContributorTrailer(trailers);

    if (hasClaudeContributor) {
      pushUnique(contributorCommits, fullSha);
    }

    if (
      CLAUDE_SESSION_URL_RE.test(sanitizedMessage) ||
      hasClaudeSessionTrailer(trailers)
    ) {
      pushUnique(sessionCommits, fullSha);
    }

    if (hasGeneratedWithClaude(sanitizedMessage)) {
      pushUnique(generatedWithCommits, fullSha);
    }
  }

  const matched =
    prAuthorLogin !== null ||
    hasPrAttributionComment ||
    hasPrSessionUrl ||
    hasPrGeneratedWith ||
    contributorCommits.length > 0 ||
    sessionCommits.length > 0 ||
    generatedWithCommits.length > 0;

  return {
    matched,
    prAuthorLogin,
    hasPrAttributionComment,
    hasPrSessionUrl,
    hasPrGeneratedWith,
    contributorCommits,
    sessionCommits,
    generatedWithCommits,
  };
}

function formatCommitList(shas) {
  const shown = shas
    .slice(0, MAX_LISTED_COMMITS)
    .map((sha) => `\`${sha === "unknown" ? sha : sha.slice(0, 7)}\``)
    .join("、");
  if (shas.length > MAX_LISTED_COMMITS) {
    return `${shown} 等共 ${shas.length} 个提交`;
  }
  return shown;
}

export function buildGuardMarker(headSha) {
  const normalized = normalizeSha(headSha);
  if (normalized === "unknown") {
    return GUARD_COMMENT_MARKER;
  }
  return `${GUARD_COMMENT_HEAD_PREFIX}${normalized} -->`;
}

export function formatCloseComment(detection, options = {}) {
  const reasons = [];

  if (detection.prAuthorLogin) {
    reasons.push(
      `PR 作者为 Claude 账号/机器人（\`${detection.prAuthorLogin}\`）`,
    );
  }
  if (detection.hasPrAttributionComment) {
    reasons.push("PR 描述包含 Claude 自动归因标记（`claude-*-attribution`）");
  }
  if (detection.hasPrSessionUrl) {
    reasons.push(
      "PR 标题或描述包含 Claude Code 会话链接（`claude.ai/code/session` / `claude.com/code/session`）",
    );
  }
  if (detection.hasPrGeneratedWith) {
    reasons.push("PR 标题或描述包含 `Generated with/by Claude` 生成标记");
  }
  if (detection.contributorCommits.length > 0) {
    reasons.push(
      `以下提交包含 Claude 贡献者信息（作者、提交者或 \`Co-Authored-By\` / \`Signed-off-by\` 等 trailer）：${formatCommitList(detection.contributorCommits)}`,
    );
  }
  if (detection.sessionCommits.length > 0) {
    reasons.push(
      `以下提交包含 Claude Code 会话链接或 \`Claude-Session\` 标识：${formatCommitList(detection.sessionCommits)}`,
    );
  }
  if (detection.generatedWithCommits.length > 0) {
    reasons.push(
      `以下提交包含 \`Generated with/by Claude\` 生成标记：${formatCommitList(detection.generatedWithCommits)}`,
    );
  }

  const owner =
    typeof options.owner === "string" && options.owner.length > 0
      ? options.owner
      : "MooncellWiki";
  const repo =
    typeof options.repo === "string" && options.repo.length > 0
      ? options.repo
      : "prts-widgets";
  const defaultBranch =
    typeof options.defaultBranch === "string" &&
    options.defaultBranch.length > 0
      ? options.defaultBranch
      : "main";
  const contributingUrl = `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/blob/${encodeURIComponent(defaultBranch)}/CONTRIBUTING.md#ai-%E4%BD%BF%E7%94%A8%E8%A7%84%E8%8C%83`;

  const reasonLines = reasons.map((reason) => `- ${reason}`).join("\n");

  return [
    buildGuardMarker(options.headSha),
    "检测到该 PR 命中了 Claude 自动生成或直接提交规则，已由 CI 自动关闭：",
    "",
    reasonLines,
    "",
    `本仓库欢迎经过充分人工审查与验证的 AI 辅助贡献，但不接受直接由 Claude 账号/会话自动生成并提交的 PR。请先阅读 [贡献指南（AI 使用规范）](${contributingUrl})，在本地理解并验证改动后，以你自己的名义重新提交。`,
  ].join("\n");
}

export function hasGuardCommentForHead(comments = [], headSha = null) {
  const expectedMarker = buildGuardMarker(headSha);
  for (const comment of Array.isArray(comments) ? comments : []) {
    if (
      comment?.user?.login !== "github-actions[bot]" ||
      comment?.user?.type !== "Bot" ||
      typeof comment?.body !== "string"
    ) {
      continue;
    }
    if (comment.body.includes(expectedMarker)) {
      return true;
    }
  }
  return false;
}

async function fetchCommitsViaGraphql(github, { owner, repo, pullNumber }) {
  const commits = [];
  let after = null;

  for (let page = 0; page < MAX_GRAPHQL_COMMIT_PAGES; page += 1) {
    const response = await github.graphql(LIST_PR_COMMITS_GRAPHQL, {
      owner,
      repo,
      number: pullNumber,
      after,
    });
    const connection = response?.repository?.pullRequest?.commits;
    const nodes = Array.isArray(connection?.nodes) ? connection.nodes : [];
    for (const node of nodes) {
      const commit = node?.commit;
      if (!commit) {
        continue;
      }
      commits.push({
        sha: commit.oid ?? null,
        author: commit.author?.user?.login
          ? { login: commit.author.user.login }
          : null,
        committer: commit.committer?.user?.login
          ? { login: commit.committer.user.login }
          : null,
        commit: {
          author: commit.author
            ? {
                name: commit.author.name ?? null,
                email: commit.author.email ?? null,
              }
            : null,
          committer: commit.committer
            ? {
                name: commit.committer.name ?? null,
                email: commit.committer.email ?? null,
              }
            : null,
          message: commit.message ?? "",
        },
      });
    }

    if (!connection?.pageInfo?.hasNextPage || !connection.pageInfo.endCursor) {
      break;
    }
    after = connection.pageInfo.endCursor;
  }

  return commits;
}

function mergeCommits(primaryCommits, extraCommits) {
  const merged = [];
  const seen = new Set();
  for (const commit of [...primaryCommits, ...extraCommits]) {
    const key = normalizeSha(commit?.sha);
    if (key !== "unknown") {
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
    }
    merged.push(commit);
  }
  return merged;
}

async function evaluatePullRequest(
  github,
  core,
  { owner, repo, pullNumber },
  pr,
) {
  const prOnlyDetection = detectClaudePr(pr, []);
  let restCommits;
  try {
    restCommits = await github.paginate(github.rest.pulls.listCommits, {
      owner,
      repo,
      pull_number: pullNumber,
      per_page: 100,
    });
  } catch (error) {
    if (prOnlyDetection.matched) {
      const message = error instanceof Error ? error.message : String(error);
      core.warning(
        `PR #${pullNumber} commit lookup failed (${message}); proceeding with PR metadata match.`,
      );
      return {
        detection: prOnlyDetection,
        incomplete: true,
      };
    }
    throw error;
  }

  const restDetection = detectClaudePr(pr, restCommits);
  const expectedCount = typeof pr.commits === "number" ? pr.commits : null;
  if (
    restDetection.matched ||
    expectedCount === null ||
    restCommits.length >= expectedCount
  ) {
    return {
      detection: restDetection,
      incomplete: expectedCount !== null && restCommits.length < expectedCount,
    };
  }

  if (typeof github.graphql !== "function") {
    return {
      detection: restDetection,
      incomplete: true,
    };
  }

  const graphqlCommits = await fetchCommitsViaGraphql(github, {
    owner,
    repo,
    pullNumber,
  });
  const combinedCommits = mergeCommits(restCommits, graphqlCommits);
  return {
    detection: detectClaudePr(pr, combinedCommits),
    incomplete: combinedCommits.length < expectedCount,
  };
}

function hasPrChanged(previousPr, latestPr) {
  return (
    (latestPr.head?.sha ?? "") !== (previousPr.head?.sha ?? "") ||
    (latestPr.base?.sha ?? "") !== (previousPr.base?.sha ?? "") ||
    (latestPr.base?.ref ?? "") !== (previousPr.base?.ref ?? "") ||
    (latestPr.title ?? "") !== (previousPr.title ?? "") ||
    (latestPr.body ?? "") !== (previousPr.body ?? "")
  );
}

export async function run({ github, context, core }) {
  const pullNumber = context?.payload?.pull_request?.number;
  if (typeof pullNumber !== "number") {
    core.setFailed("Missing pull_request.number in workflow event payload.");
    return { closed: false, reason: "missing-pr-number" };
  }

  const { owner, repo } = context.repo;
  const { data: initialPr } = await github.rest.pulls.get({
    owner,
    repo,
    pull_number: pullNumber,
  });

  if (initialPr.state !== "open") {
    core.info(`PR #${pullNumber} is already ${initialPr.state}; skipping.`);
    return { closed: false, reason: "not-open" };
  }

  let currentPr = initialPr;
  let currentEvaluation = await evaluatePullRequest(
    github,
    core,
    { owner, repo, pullNumber },
    currentPr,
  );
  if (!currentEvaluation.detection.matched) {
    if (currentEvaluation.incomplete) {
      core.setFailed(
        `PR #${pullNumber} commit history could not be inspected completely (expected ${currentPr.commits} commits).`,
      );
      return {
        closed: false,
        reason: "incomplete-commits",
        detection: currentEvaluation.detection,
      };
    }
    core.info(`PR #${pullNumber} passed Claude PR guard check.`);
    return {
      closed: false,
      reason: "clean",
      detection: currentEvaluation.detection,
    };
  }

  const comments = await github.paginate(github.rest.issues.listComments, {
    owner,
    repo,
    issue_number: pullNumber,
    per_page: 100,
  });

  if (hasGuardCommentForHead(comments, currentPr.head?.sha)) {
    core.info(
      `PR #${pullNumber} head ${normalizeSha(currentPr.head?.sha)} was previously auto-closed by this workflow and manually reopened; skipping.`,
    );
    return {
      closed: false,
      reason: "previously-closed",
      detection: currentEvaluation.detection,
    };
  }

  let verifiedStable = false;

  for (let attempt = 0; attempt < MAX_STALE_RECHECKS; attempt += 1) {
    const { data: latestPr } = await github.rest.pulls.get({
      owner,
      repo,
      pull_number: pullNumber,
    });

    if (latestPr.state !== "open") {
      core.info(
        `PR #${pullNumber} became ${latestPr.state} before close; skipping.`,
      );
      return { closed: false, reason: "not-open" };
    }

    if (!hasPrChanged(currentPr, latestPr)) {
      currentPr = latestPr;
      verifiedStable = true;
      break;
    }

    const headChanged =
      (latestPr.head?.sha ?? "") !== (currentPr.head?.sha ?? "");
    currentPr = latestPr;
    currentEvaluation = await evaluatePullRequest(
      github,
      core,
      { owner, repo, pullNumber },
      currentPr,
    );

    if (!currentEvaluation.detection.matched) {
      if (currentEvaluation.incomplete) {
        core.setFailed(
          `PR #${pullNumber} commit history could not be inspected completely after update (expected ${currentPr.commits} commits).`,
        );
        return {
          closed: false,
          reason: "incomplete-commits",
          detection: currentEvaluation.detection,
        };
      }
      core.info(
        `PR #${pullNumber} was updated and is now clean before close; skipping.`,
      );
      return {
        closed: false,
        reason: "stale-now-clean",
        detection: currentEvaluation.detection,
      };
    }

    if (headChanged && hasGuardCommentForHead(comments, currentPr.head?.sha)) {
      core.info(
        `PR #${pullNumber} updated head ${normalizeSha(currentPr.head?.sha)} was previously auto-closed; skipping.`,
      );
      return {
        closed: false,
        reason: "previously-closed",
        detection: currentEvaluation.detection,
      };
    }
  }

  if (!verifiedStable) {
    core.info(
      `PR #${pullNumber} kept changing during pre-close verification; deferring to subsequent workflow run.`,
    );
    return {
      closed: false,
      reason: "concurrent-update",
      detection: currentEvaluation.detection,
    };
  }

  await github.rest.pulls.update({
    owner,
    repo,
    pull_number: pullNumber,
    state: "closed",
  });

  const commentBody = formatCloseComment(currentEvaluation.detection, {
    owner,
    repo,
    defaultBranch:
      context?.payload?.repository?.default_branch ??
      currentPr?.base?.repo?.default_branch ??
      "main",
    headSha: currentPr?.head?.sha ?? null,
  });

  try {
    await github.rest.issues.createComment({
      owner,
      repo,
      issue_number: pullNumber,
      body: commentBody,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `PR #${pullNumber} was closed, but posting the explanation comment failed: ${message}`,
      { cause: error },
    );
  }

  core.info(`Closed Claude-generated PR #${pullNumber}.`);
  return {
    closed: true,
    reason: "closed",
    detection: currentEvaluation.detection,
  };
}
