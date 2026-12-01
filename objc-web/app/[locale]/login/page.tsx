import { LoginForm } from "@/components/LoginForm";

export default async function LoginPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return (
    <div className="py-10">
      <LoginForm locale={locale} />
    </div>
  );
}
