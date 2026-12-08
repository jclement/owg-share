import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { startRegistration } from "@simplewebauthn/browser";
import { api } from "../../api/client";
import { usePasskeys, useRenamePasskey, useDeletePasskey } from "../../api/hooks";
import { Button, IconButton } from "../../components/ui/Button";
import { PageHeader, ListCard } from "../../components/PageHeader";
import { formatShortDate } from "../../lib/format";
import { Input } from "../../components/ui/Input";
import { Spinner } from "../../components/ui/Spinner";
import { useToast } from "../../components/ui/Toast";
import { KeyRound, Plus, Trash2, Pencil } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";

export const Route = createFileRoute("/settings/passkeys")({
  component: PasskeysPage,
});

function PasskeysPage() {
  const { data: passkeys, isLoading } = usePasskeys();
  const renamePasskey = useRenamePasskey();
  const deletePasskey = useDeletePasskey();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [addingPasskey, setAddingPasskey] = useState(false);
  const [newPasskeyName, setNewPasskeyName] = useState("");
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const handleRename = (id: string) => {
    renamePasskey.mutate(
      { id, name: editName },
      {
        onSuccess: () => { setEditingId(null); toast("success", "Passkey renamed"); },
        onError: (e) => toast("error", e.message),
      }
    );
  };

  const handleDelete = (id: string) => {
    if (!confirm("Delete this passkey?")) return;
    deletePasskey.mutate(id, {
      onError: (e) => toast("error", e.message),
      onSuccess: () => toast("success", "Passkey deleted"),
    });
  };

  const handleAddPasskey = async () => {
    setAddingPasskey(true);
    try {
      const options = await api.post<Parameters<typeof startRegistration>[0]["optionsJSON"]>("/api/passkeys/register/options");
      const credential = await startRegistration({ optionsJSON: options });
      await api.post("/api/passkeys/register/verify", { credential, name: newPasskeyName || "New passkey" });
      queryClient.invalidateQueries({ queryKey: ["passkeys"] });
      setNewPasskeyName("");
      toast("success", "Passkey added");
    } catch (e) {
      toast("error", e instanceof Error ? e.message : "Failed to add passkey");
    } finally {
      setAddingPasskey(false);
    }
  };

  return (
    <div className="max-w-3xl">
      <PageHeader
        title="Passkeys"
        description="Passkeys sign you in with Touch ID, Face ID, Windows Hello or a security key. Keep at least two, on different devices."
      />

      {isLoading ? (
        <div className="flex justify-center py-6"><Spinner /></div>
      ) : (
        <ListCard>
          {passkeys?.map((pk) => (
            <div key={pk.id} className="flex items-center gap-3.5 px-4 py-3.5">
              <span className="w-[30px] h-[30px] rounded-lg bg-surface-2 text-muted inline-flex items-center justify-center shrink-0">
                <KeyRound size={16} strokeWidth={1.75} />
              </span>
              <div className="flex-1 min-w-0">
                {editingId === pk.id ? (
                  <div className="flex flex-wrap gap-2">
                    <div className="flex-1 min-w-40">
                      <Input aria-label="Passkey name" value={editName} onChange={(e) => setEditName(e.target.value)} autoFocus onKeyDown={(e) => e.key === "Enter" && handleRename(pk.id)} />
                    </div>
                    <Button onClick={() => handleRename(pk.id)}>Save</Button>
                    <Button variant="ghost" onClick={() => setEditingId(null)}>Cancel</Button>
                  </div>
                ) : (
                  <>
                    <div className="text-sm font-medium truncate">{pk.name || "Unnamed passkey"}</div>
                    <div className="text-xs text-muted mt-0.5">
                      Added {formatShortDate(pk.created_at)}
                      {pk.last_used_at ? ` · Last used ${formatShortDate(pk.last_used_at)}` : " · Never used"}
                      {!!pk.backed_up && " · Synced"}
                    </div>
                  </>
                )}
              </div>
              {editingId !== pk.id && (
                <div className="flex gap-0.5">
                  <IconButton label="Rename" onClick={() => { setEditingId(pk.id); setEditName(pk.name || ""); }}><Pencil size={15} /></IconButton>
                  <IconButton label="Delete" tone="danger" onClick={() => handleDelete(pk.id)}><Trash2 size={15} /></IconButton>
                </div>
              )}
            </div>
          ))}
        </ListCard>
      )}

      <div className="mt-6 bg-surface border border-line rounded-xl p-4">
        <div className="text-sm font-semibold mb-3">Add a passkey</div>
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="flex-1">
            <Input aria-label="New passkey name" value={newPasskeyName} onChange={(e) => setNewPasskeyName(e.target.value)} placeholder="Name, e.g. Work laptop" />
          </div>
          <Button onClick={handleAddPasskey} loading={addingPasskey}>
            <Plus size={16} /> Add passkey
          </Button>
        </div>
      </div>
    </div>
  );
}
