import { notFound } from "next/navigation";
import { ProjectDetailView } from "@/components/ProjectDetailView";
import { getProject } from "@/lib/api";

export const dynamic = "force-dynamic";

export default async function ProjectPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale, slug } = await params;
  const result = await getProject(locale, slug);
  if (!result) notFound();

  return <ProjectDetailView project={result.project} locale={locale} isFallback={result.isFallback} contentLocale={result.locale} />;
}
