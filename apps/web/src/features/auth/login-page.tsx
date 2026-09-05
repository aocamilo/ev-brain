import { useState, type FormEvent } from "react";
import { Navigate } from "react-router";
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

  return (
    <div className="min-h-svh flex items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>EV-Brain</CardTitle>
          <CardDescription>
            {step === "email" ? "Ingresa con el correo que te dio el administrador del conjunto." : `Código enviado a ${email}`}
          </CardDescription>
        </CardHeader>
        {step === "email" ? (
          <form onSubmit={handleSendOtp}>
            <CardContent className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor="email">Correo</Label>
                <Input
                  id="email"
                  type="email"
                  required
                  autoFocus
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="residente@ejemplo.com"
                />
              </div>
            </CardContent>
            <CardFooter className="flex flex-col gap-3">
              <Button type="submit" className="w-full" disabled={submitting}>
                Enviar código
              </Button>
              {authConfig?.googleEnabled && (
                <Button type="button" variant="outline" className="w-full" onClick={() => authClient.signIn.social({ provider: "google" })}>
                  Continuar con Google
                </Button>
              )}
            </CardFooter>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp}>
            <CardContent className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor="otp">Código de 6 dígitos</Label>
                <Input
                  id="otp"
                  inputMode="numeric"
                  required
                  autoFocus
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  placeholder="123456"
                />
              </div>
            </CardContent>
            <CardFooter className="flex flex-col gap-3">
              <Button type="submit" className="w-full" disabled={submitting}>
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
