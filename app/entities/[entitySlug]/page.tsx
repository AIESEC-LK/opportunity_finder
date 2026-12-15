import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Mail, Phone } from "lucide-react";
import { EntityLogoPanel } from "@/components/entities/entity-logo";
import { OpportunityExplorer } from "@/components/opportunities/opportunity-explorer";
import type { FilterOptions } from "@/components/opportunities/filter-panel";
import { Breadcrumbs } from "@/components/site/breadcrumbs";
import { SourceUnavailable } from "@/components/states/source-unavailable";
import { findHostTeam, opportunitiesForHostTeam } from "@/lib/catalog";
import { confirmedLcvp } from "@/lib/contact-directory";
import { loadDataset } from "@/lib/data/load";
import { durationOptions, parseFilters, upcomingRanges } from "@/lib/filters";
import { todayISO } from "@/lib/format";
import { toSummary } from "@/lib/summary";

export async function generateMetadata({ params }: PageProps<"/entities/[entitySlug]">): Promise<Metadata> {
  const result = await loadDataset();
  const team = result.ok ? findHostTeam(result.dataset, (await params).entitySlug) : undefined;
  return { title: team ? `${team.name} opportunities` : "Entity" };
}

export default async function EntityPage({ params, searchParams }: PageProps<"/entities/[entitySlug]">) {
  const { entitySlug } = await params;
  const initialFilters = { ...parseFilters(await searchParams), hosts: [] };
  const result = await loadDataset();
  if (!result.ok) return <SourceUnavailable />;
  const { dataset } = result;
  const team = findHostTeam(dataset, entitySlug);
  if (!team) notFound();

  const today = todayISO();
  const opportunities = opportunitiesForHostTeam(dataset, team).map(toSummary);
  const projectSlugs = new Set(opportunities.map((o) => o.projectSlug));
  const upcoming = opportunities.filter((o) => upcomingRanges(o, today).length > 0).length;
  const shortName = team.name.replace(/^AIESEC in /, "");
  const lcvp = confirmedLcvp(team.code);

  // Filter choices come from this entity's own opportunities only.
  const options: FilterOptions = {
    goals: [...new Set(opportunities.flatMap((o) => o.goals))].sort((a, b) => a - b),
    projects: dataset.projects.filter((p) => projectSlugs.has(p.slug)).map((p) => ({ slug: p.slug, name: p.name })),
    hostTeams: [],
    durations: durationOptions(opportunities, 1),
    types: [...new Set(opportunities.map((o) => o.type))].sort(),
  };

  return (
    <div>
      <div className="border-b border-border bg-paper">
        <div className="container-page py-8 sm:py-12">
          <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: shortName }]} />
          <div className="mt-6 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
              <EntityLogoPanel team={team} className="h-32 w-56 shrink-0" />
              <div className="max-w-xl">
                <p className="text-sm font-semibold text-primary">Entity</p>
                <h1 className="mt-1 text-4xl font-semibold text-ink sm:text-5xl">{team.name}</h1>
                {lcvp && (
                  <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
                    <li className="font-medium text-ink">
                      {lcvp.role}: {lcvp.name}
                    </li>
                    {lcvp.email && (
                      <li className="flex items-center gap-1.5">
                        <Mail className="size-4" aria-hidden />
                        <a href={`mailto:${lcvp.email}`} className="hover:underline">
                          {lcvp.email}
                        </a>
                      </li>
                    )}
                    {lcvp.phone && (
                      <li className="flex items-center gap-1.5">
                        <Phone className="size-4" aria-hidden />
                        {lcvp.phone}
                      </li>
                    )}
                  </ul>
                )}
              </div>
            </div>
            <dl className="grid grid-cols-3 gap-3 text-center lg:min-w-96">
              {[
                ["Opportunities", opportunities.length],
                ["Projects", projectSlugs.size],
                ["With upcoming dates", upcoming],
              ].map(([label, value]) => (
                <div key={label} className="flex flex-col-reverse rounded-2xl border border-border bg-card px-3 py-4">
                  <dt className="mt-1 text-xs text-muted-foreground">{label}</dt>
                  <dd className="font-heading text-3xl font-semibold text-ink tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </div>

      <div className="container-page py-10">
        {opportunities.length === 0 ? (
          <p className="rounded-3xl border border-dashed border-input bg-card/60 px-6 py-14 text-center text-muted-foreground">
            No opportunities are listed for {shortName} yet.
          </p>
        ) : (
          <OpportunityExplorer
            opportunities={opportunities}
            options={options}
            initialFilters={initialFilters}
            today={today}
            lockedHost={team.slug}
          />
        )}
      </div>
    </div>
  );
}