import { LoginForm } from "@/components/LoginForm";

export default async function LoginPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return (
    <div className="pb-4 pt-6 sm:pt-12">
      <LoginForm locale={locale} />
    </div>
  );
}
