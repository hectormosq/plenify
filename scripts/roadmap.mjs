import { execFileSync } from "node:child_process";

const QUERY = `
query($owner: String!, $repo: String!) {
  repository(owner: $owner, name: $repo) {
    milestones(states: OPEN, first: 10, orderBy: { field: CREATED_AT, direction: ASC }) {
      nodes {
        title
        description
        issues(first: 100) { nodes { ...issueState } }
      }
    }
    maps: issues(labels: ["wayfinder:map"], states: OPEN, first: 20) {
      nodes {
        number
        title
        body
        subIssues(first: 100) { nodes { number title state labels(first: 10) { nodes { name } } } }
      }
    }
  }
}
fragment issueState on Issue {
  number
  title
  state
  labels(first: 20) { nodes { name } }
  blockedBy(first: 20) { nodes { number state } }
}`;

const DECISION_LABELS = ["wayfinder:grilling", "wayfinder:prototype"];
const TRIAGE_LABELS = ["needs-triage", "needs-info", "ready-for-agent", "ready-for-human"];
const ORDERED_ITEM = /^\s*\d+\.\s+(.*)$/;
const LEADING_ISSUE = /^#(\d+)\b/;
const BUILT_BY = /\bBuilt by: *(#\d+|nothing\b)/i;

const labelsOf = (issue) => issue.labels.nodes.map((label) => label.name);
const openBlockersOf = (issue) => issue.blockedBy.nodes.filter((blocker) => blocker.state === "OPEN");

function fetchRoadmap() {
  const output = execFileSync(
    "gh",
    ["api", "graphql", "-F", "owner={owner}", "-F", "repo={repo}", "-f", `query=${QUERY}`],
    { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
  );
  return JSON.parse(output).data.repository;
}

function buildOrderOf(milestone) {
  const issues = new Map(milestone.issues.nodes.map((issue) => [issue.number, issue]));
  const items = (milestone.description ?? "")
    .split(/\r?\n/)
    .map((line) => line.match(ORDERED_ITEM)?.[1])
    .filter(Boolean)
    .map((text) => {
      const number = Number(text.match(LEADING_ISSUE)?.[1]);
      return { text, number, issue: issues.get(number) };
    });
  const placed = new Set(items.map((item) => item.number));
  const unplaced = milestone.issues.nodes.filter((issue) => issue.state === "OPEN" && !placed.has(issue.number));
  return { items, unplaced };
}

function describeIssue(issue) {
  if (issue.state === "CLOSED") return `done     #${issue.number} ${issue.title}`;
  const blockers = openBlockersOf(issue).map((blocker) => `#${blocker.number}`);
  const triage = labelsOf(issue).filter((label) => TRIAGE_LABELS.includes(label));
  const notes = [...triage, ...(blockers.length ? [`blocked by ${blockers.join(", ")}`] : [])];
  return `${blockers.length ? "blocked " : "open    "} #${issue.number} ${issue.title}${notes.length ? ` [${notes.join("; ")}]` : ""}`;
}

function describeItem({ text, number, issue }) {
  if (issue) return describeIssue(issue);
  return number ? `not in the milestone: ${text}` : `NO ISSUE ${text}`;
}

function outOfScopeSectionOf(body) {
  return body.split(/^## /m).find((section) => /^Out of scope\b/.test(section)) ?? "";
}

function decisionsWithoutBuildIssue(map) {
  const outOfScope = outOfScopeSectionOf(map.body);
  const lines = map.body.split(/\r?\n/);
  const lineOf = (number) => lines.find((line) => new RegExp(`^- \\[.*?\\]\\(\\S*/issues/${number}\\)`).test(line)) ?? "";
  return map.subIssues.nodes
    .filter((ticket) => ticket.state === "CLOSED")
    .filter((ticket) => labelsOf(ticket).some((label) => DECISION_LABELS.includes(label)))
    .filter((ticket) => !outOfScope.includes(`/issues/${ticket.number})`))
    .filter((ticket) => !BUILT_BY.test(lineOf(ticket.number)));
}

function printMilestone(milestone) {
  const { items, unplaced } = buildOrderOf(milestone);
  console.log(`\n${milestone.title}: build order`);
  items.forEach((item, index) => console.log(`  ${index + 1}. ${describeItem(item)}`));
  if (unplaced.length) {
    console.log("\n  Open in the milestone, missing from the order:");
    unplaced.forEach((issue) => console.log(`  - ${describeIssue(issue)}`));
  }
  const next = items.find(({ issue }) => issue?.state === "OPEN" && openBlockersOf(issue).length === 0);
  console.log(`\n  Next: ${next ? `#${next.number} ${next.issue.title}` : "nothing ready to start"}`);
}

function printMap(map) {
  const missing = decisionsWithoutBuildIssue(map);
  if (!missing.length) return;
  console.log(`\n#${map.number} ${map.title}: decisions whose map line has no "Built by:"`);
  missing.forEach((ticket) => console.log(`  - #${ticket.number} ${ticket.title}`));
}

const { milestones, maps } = fetchRoadmap();
if (!milestones.nodes.length) console.log("No open milestone.");
milestones.nodes.forEach(printMilestone);
maps.nodes.forEach(printMap);
