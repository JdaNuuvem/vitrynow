import { Suspense } from "react";
import { PlatformAudit } from "@/features/plataforma/auditoria/PlatformAudit";

// `useSearchParams` (os filtros vivem na URL) exige uma fronteira de Suspense no build.
export default function PlatformAuditRoute() {
  return (
    <Suspense fallback={null}>
      <PlatformAudit />
    </Suspense>
  );
}
