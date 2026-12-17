import { LoginView } from "@/components/login-view";
import { googleConfigured } from "@/lib/auth";

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  const { error, next } = await searchParams;
  return <LoginView error={error} next={next} googleConfigured={googleConfigured} />;
}
