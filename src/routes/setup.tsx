import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { startRegistration } from "@simplewebauthn/browser";
import type { PublicKeyCredentialCreationOptionsJSON } from "@simplewebauthn/browser";
import { api } from "../api/client";
import { useAuthStatus } from "../api/hooks";
import { Button } from "../components/ui/Button";
import { Input } from "../components/ui/Input";
import { KeyRound } from "lucide-react";
import { AuthLayout, AuthError } from "../components/AuthLayout";
import { useQueryClient } from "@tanstack/react-query";

export const Route = createFileRoute("/setup")({
  component: SetupPage,
});

function SetupPage() {
  const [username, setUsername] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: auth } = useAuthStatus();

  // Redirect if already set up and authenticated
  if (auth && !auth.needsSetup && auth.authenticated) {
    navigate({ to: "/" });
    return null;
  }

  const handleRegister = async () => {
    if (!username.trim()) {
      setError("Username is required");
      return;
    }

    setLoading(true);
    setError("");

    try {
      // Get registration options
      const options = await api.post<PublicKeyCredentialCreationOptionsJSON & { userId: string }>("/api/auth/register/options", { username: username.trim() });

      // Trigger browser passkey UI
      const credential = await startRegistration({ optionsJSON: options });

      // Verify with server
      await api.post("/api/auth/register/verify", {
        userId: options.userId,
        credential,
      });

      // Refresh auth state
      await queryClient.invalidateQueries({ queryKey: ["auth"] });
      navigate({ to: "/" });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Registration failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout appName={auth?.appName || "Share"} subtitle="Set up your private sharing space">
      <div>
        <h2 className="text-base font-semibold">Create your account</h2>
        <p className="text-sm text-muted mt-1">
          Choose a username and register a passkey. It is the only way to sign in.
        </p>
      </div>

      <Input
        label="Username"
        value={username}
        onChange={(e) => setUsername(e.target.value)}
        placeholder="admin"
        autoFocus
        autoComplete="username"
        onKeyDown={(e) => e.key === "Enter" && handleRegister()}
      />

      {error && <AuthError>{error}</AuthError>}

      <Button onClick={handleRegister} loading={loading} className="w-full h-12" size="lg">
        <KeyRound size={18} />
        Register passkey
      </Button>

      <p className="text-xs text-muted text-center leading-relaxed">
        Your browser will ask you to create a passkey with Touch ID, Face ID, Windows Hello or a security key.
      </p>
    </AuthLayout>
  );
}
