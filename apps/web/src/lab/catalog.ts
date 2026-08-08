export type LabScope = 'fleet' | 'single';
export type LabGroup = 'guided' | 'structure' | 'fleet' | 'research' | 'single';

export interface LabExperiment {
  id: string;
  scope: LabScope;
  group: LabGroup;
  title: string;
  blurb: string;
  /** Short nod to the viz tradition this borrows from. */
  inspiredBy: string;
}

export const LAB_GROUPS: { id: LabGroup; label: string }[] = [
  { id: 'guided', label: 'Guided review' },
  { id: 'structure', label: 'Code structure' },
  { id: 'fleet', label: 'Fleet / multi-agent' },
  { id: 'research', label: 'Research-backed' },
  { id: 'single', label: 'Single agent' },
];

/**
 * Experimental surfaces — kept out of Story / Chat / Map so we can try ideas
 * without committing the main review path.
 */
export const LAB_EXPERIMENTS: LabExperiment[] = [
  {
    id: 'scan-funnel',
    scope: 'fleet',
    group: 'guided',
    title: 'Scan → Focus → Inspect',
    blurb:
      'Conversion funnel for the human brain: overview first, then zoom a neighbourhood, then open one path.',
    inspiredBy: 'Shneiderman mantra (1996)',
  },
  {
    id: 'investigation',
    scope: 'fleet',
    group: 'guided',
    title: 'Investigation',
    blurb:
      'Linked time brush + folder icicle + drillable mosaic + failure spine. For 3000-file refactors and forensics.',
    inspiredBy: 'Splunk dashboard · brushing & linking',
  },
  {
    id: 'code-explorer',
    scope: 'fleet',
    group: 'structure',
    title: 'Code explorer',
    blurb:
      'VS Code–shaped tree of every folder/file from traces. Heat bars mark the biggest refactors; hot branches auto-expand.',
    inspiredBy: 'VS Code explorer · code city heat',
  },
  {
    id: 'project-blast',
    scope: 'fleet',
    group: 'structure',
    title: 'Project blast radius',
    blurb: 'Treemap of edits across all sessions in a project, not one chat.',
    inspiredBy: 'Shneiderman treemap',
  },
  {
    id: 'fleet-gantt',
    scope: 'fleet',
    group: 'fleet',
    title: 'Fleet Gantt',
    blurb: 'Every session as a bar on one clock. Spot overlap and overnight runs.',
    inspiredBy: 'Splunk timeline · APM waterfall',
  },
  {
    id: 'collision',
    scope: 'fleet',
    group: 'fleet',
    title: 'Collision matrix',
    blurb: 'Which files did more than one agent touch? Hot cells = risk.',
    inspiredBy: 'Co-occurrence matrix',
  },
  {
    id: 'topology',
    scope: 'fleet',
    group: 'fleet',
    title: 'Agent ↔ file topology',
    blurb: 'Bipartite map: sessions on the left, hot paths on the right.',
    inspiredBy: 'Datadog service map',
  },
  {
    id: 'change-stream',
    scope: 'fleet',
    group: 'fleet',
    title: 'Change stream',
    blurb: 'Append-only tail of writes across agents — the SIEM view.',
    inspiredBy: 'Splunk event stream',
  },
  {
    id: 'punchcard',
    scope: 'fleet',
    group: 'fleet',
    title: 'Activity punchcard',
    blurb: 'Hour × weekday density for the whole fleet.',
    inspiredBy: 'GitHub punchcard',
  },
  {
    id: 'project-lanes',
    scope: 'fleet',
    group: 'fleet',
    title: 'Project lanes',
    blurb: 'One swimlane per project; bars are agents. Where did attention go?',
    inspiredBy: 'Swimlane Gantt',
  },
  {
    id: 'flow-sankey',
    scope: 'fleet',
    group: 'research',
    title: 'Agent → folder → outcome',
    blurb: 'Sankey-style flow from who acted, through where they wrote, to clean/changed/failed.',
    inspiredBy: 'Sankey · process mining',
  },
  {
    id: 'co-change',
    scope: 'fleet',
    group: 'research',
    title: 'Co-change coupling',
    blurb: 'Files that keep changing in the same turn — review partners after a refactor.',
    inspiredBy: 'Evolutionary coupling (Zimmermann)',
  },
  {
    id: 'small-multiples',
    scope: 'fleet',
    group: 'research',
    title: 'Small multiples',
    blurb: 'One sparkline per agent on a shared clock. Compare burst shapes at a glance.',
    inspiredBy: 'Tufte / Cleveland small multiples',
  },
  {
    id: 'focus-context',
    scope: 'fleet',
    group: 'research',
    title: 'Fisheye file rank',
    blurb: 'Focus+context list: the focal band is readable; the rest shrinks to ticks.',
    inspiredBy: 'Furnas fisheye (1986)',
  },
  {
    id: 'horizon-fleet',
    scope: 'fleet',
    group: 'research',
    title: 'Horizon fleet',
    blurb: 'Dense horizon charts so dozens of agents fit without a skyscraper page.',
    inspiredBy: 'Heer · Kong · Agrawala horizon charts',
  },
  {
    id: 'density',
    scope: 'single',
    group: 'single',
    title: 'Edit density',
    blurb: 'Histogram of writes over the selected session’s lifetime.',
    inspiredBy: 'Splunk timechart',
  },
  {
    id: 'phase-flame',
    scope: 'single',
    group: 'single',
    title: 'Phase flame',
    blurb: 'Explore / edit / test stacked across turns — where the hour went.',
    inspiredBy: 'Flame chart · stacked area',
  },
  {
    id: 'turn-river',
    scope: 'single',
    group: 'single',
    title: 'Turn river',
    blurb: 'Each turn is a width proportional to duration; tinted by outcome.',
    inspiredBy: 'ThemeRiver',
  },
  {
    id: 'file-orbit',
    scope: 'single',
    group: 'single',
    title: 'File orbit',
    blurb: 'Files ranked by work, ringed by folder. Click to see churn.',
    inspiredBy: 'Radial importance',
  },
  {
    id: 'command-freq',
    scope: 'single',
    group: 'single',
    title: 'Command frequency',
    blurb: 'What the agent kept running — bars by shell command family.',
    inspiredBy: 'Top values · Pareto',
  },
];
