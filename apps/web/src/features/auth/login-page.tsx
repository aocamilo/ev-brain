import { useEffect, useState, type FormEvent } from "react";
import { Loader2, Mail, ShieldCheck, Zap } from "lucide-react";
import { Navigate, useSearchParams } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient, useSession } from "@/lib/auth-client";
import { useAuthConfig } from "@/hooks/use-auth-config";
import { homePathFor } from "@/lib/roles";

type Step = "email" | "otp";

export function LoginPage() {
  const { data } = useSession();
  const { data: authConfig } = useAuthConfig();
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [params, setParams] = useSearchParams();

  // Google devuelve acá (errorCallbackURL) cuando la cuenta no se pudo crear
  // o vincular: casi siempre porque el correo no fue dado de alta.
  useEffect(() => {
    if (!params.get("error")) return;
    toast.error("Tu cuenta de Google no tiene acceso. Pídele al administrador que te dé de alta con ese correo.", {
      duration: 10_000,
    });
    setParams({}, { replace: true });
  }, [params, setParams]);

  const otpEnabled = authConfig?.emailOtpEnabled !== false;
  const googleEnabled = Boolean(authConfig?.googleEnabled);

  function signInWithGoogle() {
    void authClient.signIn.social({ provider: "google", callbackURL: "/", errorCallbackURL: "/login?error=google" });
  }

  if (data?.user) {
    return <Navigate to={homePathFor((data.user as { role?: string }).role)} replace />;
  }

  async function handleSendOtp(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    const { error } = await authClient.emailOtp.sendVerificationOtp({ email, type: "sign-in" });
    setSubmitting(false);
    if (error) {
      toast.error(error.message ?? "No se pudo enviar el código.");
      return;
    }
    toast.success("Código enviado. Revisa el log de la API en desarrollo.");
    setStep("otp");
  }

  async function handleVerifyOtp(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    const { error } = await authClient.signIn.emailOtp({ email, otp });
    setSubmitting(false);
    if (error) {
      toast.error(error.message ?? "Código inválido o cuenta no registrada.");
      return;
    }
    // useSession se refresca solo (better-auth usa un store reactivo);
    // la redirección la maneja el chequeo de arriba en el próximo render.
  }

  if (authConfig && !otpEnabled) {
    return (
      <div className="min-h-svh flex items-center justify-center bg-gradient-to-b from-secondary/50 to-background p-4">
        <Card className="w-full max-w-sm border-t-4 border-t-primary shadow-lg shadow-primary/5">
          <CardHeader>
            <div className="mb-1 flex size-11 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
              <Zap className="size-6" fill="currentColor" />
            </div>
            <CardTitle className="text-xl">EV-Brain</CardTitle>
            <CardDescription>Ingresa con la cuenta de Google que registró el administrador.</CardDescription>
          </CardHeader>
          <CardFooter>
            {googleEnabled ? (
              <Button className="w-full" onClick={signInWithGoogle}>
                Continuar con Google
              </Button>
            ) : (
              <p className="text-sm text-muted-foreground">El acceso no está configurado. Contacta al administrador.</p>
            )}
          </CardFooter>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-svh flex items-center justify-center bg-gradient-to-b from-secondary/50 to-background p-4">
      <Card className="w-full max-w-sm border-t-4 border-t-primary shadow-lg shadow-primary/5">
        <CardHeader>
          <div className="mb-1 flex size-11 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
            <Zap className="size-6" fill="currentColor" />
          </div>
          <CardTitle className="text-xl">EV-Brain</CardTitle>
          <CardDescription>
            {step === "email" ? "Ingresa con el correo que te dio el administrador del conjunto." : `Código enviado a ${email}`}
          </CardDescription>
        </CardHeader>
        {step === "email" ? (
          <form key="email" onSubmit={handleSendOtp} className="animate-in fade-in slide-in-from-left-2 duration-300">
            <CardContent className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor="email">Correo</Label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="email"
                    type="email"
                    required
                    autoFocus
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="residente@ejemplo.com"
                    className="pl-9"
                  />
                </div>
              </div>
            </CardContent>
            <CardFooter className="flex flex-col gap-3">
              <Button type="submit" className="w-full" disabled={submitting}>
                {submitting && <Loader2 className="size-4 animate-spin" />}
                Enviar código
              </Button>
              {authConfig?.googleEnabled && (
                <Button type="button" variant="outline" className="w-full" onClick={signInWithGoogle}>
                  Continuar con Google
                </Button>
              )}
            </CardFooter>
          </form>
        ) : (
          <form key="otp" onSubmit={handleVerifyOtp} className="animate-in fade-in slide-in-from-right-2 duration-300">
            <CardContent className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor="otp">Código de 6 dígitos</Label>
                <div className="relative">
                  <ShieldCheck className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="otp"
                    inputMode="numeric"
                    required
                    autoFocus
                    value={otp}
                    onChange={(e) => setOtp(e.target.value)}
                    placeholder="123456"
                    className="pl-9 tracking-[0.3em] font-mono"
                  />
                </div>
              </div>
            </CardContent>
            <CardFooter className="flex flex-col gap-3">
              <Button type="submit" className="w-full" disabled={submitting}>
                {submitting && <Loader2 className="size-4 animate-spin" />}
                Entrar
              </Button>
              <Button type="button" variant="ghost" className="w-full" onClick={() => setStep("email")}>
                Cambiar correo
              </Button>
            </CardFooter>
          </form>
        )}
      </Card>
    </div>
  );
}
