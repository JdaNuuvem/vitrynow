import { redirect } from "next/navigation";
import { IFOOD_ENABLED } from "@meucardapio/shared-types/constants";
import { IfoodPage } from "@/features/conta/ifood/IfoodPage";

// iFood desligado no produto (decisão do dono, 16/12/2026): o endereço antigo volta para Minha loja.
// Religar = IFOOD_ENABLED em true (shared-types); a tela continua inteira em features/conta/ifood.
export default function Page() {
  if (!IFOOD_ENABLED) redirect("/dashboard/conta");
  return <IfoodPage />;
}
