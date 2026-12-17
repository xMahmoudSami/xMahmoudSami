import { mkdir, writeFile } from "node:fs/promises";

const username = process.env.GH_USERNAME;
const token = process.env.GH_TOKEN;

if (!username || !token) {
  throw new Error("GH_USERNAME and GH_TOKEN are required.");
}

const query = `
  query($login: String!) {
    user(login: $login) {
      followers { totalCount }
      repositories(
        first: 100
        ownerAffiliations: OWNER
        privacy: PUBLIC
        isFork: false
      ) {
        totalCount
        nodes {
          stargazerCount
          forkCount
        }
      }
      contributionsCollection {
        totalCommitContributions
        totalIssueContributions
        totalPullRequestContributions
        contributionCalendar {
          totalContributions
          weeks {
            contributionDays {
              contributionCount
              date
            }
          }
        }
      }
    }
  }
`;

const response = await fetch("https://api.github.com/graphql", {
  method: "POST",
  headers: {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
    "User-Agent": "github-profile-activity-grade"
  },
  body: JSON.stringify({ query, variables: { login: username } })
});

if (!response.ok) {
  throw new Error(`GitHub GraphQL request failed: ${response.status}`);
}

const payload = await response.json();
if (payload.errors?.length) {
  throw new Error(payload.errors.map((e) => e.message).join("; "));
}

const user = payload.data?.user;
if (!user) throw new Error(`GitHub user "${username}" was not found.`);

const repos = user.repositories.nodes;
const contributions = user.contributionsCollection;
const days = contributions.contributionCalendar.weeks.flatMap(w => w.contributionDays);
const activeDays = days.filter(d => d.contributionCount > 0).length;
const totalContributions = contributions.contributionCalendar.totalContributions;
const stars = repos.reduce((sum, r) => sum + r.stargazerCount, 0);
const forks = repos.reduce((sum, r) => sum + r.forkCount, 0);
const collaborations = contributions.totalPullRequestContributions
  + contributions.totalIssueContributions;

// Transparent, capped activity indicators. This is deliberately not a code-quality score.
const parts = [
  { label: "Contribution activity", value: Math.min(totalContributions / 250, 1) * 35, max: 35 },
  { label: "Active days", value: Math.min(activeDays / 120, 1) * 10, max: 10 },
  { label: "Public repositories", value: Math.min(user.repositories.totalCount / 15, 1) * 20, max: 20 },
  { label: "Stars & forks", value: Math.min((stars + forks * 2) / 50, 1) * 20, max: 20 },
  { label: "PR & issue activity", value: Math.min(collaborations / 30, 1) * 15, max: 15 }
];

const score = Math.round(parts.reduce((sum, p) => sum + p.value, 0));
const grade = score >= 90 ? "A+" : score >= 80 ? "A" : score >= 70 ? "B+" :
  score >= 60 ? "B" : score >= 50 ? "C+" : score >= 40 ? "C" :
  score >= 30 ? "D" : "E";

const esc = (s) => String(s).replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;"
}[c]));

const rows = parts.map((p, i) => {
  const y = 220 + i * 43;
  const width = Math.round((p.value / p.max) * 300);
  return `
    <text x="44" y="${y}" class="label">${esc(p.label)}</text>
    <rect x="270" y="${y - 13}" width="300" height="10" rx="5" fill="#25233D"/>
    <rect x="270" y="${y - 13}" width="${width}" height="10" rx="5" fill="url(#bar)"/>
    <text x="592" y="${y - 3}" class="value">${Math.round(p.value)}/${p.max}</text>`;
}).join("");

const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="720" height="465" viewBox="0 0 720 465" role="img" aria-labelledby="title desc">
  <title id="title">${esc(username)} GitHub Activity Grade: ${grade}</title>
  <desc id="desc">A transparent activity score based on public GitHub profile metrics, not code quality.</desc>
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#211E39"/><stop offset="100%" stop-color="#111827"/>
    </linearGradient>
    <linearGradient id="bar" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#3EC6C1"/><stop offset="100%" stop-color="#5B6CF0"/>
    </linearGradient>
    <linearGradient id="grade" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#3EC6C1"/><stop offset="100%" stop-color="#5B6CF0"/>
    </linearGradient>
    <style>
      .title{font:700 21px Arial,sans-serif;fill:#F1EAE3}
      .muted{font:12px Arial,sans-serif;fill:#A9A6C3}
      .label{font:14px Arial,sans-serif;fill:#E4E1F0}
      .value{font:12px Arial,sans-serif;fill:#A9DCD8}
      .grade{font:700 54px Arial,sans-serif;fill:#F1EAE3}
      .score{font:700 15px Arial,sans-serif;fill:#3EC6C1}
    </style>
  </defs>
  <rect x="1" y="1" width="718" height="463" rx="18" fill="url(#bg)" stroke="#45415F"/>
  <text x="34" y="43" class="title">GITHUB ACTIVITY INDEX</text>
  <text x="34" y="65" class="muted">@${esc(username)} · rolling contribution year</text>
  <rect x="535" y="27" width="150" height="118" rx="14" fill="#292641" stroke="#514B78"/>
  <text x="610" y="52" text-anchor="middle" class="muted">ACTIVITY GRADE</text>
  <text x="610" y="111" text-anchor="middle" class="grade">${grade}</text>
  <text x="610" y="132" text-anchor="middle" class="score">${score} / 100</text>
  ${rows}
  <line x1="34" y1="424" x2="686" y2="424" stroke="#45415F"/>
  <text x="34" y="445" class="muted">Based on public GitHub activity signals · Not a code-quality or skill rating</text>
</svg>`;

await mkdir("dist", { recursive: true });
await writeFile("dist/activity-grade.svg", svg, "utf8");
console.log(`Generated ${grade} (${score}/100) for ${username}`);
