import type { Contact, Dataset, HostTeam, ISODate, Opportunity, Project } from "@/types/domain";
import { SDGS, type Sdg } from "@/lib/sdgs";
import { upcomingRanges } from "@/lib/filters";
import { confirmedLcvp, type EntityContacts } from "@/lib/contact-directory";

/** Read-only lookups over a loaded dataset. Counts are always computed from records. */

export interface GoalSummary {
  goal: Sdg;
  projects: Project[];
  opportunityCount: number;
}

export function projectsForGoal(dataset: Dataset, goal: number): Project[] {
  return dataset.projects.filter((p) => p.goals.includes(goal));
}

export function goalSummaries(dataset: Dataset): GoalSummary[] {
  return SDGS.map((goal) => {
    const projects = projectsForGoal(dataset, goal.number);
    const ids = new Set(projects.flatMap((p) => p.opportunityIds));
    return { goal, projects, opportunityCount: ids.size };
  });
}

export function findOpportunity(dataset: Dataset, id: string): Opportunity | undefined {
  return dataset.opportunities.find((o) => o.id === id);
}

export function findProject(dataset: Dataset, slug: string): Project | undefined {
  return dataset.projects.find((p) => p.slug === slug);
}

export function findHostTeam(dataset: Dataset, slug: string): HostTeam | undefined {
  return dataset.hostTeams.find((t) => t.slug === slug);
}

export function opportunitiesForHostTeam(dataset: Dataset, team: HostTeam): Opportunity[] {
  return dataset.opportunities.filter((o) => o.hostTeam?.slug === team.slug);
}

export function opportunitiesForProject(dataset: Dataset, project: Project): Opportunity[] {
  const ids = new Set(project.opportunityIds);
  return dataset.opportunities.filter((o) => ids.has(o.id));
}

/**
 * Who to ask about an opportunity: a confirmed LCVP from the contact directory
 * (lib/contact-directory.ts), else the sheet's Contact tab when the sheet is
 * the data source. EXPA has no contacts, so without a confirmed person there is none.
 */
export function contactFor(
  dataset: Dataset,
  hostTeamCode: string | undefined,
  entities?: EntityContacts[],
): Contact | undefined {
  if (!hostTeamCode) return undefined;
  const person = confirmedLcvp(hostTeamCode, entities);
  if (person) {
    return { hostTeamCode, person: person.name, email: person.email, whatsapp: person.phone, instagram: null };
  }
  return dataset.contacts.find((c) => c.hostTeamCode.toLowerCase() === hostTeamCode.toLowerCase());
}

/** Distinct upcoming start dates across a set of opportunities. */
export function upcomingCount(opportunities: Opportunity[], today: ISODate): number {
  return opportunities.filter((o) => upcomingRanges(o, today).length > 0).length;
}

export function soonestStart(opportunities: Opportunity[], today: ISODate): ISODate | null {
  let best: ISODate | null = null;
  for (const o of opportunities) {
    for (const r of upcomingRanges(o, today)) {
      const start = r.start < today ? today : r.start;
      if (!best || start < best) best = start;
    }
  }
  return best;
}

/** Opportunities with a listed date that starts on or after today, soonest first. */
export function startingSoon(dataset: Dataset, today: ISODate, limit: number): { opportunity: Opportunity; start: ISODate }[] {
  return dataset.opportunities
    .map((opportunity) => ({ opportunity, start: opportunity.dates.ranges.find((r) => r.start >= today)?.start }))
    .filter((x): x is { opportunity: Opportunity; start: ISODate } => Boolean(x.start))
    .sort((a, b) => a.start.localeCompare(b.start) || a.opportunity.title.localeCompare(b.opportunity.title))
    .slice(0, limit);
}

export interface LogisticsBreakdown {
  total: number;
  withAccommodation: number;
  withMeals: number;
  withAllLogistics: number;
}

/** Aggregate accommodation + meals counts across all opportunities for a SDG goal. */
export function goalLogisticsBreakdown(dataset: Dataset, goal: number): LogisticsBreakdown {
  const projects = projectsForGoal(dataset, goal);
  const ids = new Set(projects.flatMap((p) => p.opportunityIds));
  const opportunities = dataset.opportunities.filter((o) => ids.has(o.id));

  let withAccommodation = 0;
  let withMeals = 0;
  let withAllLogistics = 0;

  for (const o of opportunities) {
    const acc = o.provisions.accommodation.status === "included";
    const meals = o.provisions.meals.status === "included";
    if (acc) withAccommodation++;
    if (meals) withMeals++;
    if (acc && meals) withAllLogistics++;
  }

  return { total: opportunities.length, withAccommodation, withMeals, withAllLogistics };
}

