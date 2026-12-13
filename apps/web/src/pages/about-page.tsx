import { ExternalLink } from "lucide-react";
import type { ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  COPYRIGHT_YEAR,
  LICENSE,
  MAINTAINER,
  REPOSITORY_URL,
} from "@/lib/project-info";

function ExternalTextLink({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 underline underline-offset-4"
    >
      {children}
      <ExternalLink className="size-3.5" aria-hidden />
    </a>
  );
}

function AboutCard({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    // Flat, like the project form's card.
    <Card className="shadow-none">
      <CardHeader>
        <CardTitle>
          <h2>{title}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3">{children}</CardContent>
    </Card>
  );
}

export function AboutPage() {
  return (
    <section className="grid gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">
        About Print Archive
      </h1>
      <AboutCard title="The project">
        <p>
          Print Archive is a self-hosted library for a household's 3D prints:
          keep models and print profiles in one place, and let everyone at home
          find and download their favorites.
        </p>
        <p>
          It's open source, licensed under the{" "}
          <ExternalTextLink href={LICENSE.url}>{LICENSE.name}</ExternalTextLink>
          .
        </p>
        <p>
          Copyright © {COPYRIGHT_YEAR} {MAINTAINER.name}. It comes with no
          warranty, and you may share and change it under the terms of that
          license.
        </p>
      </AboutCard>
      <AboutCard title="Source code">
        {REPOSITORY_URL ? (
          <>
            <p>Get the code, read the setup guide or contribute on GitHub.</p>
            <ul className="flex flex-wrap gap-x-6 gap-y-2">
              <li>
                <ExternalTextLink href={REPOSITORY_URL}>
                  GitHub repository
                </ExternalTextLink>
              </li>
              <li>
                <ExternalTextLink href={`${REPOSITORY_URL}/issues`}>
                  Report a problem
                </ExternalTextLink>
              </li>
            </ul>
          </>
        ) : (
          <p>The GitHub repository hasn't been published yet.</p>
        )}
      </AboutCard>
      <AboutCard title="Maintainer">
        <p>{MAINTAINER.name}</p>
        <p>
          Print Archive is free and open source. If your household gets good use
          out of it, please consider sponsoring its development.
        </p>
        <ul className="flex flex-wrap gap-x-6 gap-y-2">
          <li>
            <ExternalTextLink href={MAINTAINER.githubUrl}>
              GitHub profile
            </ExternalTextLink>
          </li>
          <li>
            <ExternalTextLink href={MAINTAINER.websiteUrl}>
              Website
            </ExternalTextLink>
          </li>
          <li>
            <ExternalTextLink href={MAINTAINER.sponsorUrl}>
              Sponsor on GitHub
            </ExternalTextLink>
          </li>
        </ul>
      </AboutCard>
    </section>
  );
}
