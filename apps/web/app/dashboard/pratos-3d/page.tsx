import { redirect } from "next/navigation";
import { DISH3D_ENABLED } from "@meucardapio/shared-types/constants";
import { Pratos3dPage } from "@/features/pratos3d/Pratos3dPage";

// Prato 3D em stand-by (decisão do dono, 18/12/2026): com a chave desligada o endereço antigo volta ao início do painel.
// Religar = DISH3D_ENABLED em true (shared-types); a tela continua inteira em features/pratos3d.
export default function Page() {
  if (!DISH3D_ENABLED) redirect("/dashboard");
  return <Pratos3dPage />;
}
