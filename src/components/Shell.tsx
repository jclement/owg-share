import { createContext, useContext } from "react";

/** Lets any page in the signed-in shell open the New share dialog. */
export const ShellContext = createContext<{ openNewShare: (file?: File | null) => void }>({
  openNewShare: () => {},
});

export function useShell() {
  return useContext(ShellContext);
}
