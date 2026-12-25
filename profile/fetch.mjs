import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const configPath = path.join(__dirname, 'config.json');
const outDir = path.join(__dirname, 'data');
const outPath = path.join(outDir, 'github.json');

const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;

if (!token) {
  console.log('No GITHUB_TOKEN found — skipping live fetch. Cards will render with sample data.');
  process.exit(0);
}

const query = `
query ProfileStats($login: String!) {
  user(login: $login) {
    login
    name
    followers {
      totalCount
    }
    repositories(first: 100, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC, orderBy: { field: STARGAZERS, direction: DESC }) {
      totalCount
      nodes {
        name
        stargazerCount
        forkCount
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
          edges {
            size
            node {
              name
              color
            }
          }
        }
      }
    }
    pullRequests(states: [OPEN, CLOSED, MERGED]) {
      totalCount
    }
    issues(states: [OPEN, CLOSED]) {
      totalCount
    }
    contributionsCollection {
      totalCommitContributions
      restrictedContributionsCount
      totalPullRequestContributions
      totalIssueContributions
      totalRepositoryContributions
      contributionCalendar {
        totalContributions
        weeks {
          contributionDays {
            date
            contributionCount
            contributionLevel
          }
        }
      }
    }
  }
}
`;

async function run() {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': `${config.username}-profile-cards`,
    },
    body: JSON.stringify({ query, variables: { login: config.username } }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`GitHub GraphQL API failed (${res.status}): ${body}`);
  }

  const json = await res.json();
  if (json.errors?.length) {
    throw new Error(`GitHub GraphQL errors: ${JSON.stringify(json.errors)}`);
  }

  const user = json.data?.user;
  if (!user) {
    throw new Error(`GitHub user "${config.username}" not found.`);
  }

  const repos = user.repositories?.nodes || [];
  const totalStars = repos.reduce((sum, r) => sum + (r.stargazerCount || 0), 0);

  // Aggregate language byte sizes across public non-fork repos
  const langMap = new Map();
  for (const repo of repos) {
    for (const edge of repo.languages?.edges || []) {
      const name = edge.node?.name;
      if (!name) continue;
      const existing = langMap.get(name) || {
        name,
        color: edge.node?.color || '#E1141A',
        size: 0,
      };
      existing.size += edge.size || 0;
      langMap.set(name, existing);
    }
  }

  const languages = [...langMap.values()]
    .sort((a, b) => b.size - a.size)
    .slice(0, 12);

  const totalLangSize = languages.reduce((sum, l) => sum + l.size, 0) || 1;
  const languagesWithPct = languages.map((l) => ({
    ...l,
    percent: Number(((l.size / totalLangSize) * 100).toFixed(2)),
  }));

  // Flatten contribution calendar days
  const calendar = user.contributionsCollection?.contributionCalendar;
  const weeks = (calendar?.weeks || []).map((w) =>
    w.contributionDays.map((d) => ({
      date: d.date,
      count: d.contributionCount,
      level: levelToNumber(d.contributionLevel),
    }))
  );

  const allDays = weeks.flat();
  const streaks = computeStreaks(allDays);

  const payload = {
    fetchedAt: new Date().toISOString(),
    username: user.login,
    sample: false,
    stats: {
      commits:
        (user.contributionsCollection?.totalCommitContributions || 0) +
        (user.contributionsCollection?.restrictedContributionsCount || 0),
      prs: user.pullRequests?.totalCount || 0,
      issues: user.issues?.totalCount || 0,
      stars: totalStars,
      repos: user.repositories?.totalCount || 0,
      followers: user.followers?.totalCount || 0,
    },
    languages: languagesWithPct,
    calendar: {
      totalContributions: calendar?.totalContributions || 0,
      weeks,
      ...streaks,
    },
  };

  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(payload, null, 2), 'utf8');
  console.log(`Saved GitHub data for ${user.login} to ${path.relative(rootDir, outPath)}`);
}

function levelToNumber(level) {
  switch (level) {
    case 'FIRST_QUARTILE':
      return 1;
    case 'SECOND_QUARTILE':
      return 2;
    case 'THIRD_QUARTILE':
      return 3;
    case 'FOURTH_QUARTILE':
      return 4;
    default:
      return 0;
  }
}

function computeStreaks(days) {
  let longest = 0;
  let longestStart = null;
  let longestEnd = null;
  let runLen = 0;
  let runStart = null;

  for (const day of days) {
    if (day.count > 0) {
      if (runLen === 0) runStart = day.date;
      runLen++;
      if (runLen > longest) {
        longest = runLen;
        longestStart = runStart;
        longestEnd = day.date;
      }
    } else {
      runLen = 0;
      runStart = null;
    }
  }

  // Current streak counting backwards from the latest day (allow today to be 0)
  let current = 0;
  let currentStart = null;
  let currentEnd = null;
  for (let i = days.length - 1; i >= 0; i--) {
    const day = days[i];
    if (day.count > 0) {
      if (current === 0) currentEnd = day.date;
      currentStart = day.date;
      current++;
    } else if (i === days.length - 1) {
      continue;
    } else {
      break;
    }
  }

  return {
    longestStreak: { count: longest, start: longestStart, end: longestEnd },
    currentStreak: { count: current, start: currentStart, end: currentEnd },
  };
}

run().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
