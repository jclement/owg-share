import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { startAuthentication } from "@simplewebauthn/browser";
import type { PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/browser";
import { api } from "../api/client";
import { useAuthStatus } from "../api/hooks";
import { Button } from "../components/ui/Button";
import { KeyRound } from "lucide-react";
import { AuthLayout, AuthError } from "../components/AuthLayout";
import { useQueryClient } from "@tanstack/react-query";

export const Route = createFileRoute("/login")({
  component: LoginPage,
});

function LoginPage() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: auth } = useAuthStatus();

  if (auth?.needsSetup) {
    navigate({ to: "/setup" });
    return null;
  }

  if (auth?.authenticated) {
    navigate({ to: "/" });
    return null;
  }

  const handleLogin = async () => {
    setLoading(true);
    setError("");

    try {
      // Get authentication options
      const options = await api.post<PublicKeyCredentialRequestOptionsJSON & { challengeId: string }>("/api/auth/login/options");

      // Trigger browser passkey UI
      const credential = await startAuthentication({ optionsJSON: options });

      // Verify with server
      await api.post("/api/auth/login/verify", {
        challengeId: options.challengeId,
        credential,
      });

      // Refresh auth state
      await queryClient.invalidateQueries({ queryKey: ["auth"] });
      navigate({ to: "/" });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Authentication failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout appName={auth?.appName || "Share"} subtitle="Sign in with your passkey">
      {error && <AuthError>{error}</AuthError>}
      <Button onClick={handleLogin} loading={loading} className="w-full h-12" size="lg">
        <KeyRound size={18} />
        Sign in with passkey
      </Button>
      <p className="text-xs text-muted text-center leading-relaxed">
        Touch ID, Face ID, Windows Hello or a security key. There are no passwords.
      </p>
    </AuthLayout>
  );
}
