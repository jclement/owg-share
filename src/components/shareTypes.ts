import { Link as LinkIcon, FileText, Code, File, Image, type LucideIcon } from "lucide-react";

export type ShareType = "link" | "markdown" | "code" | "file" | "gallery";

export const SHARE_TYPES: ReadonlyArray<{ type: ShareType; label: string; plural: string; icon: LucideIcon }> = [
  { type: "link", label: "Link", plural: "Links", icon: LinkIcon },
  { type: "markdown", label: "Markdown", plural: "Markdown", icon: FileText },
  { type: "code", label: "Code", plural: "Code", icon: Code },
  { type: "file", label: "File", plural: "Files", icon: File },
  { type: "gallery", label: "Gallery", plural: "Galleries", icon: Image },
];

export function isShareType(v: unknown): v is ShareType {
  return typeof v === "string" && SHARE_TYPES.some((t) => t.type === v);
}

export function shareTypeIcon(type: string): LucideIcon {
  return SHARE_TYPES.find((t) => t.type === type)?.icon ?? File;
}
