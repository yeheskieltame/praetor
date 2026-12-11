import type { ReactNode } from "react";

import { AppProvider } from "./provider";

export default function AppLayout({ children }: { children: ReactNode }) {
  return <AppProvider>{children}</AppProvider>;
}
