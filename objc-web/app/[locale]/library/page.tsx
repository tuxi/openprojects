import { LibraryClient } from "@/components/LibraryClient";

export default async function LibraryPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return <LibraryClient locale={locale} />;
}
