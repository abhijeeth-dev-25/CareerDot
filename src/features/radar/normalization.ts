import type {
  EmploymentType,
  FresherEligibility,
  JobSource,
  WorkArrangement,
} from '@/src/shared/storage';

const SKILL_ALIASES: Record<string, string> = {
  react: 'react',
  reactjs: 'react',
  'react.js': 'react',
  'react js': 'react',
  'react native': 'react native',
  'react-native': 'react native',
  node: 'node.js',
  nodejs: 'node.js',
  'node.js': 'node.js',
  'node js': 'node.js',
  js: 'javascript',
  javascript: 'javascript',
  ts: 'typescript',
  typescript: 'typescript',
  mongo: 'mongodb',
  mongodb: 'mongodb',
  express: 'express',
  expressjs: 'express',
  'express.js': 'express',
  next: 'next.js',
  nextjs: 'next.js',
  'next.js': 'next.js',
  postgres: 'postgresql',
  postgresql: 'postgresql',
  tailwind: 'tailwindcss',
  tailwindcss: 'tailwindcss',
  'tailwind css': 'tailwindcss',
  html: 'html',
  html5: 'html',
  css: 'css',
  css3: 'css',
  mern: 'mern',
  'mern stack': 'mern',
  redux: 'redux',
  graphql: 'graphql',
  rest: 'rest api',
  'rest api': 'rest api',
  'restful api': 'rest api',
  git: 'git',
  docker: 'docker',
  aws: 'aws',
  python: 'python',
  java: 'java',
  c: 'c',
  'c++': 'c++',
  cpp: 'c++',
  'c#': 'c#',
  csharp: 'c#',
  sql: 'sql',
  mysql: 'mysql',
  vite: 'vite',
};

export function normalizeText(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function normalizeSkill(raw: string): string {
  const cleaned = normalizeText(raw);
  return SKILL_ALIASES[cleaned] ?? cleaned;
}

/**
 * Exact normalized alias comparison. Never uses unsafe substring matching
 * (e.g., "Java" != "JavaScript", "C" != "C++" / "CSS", "React" != "React Native").
 */
export function skillsMatch(a: string, b: string): boolean {
  const normA = normalizeSkill(a);
  const normB = normalizeSkill(b);
  if (!normA || !normB) {
    return false;
  }
  return normA === normB;
}

export function normalizeSkillList(skills: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of skills) {
    const trimmed = s.trim();
    if (!trimmed) continue;
    const norm = normalizeSkill(trimmed);
    if (!seen.has(norm)) {
      seen.add(norm);
      out.push(trimmed);
    }
  }
  return out;
}

export function computeJobFingerprint(company: string, title: string, location?: string): string {
  const c = normalizeText(company).replace(/[^a-z0-9 ]/g, '');
  const t = normalizeText(title).replace(/[^a-z0-9 ]/g, '');
  const l = location ? normalizeText(location).replace(/[^a-z0-9 ]/g, '') : '';
  return `${c}::${t}::${l}`.slice(0, 128);
}

const TRACKING_QUERY_PREFIXES = ['utm_'];
const TRACKING_QUERY_KEYS = new Set([
  'fbclid',
  'gclid',
  'dclid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  'igshid',
  'trk',
  'trkinfo',
  'trackingid',
  'ref',
  'refid',
  'src',
  'source',
  'referrer',
  'sessionid',
]);

export interface CanonicalUrlResult {
  canonicalUrl: string;
  sourcePlatform: JobSource;
  sourceJobId?: string | undefined;
}

/**
 * Normalizes a job URL by stripping known tracking parameters while preserving
 * meaningful job identifiers (e.g., LinkedIn currentJobId, Indeed jk, Naukri job ID).
 * Rejects non-HTTP(S) URLs and URLs with embedded credentials.
 */
export function canonicalizeJobUrl(rawUrl: string): CanonicalUrlResult {
  const parsed = new URL(rawUrl.trim());
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http: and https: job URLs are supported.');
  }
  if (parsed.username !== '' || parsed.password !== '') {
    throw new Error('Job URLs with embedded credentials are not allowed.');
  }

  const host = parsed.hostname.toLowerCase();
  let sourcePlatform: JobSource = 'web';
  if (host === 'naukri.com' || host.endsWith('.naukri.com')) {
    sourcePlatform = 'naukri';
  } else if (host === 'linkedin.com' || host.endsWith('.linkedin.com')) {
    sourcePlatform = 'linkedin';
  } else if (host === 'wellfound.com' || host.endsWith('.wellfound.com')) {
    sourcePlatform = 'wellfound';
  } else if (host === 'indeed.com' || host.endsWith('.indeed.com')) {
    sourcePlatform = 'indeed';
  }

  for (const key of [...parsed.searchParams.keys()]) {
    const lower = key.toLowerCase();
    if (
      TRACKING_QUERY_KEYS.has(lower) ||
      TRACKING_QUERY_PREFIXES.some((prefix) => lower.startsWith(prefix))
    ) {
      parsed.searchParams.delete(key);
    }
  }
  parsed.hash = '';
  if (parsed.pathname.length > 1) {
    parsed.pathname = parsed.pathname.replace(/\/+$/, '');
  }

  let sourceJobId: string | undefined;
  if (sourcePlatform === 'linkedin') {
    const viewMatch = parsed.pathname.match(/\/jobs\/view\/(\d+)/);
    sourceJobId = viewMatch?.[1] ?? parsed.searchParams.get('currentJobId') ?? undefined;
  } else if (sourcePlatform === 'indeed') {
    sourceJobId = parsed.searchParams.get('jk') ?? undefined;
  } else if (sourcePlatform === 'naukri') {
    const naukriMatch = parsed.pathname.match(/-(\d{6,})$/);
    sourceJobId = naukriMatch?.[1] ?? undefined;
  } else if (sourcePlatform === 'wellfound') {
    const wfMatch = parsed.pathname.match(/\/jobs\/(\d+)/);
    sourceJobId = wfMatch?.[1] ?? undefined;
  }

  return {
    canonicalUrl: parsed.toString(),
    sourcePlatform,
    ...(sourceJobId ? { sourceJobId } : {}),
  };
}

export interface ParsedJobDescription {
  skills: string[];
  minExperienceYears?: number | undefined;
  maxExperienceYears?: number | undefined;
  employmentType: EmploymentType;
  workArrangement: WorkArrangement;
  fresherEligibility: FresherEligibility;
  fresherEvidenceNote?: string | undefined;
  warnings: string[];
}

const KNOWN_EXTRACTION_SKILLS: Array<{ label: string; pattern: RegExp }> = [
  { label: 'React', pattern: /\b(?:react\.js|reactjs|react)\b(?![\s-]+native\b)/i },
  { label: 'React Native', pattern: /\breact[\s-]+native\b/i },
  { label: 'Node.js', pattern: /\b(?:node\.js|nodejs|node\s+js)\b/i },
  { label: 'Express', pattern: /\b(?:express\.js|expressjs|express)\b/i },
  { label: 'MongoDB', pattern: /\b(?:mongodb|mongo)\b/i },
  { label: 'MERN', pattern: /\bmern(?:\s+stack)?\b/i },
  { label: 'TypeScript', pattern: /\btypescript\b/i },
  { label: 'JavaScript', pattern: /\bjavascript\b/i },
  { label: 'Next.js', pattern: /\b(?:next\.js|nextjs)\b/i },
  { label: 'PostgreSQL', pattern: /\b(?:postgresql|postgres)\b/i },
  { label: 'MySQL', pattern: /\bmysql\b/i },
  { label: 'Tailwind CSS', pattern: /\b(?:tailwindcss|tailwind\s*css|tailwind)\b/i },
  { label: 'Redux', pattern: /\bredux\b/i },
  { label: 'GraphQL', pattern: /\bgraphql\b/i },
  { label: 'HTML', pattern: /\bhtml5?\b/i },
  { label: 'CSS', pattern: /\bcss3?\b/i },
  { label: 'Java', pattern: /\bjava\b/i },
  { label: 'Python', pattern: /\bpython\b/i },
  { label: 'C++', pattern: /(?:^|[\s,(/])c\+\+(?=$|[\s,)/.;])/i },
  { label: 'Docker', pattern: /\bdocker\b/i },
  { label: 'Git', pattern: /\bgit\b/i },
];

interface ExperienceSignal {
  min: number;
  max?: number | undefined;
  isPreferredOnly: boolean;
}

const PREFERRED_MODIFIER_RE =
  /\b(?:preferred|nice[\s-]+to[\s-]+have|good[\s-]+to[\s-]+have|optional|not\s+mandatory|not\s+required|plus|bonus)\b/i;

function extractExperienceSignals(text: string): ExperienceSignal[] {
  const signals: ExperienceSignal[] = [];
  const lines = text.split(/[\n;]+|(?<!\d)\.|\.(?!\d)/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const isPreferredOnly = PREFERRED_MODIFIER_RE.test(line);

    const rangeMatch = line.match(
      /(?<![\d.])(\d+(?:\.\d+)?)\s*(?:-|to|–)\s*(?<![\d.])(\d+(?:\.\d+)?)\s*(?:\+?\s*)?(?:years?|yrs?)/i,
    );
    if (rangeMatch) {
      const min = Number(rangeMatch[1]);
      const max = Number(rangeMatch[2]);
      if (!Number.isNaN(min) && !Number.isNaN(max) && min <= max && max <= 60) {
        signals.push({ min, max, isPreferredOnly });
        continue;
      }
    }

    const minPhraseMatch = line.match(
      /(?:minimum(?:\s+of)?|at\s+least|min\.?)\s*(?<![\d.])(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)/i,
    );
    if (minPhraseMatch) {
      const min = Number(minPhraseMatch[1]);
      if (!Number.isNaN(min) && min <= 60) {
        signals.push({ min, isPreferredOnly });
        continue;
      }
    }

    const plusMatch = line.match(/(?<![\d.])(\d+(?:\.\d+)?)\s*\+\s*(?:years?|yrs?)/i);
    if (plusMatch) {
      const min = Number(plusMatch[1]);
      if (!Number.isNaN(min) && min <= 60) {
        signals.push({ min, isPreferredOnly });
        continue;
      }
    }

    const reqYearsMatch = line.match(
      /(?<![\d.])(\d+(?:\.\d+)?)\s*(?:years?|yrs?)\s*(?:of\s+)?(?:professional\s+|relevant\s+|work\s+)?experience\s*(?:required|mandatory|needed)/i,
    );
    if (reqYearsMatch) {
      const min = Number(reqYearsMatch[1]);
      if (!Number.isNaN(min) && min <= 60) {
        signals.push({ min, isPreferredOnly });
      }
    }
  }

  return signals;
}

/**
 * Conservative deterministic parser for pasted job descriptions.
 * Only extracts clearly identifiable tokens; handles negation, preferred vs mandatory
 * modifiers, and contradictory statements by preserving unknown values and emitting warnings.
 */
export function parsePastedJobDescription(rawText: string): ParsedJobDescription {
  const text = rawText.trim();
  const warnings: string[] = [];
  const skills: string[] = [];
  for (const entry of KNOWN_EXTRACTION_SKILLS) {
    if (entry.pattern.test(text)) {
      skills.push(entry.label);
    }
  }

  let minExperienceYears: number | undefined;
  let maxExperienceYears: number | undefined;

  const noPriorExp = /\bno\s+prior\s+experience\s+(?:required|needed)\b/i.test(text);
  const allSignals = extractExperienceSignals(text);
  const mandatorySignals = allSignals.filter((s) => !s.isPreferredOnly);

  const conflictingNoPriorExp = noPriorExp && mandatorySignals.some((signal) => signal.min > 0);

  if (noPriorExp && mandatorySignals.length === 0) {
    minExperienceYears = 0;
  } else if (allSignals.length > 0 && mandatorySignals.length === 0) {
    warnings.push(
      'Experience mentioned as preferred/non-mandatory; leaving mandatory experience unknown for review.',
    );
  } else if (mandatorySignals.length > 1) {
    const distinctMins = new Set(mandatorySignals.map((s) => s.min));
    const distinctMaxs = new Set(mandatorySignals.map((s) => s.max));
    if (distinctMins.size > 1 || distinctMaxs.size > 1) {
      warnings.push(
        'Multiple conflicting experience requirements detected; leaving experience range unknown for manual review.',
      );
    } else if (mandatorySignals[0]) {
      minExperienceYears = mandatorySignals[0].min;
      maxExperienceYears = mandatorySignals[0].max;
    }
  } else if (mandatorySignals.length === 1 && mandatorySignals[0]) {
    minExperienceYears = mandatorySignals[0].min;
    maxExperienceYears = mandatorySignals[0].max;
  }

  let employmentType: EmploymentType = 'unknown';
  if (/\b(?:intern|internship)\b/i.test(text)) {
    employmentType = 'internship';
  } else if (/\bfull[\s-]?time\b/i.test(text)) {
    employmentType = 'full_time';
  } else if (/\bcontract(?:ual)?\b/i.test(text)) {
    employmentType = 'contract';
  } else if (/\bpart[\s-]?time\b/i.test(text)) {
    employmentType = 'part_time';
  }

  let workArrangement: WorkArrangement = 'unknown';
  if (/\bremote\b/i.test(text)) {
    workArrangement = 'remote';
  } else if (/\bhybrid\b/i.test(text)) {
    workArrangement = 'hybrid';
  } else if (/\b(?:on[\s-]?site|in[\s-]?office|work from office)\b/i.test(text)) {
    workArrangement = 'onsite';
  }

  const fresherAccepted =
    noPriorExp ||
    /\b(?:freshers?\s+(?:can\s+apply|welcome|eligible|are\s+encouraged)|0\s*(?:-|to|–)\s*[12]\s*(?:years?|yrs?)|entry[\s-]?level)\b/i.test(
      text,
    );
  const fresherRejected =
    /\b(?:freshers?\s+(?:need\s+not|cannot|should\s+not|do\s+not|not)\s+apply|no\s+freshers?|not\s+(?:for|open\s+to|eligible\s+for)\s+freshers?)\b/i.test(
      text,
    );

  let fresherEligibility: FresherEligibility = 'unknown';
  let fresherEvidenceNote: string | undefined;

  if (fresherAccepted && fresherRejected) {
    fresherEligibility = 'unknown';
    minExperienceYears = undefined;
    maxExperienceYears = undefined;
    warnings.push(
      'Contradictory fresher eligibility statements detected; marked unknown for user review.',
    );
  } else if (conflictingNoPriorExp) {
    fresherEligibility = 'unknown';
    minExperienceYears = undefined;
    maxExperienceYears = undefined;
    warnings.push(
      'Contradictory statements: no prior experience required alongside a positive minimum requirement.',
    );
  } else if (fresherRejected) {
    fresherEligibility = 'experienced_only';
    fresherEvidenceNote = 'Description explicitly excludes freshers.';
  } else if (fresherAccepted && minExperienceYears !== undefined && minExperienceYears >= 2) {
    fresherEligibility = 'unknown';
    minExperienceYears = undefined;
    maxExperienceYears = undefined;
    warnings.push(
      'Contradictory statements: fresher-friendly wording alongside 2+ years experience requirement.',
    );
  } else if (
    employmentType === 'internship' &&
    minExperienceYears !== undefined &&
    minExperienceYears >= 1
  ) {
    fresherEligibility = 'experienced_only';
    fresherEvidenceNote = `Internship requires ${String(minExperienceYears)}+ years of prior experience.`;
    warnings.push('Internship listing specifies prior professional experience.');
  } else if (employmentType === 'internship') {
    fresherEligibility = 'explicit_internship';
    fresherEvidenceNote = 'Role is explicitly listed as an internship.';
  } else if (fresherAccepted) {
    fresherEligibility = 'explicit_fresher';
    fresherEvidenceNote =
      'Description explicitly mentions fresher, entry-level, or no-prior-experience eligibility.';
  } else if (minExperienceYears !== undefined && minExperienceYears >= 2) {
    fresherEligibility = 'experienced_only';
    fresherEvidenceNote = `Requires at least ${String(minExperienceYears)} years of experience.`;
  }

  return {
    skills,
    ...(minExperienceYears !== undefined ? { minExperienceYears } : {}),
    ...(maxExperienceYears !== undefined ? { maxExperienceYears } : {}),
    employmentType,
    workArrangement,
    fresherEligibility,
    ...(fresherEvidenceNote ? { fresherEvidenceNote } : {}),
    warnings,
  };
}
