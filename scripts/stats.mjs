#!/usr/bin/env node
// Récupère les statistiques publiques du compte via l'API GraphQL de GitHub
// et les écrit dans profile/stats.json. Demande GITHUB_TOKEN dans l'environnement.
// En cas d'échec, l'instantané précédent est conservé.  ->  node scripts/stats.mjs

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const cfg = JSON.parse(readFileSync(join(ROOT, 'profile.config.json'), 'utf8'));
const token = process.env.GITHUB_TOKEN;
if (!token) {
  console.warn('GITHUB_TOKEN absent : statistiques inchangées.');
  process.exit(0);
}

const query = `query($login: String!) {
  user(login: $login) {
    all: repositories(ownerAffiliations: OWNER, privacy: PUBLIC) { totalCount }
    repos: repositories(ownerAffiliations: OWNER, privacy: PUBLIC, isFork: false, first: 100) {
      nodes { stargazerCount languages(first: 10, orderBy: { field: SIZE, direction: DESC }) { edges { size node { name } } } }
    }
    followers { totalCount }
    contributionsCollection {
      totalCommitContributions
      contributionCalendar { totalContributions weeks { contributionDays { date contributionCount } } }
    }
  }
}`;

try {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'profile-builder' },
    body: JSON.stringify({ query, variables: { login: cfg.github.username } }),
  });
  const json = await res.json();
  if (!res.ok || json.errors) throw new Error(JSON.stringify(json.errors ?? json));
  const u = json.data.user;

  const days = u.contributionsCollection.contributionCalendar.weeks
    .flatMap((w) => w.contributionDays)
    .map((d) => ({ date: d.date, count: d.contributionCount }));

  // Série en cours : si rien aujourd'hui, la série d'hier compte encore.
  let current = 0;
  let i = days.length - 1;
  if (i >= 0 && days[i].count === 0) i--;
  for (; i >= 0 && days[i].count > 0; i--) current++;
  let longest = 0, run = 0;
  for (const d of days) { run = d.count > 0 ? run + 1 : 0; longest = Math.max(longest, run); }

  const bytes = {};
  for (const repo of u.repos.nodes) for (const e of repo.languages.edges) bytes[e.node.name] = (bytes[e.node.name] ?? 0) + e.size;
  const total = Object.values(bytes).reduce((a, b) => a + b, 0) || 1;
  const languages = Object.entries(bytes)
    .sort((a, b) => b[1] - a[1])
    .map(([name, size]) => ({ name, share: Math.round((size / total) * 1000) / 1000 }));

  const stats = {
    updatedAt: new Date().toISOString(),
    publicRepos: u.all.totalCount,
    stars: u.repos.nodes.reduce((s, r) => s + r.stargazerCount, 0),
    followers: u.followers.totalCount,
    contributions: u.contributionsCollection.contributionCalendar.totalContributions,
    commits: u.contributionsCollection.totalCommitContributions,
    currentStreak: current,
    longestStreak: longest,
    languages,
    days,
  };
  writeFileSync(join(ROOT, 'profile/stats.json'), JSON.stringify(stats, null, 2) + '\n');
  console.log(`Statistiques à jour : ${stats.contributions} contributions, ${stats.publicRepos} repos publics.`);
} catch (err) {
  console.warn(`Statistiques non mises à jour (${err.message}). L'instantané précédent est conservé.`);
}
